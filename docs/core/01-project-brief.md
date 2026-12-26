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
- **Platform:** Laptop and mobile browsers (tested in Microsoft Edge at desktop and `360 px` Overview).

## Scope Today

- **Built (with simulated rover):** Login/roles, shared WebSocket connection, Overview, Robot Control, Operating Modes, Sensor Monitoring, Battery & Power, Motor Management, System Health, Alerts, Logs & History (SQLite + CSV), Network, Security & Users, and Emergency Stop.
- **Not built yet (placeholder pages):** Live Surveillance, AI Intelligence, Map & Navigation, Analytics & Reports, Device Management, Settings, About, and Mission Sessions.
- **Not built yet (hardware/software):** Real ESP32 firmware (`firmware/`), real AI service (`ai/`), physical rover hardware (`TBD` in [parts-list.md](../parts-list.md)).

## Known Differences from the Brief PDF

| Topic | Brief PDF | Real Project |
| --- | --- | --- |
| Number of pages | 18 proposed pages | 19 pages (adds `Mission Sessions`) |
| Backend server | Optional | Required Node.js server (`server/`) |
| Storage | Browser/local storage for prototype | Server SQLite DB + JSON files (`server/data/`) |
| Message format | Flat example JSON + single `telemetry` message | Versioned envelope + 8 separate `telemetry.*` streams ([messages.md](../messages.md)) |
| Hardware | Real ESP32 target | Simulated by `pretend-rover/` (`SIMULATED` badges); hardware is `TBD` |

## Key Rule

Anything that needs unconfirmed hardware or has not been built must be shown as `Unavailable`, `Unknown`, `Not built yet`, or `TBD` — never faked as live data.
