"""Unit tests for face_engine image bounds, CV error handling, embeddings, and yaw."""

import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace

import cv2
import numpy as np
import pytest

current_dir = Path(__file__).resolve().parent
backend_dir = current_dir.parent
project_root = backend_dir.parent
for p in [str(project_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

if "insightface.app" not in sys.modules:
    insightface_module = ModuleType("insightface")
    insightface_module.__path__ = []
    insightface_app_module = ModuleType("insightface.app")
    insightface_app_module.FaceAnalysis = type("FaceAnalysis", (), {})
    insightface_module.app = insightface_app_module
    sys.modules["insightface"] = insightface_module
    sys.modules["insightface.app"] = insightface_app_module

from backend.app.services import face_engine


def test_decode_image_rejects_empty_corrupt_and_pixel_bombs(monkeypatch):
    with pytest.raises(ValueError, match="empty"):
        face_engine.decode_image(b"")

    with pytest.raises(ValueError, match="Invalid"):
        face_engine.decode_image(b"not-a-valid-jpeg-or-png")

    monkeypatch.setattr(face_engine.settings, "MAX_IMAGE_PIXELS", 1000)
    big_img = np.zeros((50, 50, 3), dtype=np.uint8)
    ok, enc = cv2.imencode(".png", big_img)
    assert ok
    with pytest.raises(ValueError, match="pixel limit"):
        face_engine.decode_image(enc.tobytes())

    # Header-level pixel bomb check must reject BEFORE calling cv2.imdecode.
    fake_png_hdr = (
        b"\x89PNG\r\n\x1a\n"
        + (13).to_bytes(4, "big")
        + b"IHDR"
        + (30000).to_bytes(4, "big")
        + (30000).to_bytes(4, "big")
    )
    monkeypatch.setattr(face_engine.cv2, "imdecode", lambda *_args, **_kwargs: pytest.fail("imdecode should not run"))
    with pytest.raises(ValueError, match="pixel limit"):
        face_engine.decode_image(fake_png_hdr)


def test_detect_faces_guards_extreme_aspect_ratios_and_sorts_by_area():
    # Extreme 1x1000 strip that triggers SCRFD cv2.resize zero-dimension error if unguarded.
    extreme = np.zeros((1000, 1, 3), dtype=np.uint8)
    assert face_engine.detect_faces(extreme, engine=object()) == []

    small_face = SimpleNamespace(bbox=np.array([0, 0, 50, 50]))
    large_face = SimpleNamespace(bbox=np.array([0, 0, 150, 150]))
    dummy_engine = SimpleNamespace(get=lambda img: [small_face, large_face])
    valid_img = np.zeros((200, 200, 3), dtype=np.uint8)

    detected = face_engine.detect_faces(valid_img, engine=dummy_engine)
    assert detected == [large_face, small_face]


def test_extract_embedding_rejects_zero_and_nan_vectors():
    zero_face = SimpleNamespace(embedding=np.zeros(512, dtype=np.float32))
    with pytest.raises(ValueError, match="zero"):
        face_engine.extract_embedding(zero_face)

    nan_vec = np.ones(512, dtype=np.float32)
    nan_vec[0] = np.nan
    nan_face = SimpleNamespace(normed_embedding=nan_vec)
    with pytest.raises(ValueError, match="finite"):
        face_engine.extract_embedding(nan_face)


def test_estimate_yaw_kps_fallback_sign_parity_and_pose_classification():
    # Nose closer to right_eye (kps[1], viewer right) => positive yaw ("left" per InsightFace pose[1])
    kps_left_turn = np.array([[20.0, 50.0], [80.0, 50.0], [72.0, 65.0]], dtype=np.float32)
    # Nose closer to left_eye (kps[0], viewer left) => negative yaw ("right")
    kps_right_turn = np.array([[20.0, 50.0], [80.0, 50.0], [28.0, 65.0]], dtype=np.float32)
    # Rolled 90 deg face looking right
    kps_tilted_front = np.array([[50.0, 20.0], [50.0, 80.0], [35.0, 50.0]], dtype=np.float32)

    assert face_engine.estimate_yaw(SimpleNamespace(kps=kps_left_turn)) > 20.0
    assert face_engine.estimate_yaw(SimpleNamespace(kps=kps_right_turn)) < -20.0
    assert abs(face_engine.estimate_yaw(SimpleNamespace(kps=kps_tilted_front))) < 5.0

    # NaN pose or extreme yaw must classify as "unknown", never leak into "right".
    assert face_engine.classify_pose_angle(float("nan")) == "unknown"
    assert face_engine.classify_pose_angle(-80.0) == "unknown"
    assert face_engine.classify_pose_angle(15.0) == "unknown"
    assert face_engine.classify_pose_angle(12.0) == "front"
    assert face_engine.classify_pose_angle(20.0) == "left"
    assert face_engine.classify_pose_angle(-20.0) == "right"
