"""Separate Python AI object detector for SENTRIX 2 (Phase 18).

- Reads frames from CAMERA_URL (MJPEG /stream or /snapshot — works with
  ai/webcam_server.py, pretend-camera, or any real ESP32-CAM / IP camera).
- Runs a local pretrained Ultralytics nano model (downloaded once via
  ai/download_model.py so runtime works offline).
- Sends detection observations AND the exact checked JPEG frame to the Node
  server at POST /api/ai/ingest using its own AI_INGEST_TOKEN.
- That token can do NOTHING else. This service can NEVER send movement commands.
- No face recognition. Neutral wording only ("detected", never "intruder"/"threat").
"""

from __future__ import annotations

import argparse
import base64
import os
import sys
import time
import uuid
from pathlib import Path
from typing import Iterator

import cv2
import numpy as np
import requests

from events import DetectionEventTracker, format_detection_message

BASE_DIR = Path(__file__).resolve().parent


def iter_mjpeg_jpegs(stream_url: str, timeout: float = 5.0) -> Iterator[bytes]:
    """Yields raw JPEG frame bytes from an MJPEG multipart/x-mixed-replace stream."""
    with requests.get(stream_url, stream=True, timeout=(timeout, timeout)) as resp:
        resp.raise_for_status()
        buf = bytearray()
        for chunk in resp.iter_content(chunk_size=16384):
            if not chunk:
                continue
            buf.extend(chunk)
            while True:
                start = buf.find(b"\xff\xd8")
                if start == -1:
                    if len(buf) > 2:
                        del buf[:-2]
                    break
                end = buf.find(b"\xff\xd9", start + 2)
                if end == -1:
                    if start > 0:
                        del buf[:start]
                    break
                jpeg = bytes(buf[start : end + 2])
                del buf[: end + 2]
                if len(jpeg) > 128:
                    yield jpeg


def detect_compute_device() -> tuple[str, str, str]:
    """Returns (ultralytics_device, device_type, human_label)."""
    try:
        import torch

        if torch.cuda.is_available():
            name = torch.cuda.get_device_name(0)
            return ("cuda:0", "gpu", f"GPU ({name})")
        mps = getattr(getattr(torch, "backends", None), "mps", None)
        if mps and mps.is_available():
            return ("mps", "gpu", "GPU (Apple MPS)")
    except Exception:
        pass
    return ("cpu", "cpu", "CPU")


def load_offline_model(model_path: Path):
    if not model_path.is_file():
        raise FileNotFoundError(
            f"Local model file not found at {model_path}. Run `python ai/download_model.py` once first so detector runs offline."
        )
    # Never trigger runtime network downloads during inference.
    os.environ.setdefault("YOLO_OFFLINE", "true")
    from ultralytics import YOLO

    return YOLO(str(model_path))


def run_inference_on_jpeg(
    model,
    jpeg_bytes: bytes,
    device_arg: str,
    conf_threshold: float,
) -> tuple[int, int, list[dict], float]:
    arr = np.frombuffer(jpeg_bytes, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Failed to decode JPEG frame")
    h, w = frame.shape[:2]

    t0 = time.perf_counter()
    results = model.predict(source=frame, device=device_arg, conf=conf_threshold, verbose=False)
    latency_ms = (time.perf_counter() - t0) * 1000.0

    detections: list[dict] = []
    if results:
        r0 = results[0]
        names = getattr(r0, "names", {}) or {}
        boxes = getattr(r0, "boxes", None)
        if boxes is not None and len(boxes) > 0:
            xyxy = boxes.xyxy.cpu().numpy()
            confs = boxes.conf.cpu().numpy()
            clss = boxes.cls.cpu().numpy()
            for (x1, y1, x2, y2), conf, cls_id in zip(xyxy, confs, clss):
                nx = max(0.0, min(1.0, float(x1) / w))
                ny = max(0.0, min(1.0, float(y1) / h))
                nw = max(0.0, min(1.0 - nx, float(x2 - x1) / w))
                nh = max(0.0, min(1.0 - ny, float(y2 - y1) / h))
                raw_label = str(names.get(int(cls_id), f"class_{int(cls_id)}")).strip().lower()
                detections.append(
                    {
                        "label": raw_label,
                        "confidence": round(float(conf), 4),
                        "bbox_norm": [round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)],
                        "summary": format_detection_message(raw_label, float(conf)),
                    }
                )
    detections.sort(key=lambda d: d["confidence"], reverse=True)
    return int(w), int(h), detections[:10], round(latency_ms, 1)


