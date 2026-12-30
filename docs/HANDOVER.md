# SENTRIX — Project Handover Index

This page links every guide, technical contract, and test report for the **SENTRIX** rover web console (`TECHEXPO 2027`).

## Handover Documents (Start Here)

| # | Document | Purpose |
| --- | --- | --- |
| 1 | [README.md](../README.md) | Setup, install, first Admin account, run, build, tests, AI setup, and troubleshooting. |
| 2 | [ROUTES.md](ROUTES.md) | Every page (all 19), `#/<id>` address, main frontend/backend files, and role permissions. |
| 3 | [messages.md](messages.md) | Shared JSON `v1.0` message agreement between web app, server, and ESP32 (commands, telemetry, error codes, examples). |
| 4 | [PIN_MAP.md](PIN_MAP.md) | ESP32 pin assignments, power/wiring safety notes, and software defaults (`TBD` where undecided). |
| 5 | [KNOWN_LIMITS.md](KNOWN_LIMITS.md) | Honest list of what is **not built**, **not tested yet**, and **simulated**. |
| 6 | [DEMO_GUIDE.md](DEMO_GUIDE.md) | How to start locally or on Demo Mode, 5-minute demo order, and failure recovery steps. |
| 7 | [ESP32_GUIDE.md](ESP32_GUIDE.md) | One-page build, safety, connection, and bench-test guide for the hardware teammate. |
| 8 | [FINAL_TEST.md](FINAL_TEST.md) | Final testing report against Brief PDF Section 8, fresh-clone check, safety sweeps, and 114-view matrix. |

## Additional Reference Documents

| Document | Purpose |
| --- | --- |
| [parts-list.md](parts-list.md) | Core 11 hardware categories (models marked `TBD` / `Not confirmed` until confirmed). |
| [VERIFY_REPORT.md](VERIFY_REPORT.md) | Historical verification log across Phases 1–22, Settings, Security & Users, and About. |
| [DESIGN.md](DESIGN.md) | Shared colors, fonts (`Archivo`, `IBM Plex Sans`), cards, buttons, and badges. |
| [SENTRIX_Software_Project_Brief.pdf](SENTRIX_Software_Project_Brief.pdf) | Original project brief (Version 1.0, 18 December 2026). |
| [core/01-project-brief.md](core/01-project-brief.md) | Short summary of project scope vs brief PDF. |
| [core/07-system-architecture.md](core/07-system-architecture.md) | System diagram and component responsibilities. |
| [core/14-implementation-plan.md](core/14-implementation-plan.md) | Completed phases and remaining planned work. |

## Current Project State

- **Web app (`web/`):** All 19 pages built, responsive down to `360 px`, offline fonts, optional Vercel Demo Mode (`https://sentrix42.vercel.app`).
- **Backend (`server/`) & simulators (`pretend-rover/`, `pretend-camera/`):** Role enforcement, flag-based `isRoot`, single-tab lock, `250–500 ms` lease (`300 ms` default), E-stop latch, SQLite logs/missions/analytics/devices.
- **AI service (`ai/`):** Separate Python webcam MJPEG server (`127.0.0.1:4003`) + offline `yolo26n.pt` detector (AGPL-3.0, accuracy **`Not measured`**, observations only).
- **Hardware (`firmware/`):** **Not built yet** — waiting for confirmed hardware models and pin map.
- **Passwords & secrets:** Never stored in Git. First Admin is created locally with `cd server` → `npm run setup-admin`; additional accounts use `npm run add-user`; single root Admin flag uses `npm run set-root`.

## Quick Verification Commands (Run from Repository Root)

```powershell
npm test                                               # All 4 JS suites (camera, rover, server, web)
npm --prefix web run build                             # Production web build
ai\.venv\Scripts\python.exe -m pytest ai/test_ai.py -v # Python AI tests
```
