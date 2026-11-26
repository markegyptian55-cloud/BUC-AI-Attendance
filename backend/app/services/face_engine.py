"""InsightFace loading, image decoding, upload bounds, and pose utilities."""

import math
import os
import threading
from typing import Any, BinaryIO, List, Optional, Tuple

try:
    from ..config import settings
except (ImportError, ValueError):
    try:
        from backend.app.config import settings
    except ModuleNotFoundError:
        from app.config import settings

# Cap OpenCV's internal raster allocation before importing cv2 to stop pixel-bomb DoS.
os.environ.setdefault(
    "OPENCV_IO_MAX_IMAGE_PIXELS",
    str(max(1, int(getattr(settings, "MAX_IMAGE_PIXELS", 20_000_000)))),
)

import cv2
import numpy as np
from insightface.app import FaceAnalysis


_engine_lock = threading.Lock()
_infer_lock = threading.Lock()
_engine_instance: Optional[FaceAnalysis] = None
_MIN_DETECTION_DIM = 16


class PayloadTooLargeError(ValueError):
    """Raised when an uploaded stream exceeds MAX_UPLOAD_MB."""


def read_upload_bounded(file_obj: BinaryIO, max_mb: Optional[int] = None) -> bytes:
    """Read an uploaded binary stream in chunks without buffering unbounded payloads."""
    limit_mb = settings.MAX_UPLOAD_MB if max_mb is None else max_mb
    max_bytes = max(1, int(limit_mb)) * 1024 * 1024
    if hasattr(file_obj, "seek"):
        try:
            file_obj.seek(0)
        except OSError:
            pass

    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = file_obj.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise PayloadTooLargeError(
                f"Image exceeds the {limit_mb} MB upload limit."
            )
        chunks.append(chunk)
    return b"".join(chunks)


def get_face_engine() -> FaceAnalysis:
    """Return the process-wide, lazily initialized buffalo_l engine."""
    global _engine_instance

    if _engine_instance is None:
        with _engine_lock:
            if _engine_instance is None:
                try:
                    app = FaceAnalysis(
                        name="buffalo_l",
                        providers=["CPUExecutionProvider"],
                        allowed_modules=["detection", "recognition", "landmark_3d_68"],
                    )
                except TypeError:
                    app = FaceAnalysis(
                        name="buffalo_l",
                        providers=["CPUExecutionProvider"],
                    )
                det_size = getattr(settings, "DET_SIZE", 320)
                app.prepare(ctx_id=-1, det_size=(det_size, det_size))
                _engine_instance = app
    return _engine_instance


def _extract_header_dimensions(image_bytes: bytes) -> Optional[Tuple[int, int]]:
    """Inspect PNG IHDR or JPEG SOF headers to reject pixel bombs before allocation."""
    if len(image_bytes) >= 24 and image_bytes[:8] == b"\x89PNG\r\n\x1a\n" and image_bytes[12:16] == b"IHDR":
        width = int.from_bytes(image_bytes[16:20], "big")
        height = int.from_bytes(image_bytes[20:24], "big")
        return width, height

    if len(image_bytes) >= 4 and image_bytes[:2] == b"\xff\xd8":
        idx = 2
        total = len(image_bytes)
        sof_markers = {
            0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7,
            0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF,
        }
        while idx < total - 1:
            if image_bytes[idx] != 0xFF:
                idx += 1
                continue
            while idx < total and image_bytes[idx] == 0xFF:
                idx += 1
            if idx >= total:
                break
            marker = image_bytes[idx]
            idx += 1
            if marker in (0x00, 0x01) or 0xD0 <= marker <= 0xD8:
                continue
            if marker in (0xD9, 0xDA) or idx + 2 > total:
                break
            seg_len = int.from_bytes(image_bytes[idx:idx + 2], "big")
            if seg_len < 2 or idx + seg_len > total:
                break
            if marker in sof_markers and seg_len >= 7:
                height = int.from_bytes(image_bytes[idx + 3:idx + 5], "big")
                width = int.from_bytes(image_bytes[idx + 5:idx + 7], "big")
                return width, height
            idx += seg_len
    return None


def decode_image(image_bytes: bytes) -> np.ndarray:
    """Decode encoded image bytes into an OpenCV BGR image within memory/pixel limits."""
    if not image_bytes:
        raise ValueError("Invalid or empty image bytes")

    max_pixels = getattr(settings, "MAX_IMAGE_PIXELS", 20_000_000)
    dims = _extract_header_dimensions(image_bytes)
    if dims is not None:
        hdr_w, hdr_h = dims
        if hdr_w <= 0 or hdr_h <= 0:
            raise ValueError("Invalid or unreadable image bytes")
        if hdr_w * hdr_h > max_pixels:
            raise ValueError(
                f"Image dimensions ({hdr_w}x{hdr_h}) exceed maximum allowed pixel limit."
            )

    buffer = np.frombuffer(image_bytes, np.uint8)
    try:
        image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    except cv2.error as exc:
        raise ValueError("Invalid or unreadable image bytes") from exc

    if image is None or image.size == 0:
        raise ValueError("Invalid or unreadable image bytes")

    height, width = image.shape[:2]
    if height * width > max_pixels:
        raise ValueError(
            f"Image dimensions ({width}x{height}) exceed maximum allowed pixel limit."
        )
    return image