def post_observation(server_url: str, token: str, payload: dict) -> bool:
    url = f"{server_url.rstrip('/')}/api/ai/ingest"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    }
    resp = requests.post(url, json=payload, headers=headers, timeout=5.0)
    if resp.status_code == 401:
        print("[detector] ERROR: Server rejected AI_INGEST_TOKEN (HTTP 401).", file=sys.stderr)
        return False
    if resp.status_code == 503:
        print("[detector] ERROR: Server AI_INGEST_TOKEN is not configured (HTTP 503).", file=sys.stderr)
        return False
    resp.raise_for_status()
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="SENTRIX 2 AI Object Detector (observations only)")
    parser.add_argument("--camera-url", default=os.environ.get("CAMERA_URL", "http://127.0.0.1:4003"))
    parser.add_argument("--server-url", default=os.environ.get("SERVER_URL", "http://127.0.0.1:3001"))
    parser.add_argument("--model-path", default=os.environ.get("AI_MODEL_PATH", str(BASE_DIR / "models" / "yolo26n.pt")))
    parser.add_argument("--model-name", default=os.environ.get("AI_MODEL_NAME", "yolo26n.pt"))
    parser.add_argument("--model-license", default=os.environ.get("AI_MODEL_LICENSE", "AGPL-3.0"))
    parser.add_argument("--confidence", type=float, default=float(os.environ.get("AI_CONFIDENCE", "0.5")))
    parser.add_argument("--absence-reset-s", type=float, default=float(os.environ.get("AI_EVENT_ABSENCE_S", "5.0")))
    parser.add_argument("--max-fps", type=float, default=float(os.environ.get("AI_MAX_FPS", "4")))
    parser.add_argument("--source-image", default="", help="Optional local JPEG/PNG image for single-frame verification.")
    parser.add_argument("--once", action="store_true", help="Process one frame and exit.")
    args = parser.parse_args()

    token = os.environ.get("AI_INGEST_TOKEN", "").strip()
    if not token:
        print("[detector] ERROR: AI_INGEST_TOKEN is required (no default secret).", file=sys.stderr)
        return 1

    model_path = Path(args.model_path).resolve()
    try:
        model = load_offline_model(model_path)
    except Exception as exc:
        print(f"[detector] ERROR: {exc}", file=sys.stderr)
        return 1

    import ultralytics

    ul_version = getattr(ultralytics, "__version__", "unknown")
    device_arg, device_type, device_label = detect_compute_device()
    tracker = DetectionEventTracker(absence_reset_s=args.absence_reset_s)
    min_interval = 1.0 / max(0.5, args.max_fps)
    fps_window: list[float] = []
    source_label = args.source_image if args.source_image else args.camera_url.rstrip("/")

    print(f"[detector] Loaded {args.model_name} (ultralytics {ul_version}, {args.model_license}) offline from {model_path}")
    print(f"[detector] Device: {device_label} | Source: {source_label} | Server: {args.server_url}")
    print("[detector] Safety: observations only (no movement commands, no face recognition).")

    def handle_frame(jpeg_bytes: bytes) -> None:
        now_s = time.time()
        w, h, detections, latency_ms = run_inference_on_jpeg(
            model, jpeg_bytes, device_arg, conf_threshold=max(0.1, min(0.99, args.confidence))
        )
        new_events = tracker.update(detections, now_s)
        fps_window.append(now_s)
        while fps_window and fps_window[0] < now_s - 5.0:
            fps_window.pop(0)
        inf_fps = round((len(fps_window) - 1) / max(0.001, fps_window[-1] - fps_window[0]), 1) if len(fps_window) >= 2 else round(1000.0 / max(1.0, latency_ms), 1)
        frame_id = f"frm-{int(now_s * 1000)}-{uuid.uuid4().hex[:8]}"
        payload = {
            "frame_id": frame_id,
            "width_px": w,
            "height_px": h,
            "frame_jpeg_b64": base64.b64encode(jpeg_bytes).decode("ascii"),
            "model_name": args.model_name,
            "model_version": ul_version,
            "model_license": args.model_license,
            "device": device_label,
            "device_type": device_type,
            "inference_fps": inf_fps,
            "latency_ms": latency_ms,
            "source": source_label,
            "timestamp_ms": int(now_s * 1000),
            "detections": detections,
            "new_events": [d["label"] for d in new_events],
        }
        post_observation(args.server_url, token, payload)

    if args.source_image:
        img_path = Path(args.source_image)
        if not img_path.is_file():
            print(f"[detector] ERROR: source image not found: {img_path}", file=sys.stderr)
            return 1
        frame = cv2.imread(str(img_path))
        ok, enc = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
        if not ok:
            print("[detector] ERROR: failed to encode source image", file=sys.stderr)
            return 1
        handle_frame(enc.tobytes())
        print("[detector] Single image frame processed and posted.")
        return 0

    stream_url = f"{args.camera_url.rstrip('/')}/stream"
    snap_url = f"{args.camera_url.rstrip('/')}/snapshot"
    while True:
        try:
            for jpeg_bytes in iter_mjpeg_jpegs(stream_url):
                t_start = time.time()
                handle_frame(jpeg_bytes)
                if args.once:
                    return 0
                elapsed = time.time() - t_start
                if elapsed < min_interval:
                    time.sleep(min_interval - elapsed)
        except KeyboardInterrupt:
            return 0
        except Exception as exc:
            # Fallback to single /snapshot probe if /stream closes or camera is briefly unavailable.
            try:
                sr = requests.get(snap_url, timeout=3.0)
                if sr.status_code == 200 and sr.content.startswith(b"\xff\xd8"):
                    handle_frame(sr.content)
                    if args.once:
                        return 0
                    time.sleep(min_interval)
                    continue
            except Exception:
                pass
            print(f"[detector] Camera or server unavailable ({exc}); retrying in 2s...", file=sys.stderr)
            if args.once:
                return 1
            time.sleep(2.0)


if __name__ == "__main__":
    raise SystemExit(main())
