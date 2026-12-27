**Status:** Partly built *(Pretrained `yolo26n.pt` wired offline in Phase 18; accuracy evaluation not performed yet)*

# ML Model Card

## Model Details

- **Model name / architecture:** `yolo26n.pt` (Ultralytics nano object detection model)
- **Package version tested:** `ultralytics 8.4.262` (`torch 2.11.0+cpu`, Python `3.14.10`)
- **Owner / source:** Ultralytics pretrained weights (downloaded once locally via `ai/download_model.py` into gitignored `ai/models/yolo26n.pt`; runtime sets `YOLO_OFFLINE=true`)
- **License:** **AGPL-3.0** (free for academic, educational, personal, and open-source AGPL-3.0 use; commercial closed-source distribution requires an Ultralytics Enterprise License)
- **Task:** General 2D object detection on camera frames (`COCO 80 classes`; no face recognition)

## Training & Evaluation Data

- **Pretraining dataset:** COCO (standard Ultralytics pretrained checkpoint)
- **SENTRIX project dataset / split:** `TBD` (not collected yet)
- **Known biases / blind spots:** Low light, motion blur, indoor vs. outdoor glare, unusual rover camera height/angle (`TBD` — not tested on rover)

## Metrics

- **Accuracy (mAP / Precision / Recall):** **Not measured**
- **Measured dev-laptop CPU check (single offline frame):** `459.4 ms` inference latency on `ultralytics/assets/bus.jpg` (`810×1080`, CPU only — **not** a rover hardware benchmark)
- **Target rover hardware FPS / latency / power / thermal draw:** **Not measured**

## Intended Use & Limits

- **Intended use:** Display advisory `"<label> detected"` observations synced to the checked frame for a human operator on the `AI Intelligence` page.
- **Out-of-scope use:** Autonomous safety decisions, weapon/enforcement decisions, identity or face recognition, threat classification, or replacing human supervision and the physical emergency stop.

## Ethical / Privacy Notes

- Camera feeds may capture bystanders during demos (`TECHEXPO 2027`).
- Event snapshots stay strictly local on the laptop (`server/data/ai-snapshots/`, excluded from Git) and are pruned with the configured log retention window. See [privacy-specification.md](./privacy-specification.md).
