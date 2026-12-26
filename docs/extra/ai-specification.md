**Status:** Planned

# AI Specification

> **The real AI system is not built yet.** No `ai/` folder exists. Today `pretend-rover/` emits fake `telemetry.ai` metadata (marked `SIMULATED`) so the protocol and UI cards can be tested.

## Intended Role (from Brief PDF & `docs/messages.md`)

- Run computer-vision detection on a **separate companion computer or laptop** (never on the ESP32 motor-control loop).
- Read video from the camera over a separate media stream; **never** embed raw images or tensors inside JSON control messages.
- Publish compact metadata and up to `10` detections per `telemetry.ai` message (`model_name`, `model_version`, `inference_fps`, `latency_ms`, `detections[]` with `label`, `confidence`, `bbox_norm`, `distance_m`).

## Hard Safety Rules

- AI outputs are **observations only**, never proof of identity or threat.
- AI output **must not** directly trigger hazardous movement or override `control.estop` / `Standby` / operator control.
- Missing confidence must show `Unknown`, never `0%`.
- When the AI module is absent, `System Health` must display `Not Installed` (`HARDWARE_UNAVAILABLE`).

## Decisions Still Open (`TBD`)

| Item | Value |
| --- | --- |
| AI processing hardware | `TBD` (see [parts-list.md](../parts-list.md)) |
| Framework / runtime (brief suggests Python + OpenCV) | `TBD` |
| Supported detection classes | `TBD` |
| Target inference FPS & latency | `TBD` |
| Confidence threshold default | `TBD` |
| Snapshot storage / retention policy | `TBD` |
| Video-to-detection frame sync method | `TBD` |