def _bbox_area(face: Any) -> float:
    bbox = getattr(face, "bbox", None)
    if bbox is None:
        return 0.0
    coords = np.asarray(bbox).reshape(-1)
    if coords.size < 4 or not np.all(np.isfinite(coords[:4])):
        return 0.0
    return float(max(0.0, coords[2] - coords[0]) * max(0.0, coords[3] - coords[1]))


def detect_faces(
    image: np.ndarray, engine: Optional[FaceAnalysis] = None
) -> List[Any]:
    """Detect faces safely under a lock and sort largest bounding box first."""
    if image is None or getattr(image, "size", 0) == 0:
        return []
    height, width = image.shape[:2]
    det_size = max(1, int(getattr(settings, "DET_SIZE", 320)))
    # SCRFD's resize step divides det_size by max/min aspect ratio; guard extreme ratios.
    if min(height, width) < _MIN_DETECTION_DIM:
        return []
    ratio = max(height / width, width / height)
    if det_size / ratio < 1.0:
        return []

    active_engine = engine if engine is not None else get_face_engine()
    try:
        with _infer_lock:
            faces = list(active_engine.get(image))
    except cv2.error as exc:
        raise ValueError("Unable to process image dimensions for face detection") from exc

    if len(faces) > 1:
        faces.sort(key=_bbox_area, reverse=True)
    return faces


def extract_embedding(face: Any) -> np.ndarray:
    """Return a finite, contiguous, unit-length float32 embedding for a face."""
    if hasattr(face, "normed_embedding") and face.normed_embedding is not None:
        raw = np.asarray(face.normed_embedding, dtype=np.float32).reshape(-1)
    elif hasattr(face, "embedding") and face.embedding is not None:
        raw = np.asarray(face.embedding, dtype=np.float32).reshape(-1)
    else:
        raise ValueError("Face object contains no embedding feature")

    if raw.size != 512 or not np.all(np.isfinite(raw)):
        raise ValueError("Face embedding must be a finite 512-dimensional vector")
    norm = float(np.linalg.norm(raw))
    if not math.isfinite(norm) or norm <= 1e-10:
        raise ValueError("Face embedding norm is zero or invalid")
    return np.ascontiguousarray(raw / norm, dtype=np.float32)


def embedding_to_bytes(vec: np.ndarray) -> bytes:
    """Serialize a 512-dimensional embedding as a raw float32 BLOB."""
    vector = np.asarray(vec, dtype=np.float32).reshape(-1)
    if vector.size != 512 or not np.all(np.isfinite(vector)):
        raise ValueError("Embedding must contain exactly 512 finite values")
    return vector.tobytes()


def bytes_to_embedding(blob: bytes) -> np.ndarray:
    """Restore a 512-dimensional float32 embedding from its raw BLOB."""
    if len(blob) != 512 * np.dtype(np.float32).itemsize:
        raise ValueError("Embedding BLOB must be exactly 2048 bytes")
    return np.frombuffer(blob, dtype=np.float32)


def compute_similarity(emb1: np.ndarray, emb2: np.ndarray) -> float:
    """Calculate cosine similarity for unit-length embedding vectors."""
    return float(np.dot(emb1, emb2))


def estimate_yaw(face: Any) -> float:
    """Estimate signed yaw in degrees aligned with InsightFace's 3D pose convention."""
    pose = getattr(face, "pose", None)
    if pose is not None and len(pose) >= 2:
        val = float(pose[1])
        if math.isfinite(val):
            return val

    landmarks = getattr(face, "kps", None)
    if landmarks is None:
        return 0.0
    points = np.asarray(landmarks, dtype=np.float32)
    if points.ndim != 2 or points.shape[0] < 3 or points.shape[1] < 2:
        return 0.0
    if not np.all(np.isfinite(points[:3, :2])):
        return 0.0

    # Roll-invariant signed projection along eye axis: positive means turned left (pose[1] > 0).
    left_eye = points[0, :2]
    right_eye = points[1, :2]
    nose = points[2, :2]
    eye_vec = right_eye - left_eye
    inter_ocular = float(np.linalg.norm(eye_vec))
    if inter_ocular <= 1e-6:
        return 0.0

    eye_mid = 0.5 * (left_eye + right_eye)
    eye_unit = eye_vec / inter_ocular
    offset_ratio = float(np.dot(nose - eye_mid, eye_unit)) / (0.5 * inter_ocular)
    return float(np.degrees(np.arcsin(np.clip(offset_ratio, -1.0, 1.0))))


def classify_pose_angle(yaw: float) -> str:
    """Canonical pose classification shared across enrollment, quality, and matching."""
    if not math.isfinite(yaw) or abs(yaw) > 65.0:
        return "unknown"
    if abs(yaw) <= 12.0:
        return "front"
    if yaw >= 20.0:
        return "left"
    if yaw <= -20.0:
        return "right"
    return "unknown"
