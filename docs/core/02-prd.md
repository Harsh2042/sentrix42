**Status:** Partly built

# 02 — Product Requirements Document (PRD)

## Product Summary

SENTRIX (`sentrix 2`) is a local web console for commanding, monitoring, diagnosing, and logging a Wi-Fi-connected rover. Today it runs with a simulated rover (`pretend-rover/`). Real hardware models are `TBD` in [parts-list.md](../parts-list.md).

## Goals

1. Safe manual control: movement only while held, stops on release, blur, hidden tab, tab close, disconnect, or `300 ms` lease timeout.
2. Independent emergency stop: visible on every authenticated page, latched until confirmed reset, overrides lock and mode.
3. Honest data display: separates `Online`, `Offline`, `Connecting`, `Stale` (`> 2 s`), `Unavailable`, `Unknown`, `Warning`, and `Critical`. Marks pretend data `Simulated`.
4. Role-based security: server checks roles on every HTTP request and WebSocket command.
5. Complete records: saves logs in SQLite with UTC ISO-8601 timestamps and formula-safe CSV export.

## Non-Goals (Current Phase)

- Autonomous driving (shown as `FUTURE · OFF` and rejected).
- Public internet hosting or remote firmware flashing.
- Real camera streaming, video recording (waiting for the final camera choice), or live AI inference (`Planned`).
- Empty placeholder `ai/` or `firmware/` folders.

## Page Requirements Status (19 Pages)

| # | Page | Priority (Brief) | Status |
| --- | --- | --- | --- |
| 1 | Overview | Essential | Built |
| 2 | Robot Control | Essential | Built |
| 3 | Live Surveillance | Conditional on camera | Built (simulated MJPEG camera proxy; recording waits for final camera choice) |
| 4 | AI Intelligence | Advanced / conditional | Planned (`Not built yet`) |
| 5 | Sensor Monitoring | Essential for installed sensors | Built |
| 6 | Battery & Power | Essential / sensor-dependent | Built |
| 7 | Motor Management | Essential / feedback-dependent | Built |
| 8 | System Health | Essential | Built |
| 9 | Alerts | Essential | Built |
| 10 | Operating Modes | Essential | Built |
| 11 | Map & Navigation | Future / hardware-dependent | Planned (`Not built yet`) |
| 12 | Logs & History | Essential | Built |
| 13 | Analytics & Reports | Advanced | Planned (`Not built yet`) |
| 14 | Device Management | Advanced | Planned (`Not built yet`) |
| 15 | Network | Essential | Built |
| 16 | Settings | Essential | Planned (`Not built yet`) — battery/motor/log settings live inside their own pages today |
| 17 | Security & Users | Essential | Built |
| 18 | About | Informational | Planned (`Not built yet`) |
| 19 | Mission Sessions | Added beyond brief PDF (19 vs 18) | Planned (`Not built yet`) |

## Key Functional Requirements

- **Authentication:** No default password. First Admin created with `npm run setup-admin`. Passwords hashed with `scrypt`.
- **Single driving tab:** Control belongs to one browser tab (`tokenHash` + `tabId`), not the whole login session.
- **Speed limit:** Server and rover reject `speed_pct` above the saved limit with `INVALID_RANGE`.
- **Alert bell:** Top bar shows saved server unread count (`GET /api/alerts`).
- **Logs:** No passwords or secret tokens saved in SQLite or CSV. Retention configurable by Admin (`1–365` days).

## Open Product Decisions

- Final hardware parts (ESP32, motors, driver, battery, camera, AI computer, GPS): `TBD`.
- Whether `Mission Sessions` stays as page 19 or is merged later: `TBD`.
- Real video protocol (`webrtc`, `rtsp`, or `mjpeg`): `TBD` (Phase 17 uses MJPEG with `pretend-camera/`).
- Video recording storage/format: waits for the final camera choice (`TBD`).
