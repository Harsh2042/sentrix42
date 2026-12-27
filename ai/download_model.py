"""Download the pretrained Ultralytics nano detection model once into ai/models/.

After this runs once, ai/detector.py loads the local .pt file strictly offline.
Licence: AGPL-3.0 (Ultralytics). See https://docs.ultralytics.com/ and ai/requirements.txt.
"""

from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
DEFAULT_MODEL_NAME = os.environ.get("AI_MODEL_NAME", "yolo26n.pt").strip() or "yolo26n.pt"
TARGET_PATH = Path(os.environ.get("AI_MODEL_PATH", str(MODELS_DIR / DEFAULT_MODEL_NAME))).resolve()


def main() -> int:
    if TARGET_PATH.exists() and TARGET_PATH.stat().st_size > 1_000_000:
        print(f"[download_model] Already downloaded (offline ready): {TARGET_PATH} ({TARGET_PATH.stat().st_size} bytes)")
        return 0

    TARGET_PATH.parent.mkdir(parents=True, exist_ok=True)
    print(f"[download_model] Downloading pretrained model {DEFAULT_MODEL_NAME} -> {TARGET_PATH} ...")
    try:
        from ultralytics import YOLO
    except ImportError:
        print("[download_model] ERROR: ultralytics is not installed. Run pip install -r ai/requirements.txt", file=sys.stderr)
        return 1

    # Load by name so Ultralytics fetches the official pretrained weights once.
    old_cwd = os.getcwd()
    try:
        os.chdir(str(TARGET_PATH.parent))
        YOLO(DEFAULT_MODEL_NAME)
        downloaded = TARGET_PATH.parent / DEFAULT_MODEL_NAME
        if downloaded.exists() and downloaded.resolve() != TARGET_PATH:
            shutil.move(str(downloaded), str(TARGET_PATH))
    finally:
        os.chdir(old_cwd)

    if not TARGET_PATH.exists():
        print(f"[download_model] ERROR: Expected model file not found at {TARGET_PATH}", file=sys.stderr)
        return 1

    print(f"[download_model] Saved {TARGET_PATH} ({TARGET_PATH.stat().st_size} bytes). Offline inference ready.")
    print("[download_model] Licence note: Ultralytics YOLO weights are AGPL-3.0 (commercial closed-source requires Enterprise License).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
