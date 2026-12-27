**Status:** Partly built

# 14 — Implementation Plan

Status of the build phases in this repository (`sentrix 2`). Note that the brief PDF groups work into 4 broader phases; the repo built incrementally across Phases 1–16 plus verification fixes.

## Completed Phases (Simulated Hardware)

| Phase | Scope | Status |
| --- | --- | --- |
| Phase 1 (docs) | `docs/messages.md` and `docs/parts-list.md` | Built (hardware parts remain `TBD`) |
| Phase 2 (setup) | React/Vite/Tailwind `web/`, Node `server/` & `pretend-rover/`, `.gitignore`, Git, `README.md`, `index.css` tokens | Built (in `fc2e17f`, `80eb398`, `437e022`; `ai/` and `firmware/` omitted intentionally) |
| Phase 3 | Responsive 19-page shell, TopBar, Sidebar, StateBoxes | Built (fixed `360 px` TopBar in `3f601e8`, alert bell sync in `6cfd62a`) |
| Phase 4 | Pretend rover & singleton WebSocket manager, `Stale > 2 s`, `Simulated` badges | Built |
| Phase 5 | Login/logout, `scrypt`, `setup-admin`, RBAC, session timeout, audit log | Built |
| Phase 6 | Red Emergency Stop on every authenticated page, latched until confirmed reset | Built |
| Phase 7 | Robot Control (pad, joystick, arrows, slider, hold-to-move, single-tab lock) | Built (two-tab lock fixed in `7d9e1e4`; held-stop bug fixed in `0ff9495`) |
| Phase 8 | Operating Modes (`Standby`, `Manual`, `Monitoring`, `Assisted`, `Emergency`, `Autonomous` off) | Built |
| Phase 9 | Overview home page with cards, quick links, charts, activity | Built |
| Phase 10 | Network page (link info, ping test, reconnect steps, no passwords) | Built |
| Phase 11 | Sensor Monitoring page (cards, limits, charts, IR events, distinct fault states) | Built |
| Phase 12 | Battery & Power page (measured only, no guessing, safe limits) | Built |
| Phase 13 | Motor Management page (output %, faults, RPM only with encoders, speed limit enforced) | Built (limit enforcement fixed in `61ed45c`) |
| Phase 14 | System Health page (independent part cards, diagnostics, safe restart) | Built (`Simulated` card badges in `891fc26`) |
| Phase 15 | Alerts & Notifications (ack vs resolve, pinned critical safety alerts) | Built |
| Phase 16 | Logs & History (SQLite UTC, filters, search, formula-safe CSV, retention) | Built (`Simulated` row badges in `891fc26`) |
| Fixes + Strict Verification | `npm test` suite, strict Edge `/sim/status` pass (`16/16`), updated `VERIFY_REPORT.md` | Built (`2f81fa0`, `ca0f712`) |
| Phase 17 | Live Surveillance (`pretend-camera/` MJPEG, `server/src/cameraProxy.js`, `LiveSurveillancePage.jsx`, RBAC, Viewer toggle, Operator/Admin snapshots, crash isolation; no recording or AI) | Built (recording waits for final camera choice) |

## Remaining Phases (`Planned` / `TBD`)

| Next Work | Depends On | Status |
| --- | --- | --- |
| Remaining 7 UI pages (`AI Intelligence`, `Map & Navigation`, `Analytics & Reports`, `Device Management`, `Settings`, `About`, `Mission Sessions`) | Hardware choices / user approval (Phase 18+ not started) | Planned |
| Video recording | Final camera choice (`TBD`) | Planned (`TBD`) |
| Real ESP32 firmware (`firmware/`) | Parts finalized in [parts-list.md](../parts-list.md) | Planned (`TBD`) |
| Real camera stream & AI service (`ai/`) | Camera & AI computer chosen | Planned (`TBD`) |
| Hardware-in-the-loop safety testing | Assembled rover + physical E-stop | Planned (`TBD`) |
| TLS/WSS + demo network hardening | Deployment target decided | Planned (`TBD`) |
