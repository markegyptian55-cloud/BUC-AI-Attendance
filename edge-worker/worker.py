"""Optional campus RTSP/USB Python Edge Worker sending debounced crossings to Supabase RPC."""

from __future__ import annotations

import json
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np
import requests
from insightface.model_zoo import arcface_onnx, scrfd
from insightface.utils import face_align

from line_counter import LineBoundary, Point, detect_crossing


def send_crossing_rpc(
    supabase_url: str,
    service_or_operator_jwt: str,
    camera_device_id: str,
    embedding: np.ndarray,
    event_type: str = "entry",
    track_id: int = 0,
    model_version: str = "buffalo_sc_mbf_v1",
) -> dict:
    norm = float(np.linalg.norm(embedding))
    unit = (embedding / norm).tolist() if norm > 1e-8 else embedding.tolist()
    payload = {
        "p_camera_device_id": camera_device_id,
        "p_query_embedding": json.dumps(unit),
        "p_model_version": model_version,
        "p_event_type": event_type,
        "p_track_id": track_id,
        "p_idempotency_key": str(uuid.uuid4()),
        "p_event_timestamp": datetime.now(timezone.utc).isoformat(),
    }
    resp = requests.post(
        f"{supabase_url.rstrip('/')}/rest/v1/rpc/match_and_record_crossing",
        headers={
            "apikey": os.environ.get("SUPABASE_ANON_KEY", service_or_operator_jwt),
            "Authorization": f"Bearer {service_or_operator_jwt}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=10,
    )
    resp.raise_for_status()
    return resp.json()


def run_stream_worker() -> None:
    rtsp_url = os.environ.get("RTSP_SOURCE", "0")
    supabase_url = os.environ["SUPABASE_URL"]
    token = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    camera_id = os.environ["CAMERA_DEVICE_ID"]

    models_dir = Path(__file__).resolve().parent.parent / "web" / "public" / "models"
    det = scrfd.SCRFD(str(models_dir / "det_500m.onnx"))
    det.prepare(ctx_id=-1, input_size=(320, 320), det_thresh=0.5)
    rec = arcface_onnx.ArcFaceONNX(str(models_dir / "w600k_mbf.onnx"))
    rec.prepare(ctx_id=-1)

    source = 0 if rtsp_url == "0" else rtsp_url
    cap = cv2.VideoCapture(source)
    boundary = LineBoundary(Point(0.1, 0.52), Point(0.9, 0.52), Point(0.0, 1.0))
    prev_pos: Point | None = None
    last_sent = 0.0

    while True:
        if not cap.isOpened():
            time.sleep(2.0)
            cap.open(source)
            continue
        ok, frame = cap.read()
        if not ok or frame is None:
            time.sleep(0.5)
            cap.release()
            continue

        h, w = frame.shape[:2]
        bboxes, kpss = det.detect(frame)
        if bboxes is not None and len(bboxes) > 0 and kpss is not None:
            bx = bboxes[0]
            curr = Point(float((bx[0] + bx[2]) * 0.5 / w), float((bx[1] + bx[3]) * 0.5 / h))
            crossing = detect_crossing(boundary, prev_pos, curr) if prev_pos else "entry"
            prev_pos = curr
            now = time.time()
            if crossing and now - last_sent >= 1.5:
                crop = face_align.norm_crop(frame, kpss[0], 112)
                emb = rec.get_feat([crop])[0]
                try:
                    res = send_crossing_rpc(supabase_url, token, camera_id, emb, event_type=crossing)
                    print("[edge-worker]", crossing, res.get("access_granted"), res.get("denial_reason"))
                    last_sent = now
                except Exception as exc:
                    print("[edge-worker] RPC transient failure:", exc)
        else:
            prev_pos = None

    cap.release()


if __name__ == "__main__":
    run_stream_worker()
