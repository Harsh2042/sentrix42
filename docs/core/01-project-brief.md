**Status:** Partly built

# 01 — Project Brief Summary

This file summarizes the project brief ([SENTRIX_Software_Project_Brief.pdf](../SENTRIX_Software_Project_Brief.pdf), Version 1.0, 18 December 2026) and compares it to what is built today in `sentrix 2`.

## Project Goal

Build one responsive web platform (**SENTRIX / Sentrix 2**) for laptop and mobile browsers to:

- Connect to a rover over local Wi-Fi and WebSockets.
- Control permitted manual movement safely with stop-on-release and stop-on-disconnect.
- Show live readings for sensors, battery, motors, camera, AI, network, and system health.
- Raise and track alerts, and save event logs for troubleshooting and demos.
- Keep control, monitoring, AI, and storage separate so parts can be upgraded later.

## Target Event & Users

- **Event:** TECHEXPO 2027 (from the brief PDF).
- **Roles:** Administrator (`Admin`), Operator (`Operator`), and Viewer (`Viewer`).
- **Platform:** Laptop and mobile browsers (tested in Microsoft Edge at `1366×768`, `1280×720`, and `360–915 px` emulation across all 19 pages; physical phone testing remains pending).

## Scope Today

- **Built (tested with simulated rover/camera):** All **19** web pages — Overview, Robot Control, Live Surveillance, AI Intelligence, Sensor Monitoring, Battery & Power, Motor Management, System Health, Alerts, Operating Modes, Map & Navigation, Logs & History (SQLite + CSV), Analytics & Reports, Device Management, Network, Settings, Security & Users, About (`TECHEXPO 2027`), and Mission Sessions — plus login/roles (flag-based `isRoot`), shared WebSocket manager, Emergency Stop latch, `pretend-rover/`, `pretend-camera/`, and local Python `ai/` detector (`yolo26n.pt` / AGPL-3.0, observations only).
- **Not built yet:** ESP32 motor/sensor firmware (`firmware/` holds the v0.1 LED-only PlatformIO firmware — compiles cleanly, **not tested on a physical board** yet), autonomous navigation & route planning (future scope), video recording (waits on final camera choice), and remote firmware flashing (excluded for prototype safety).
- **Not tested yet / Hardware `TBD`:** Physical emergency stop & real rover driving, real ESP32 sensors/encoders/current sensor/GPS (`Not confirmed` in [parts-list.md](../parts-list.md)), real rover camera & AI detection accuracy (`Not measured`), physical iOS/Android phone touch testing, and HTTPS/WSS encrypted local deployment.

## Known Differences from the Brief PDF

| Topic | Brief PDF | Real Project |
| --- | --- | --- |
| Number of pages | 18 proposed pages | 19 pages (adds `Mission Sessions`) |
| Backend server | Optional | Required Node.js server (`server/`) |
| Storage | Browser/local storage for prototype | Server SQLite DB + JSON files (`server/data/`) |
| Message format | Flat example JSON + single `telemetry` message | Versioned envelope + 8 separate `telemetry.*` streams ([messages.md](../messages.md)) |
| Hardware | Real ESP32 target | Simulated by `pretend-rover/` & `pretend-camera/` (`Simulated` badges); hardware is `Not confirmed` / `TBD` |

## Key Rule

Anything that needs unconfirmed hardware or has not been built must be shown as `Unavailable`, `Unknown`, `Not built yet`, or `TBD` — never faked as live data.
