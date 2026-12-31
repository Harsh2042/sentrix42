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
| Phase 18 | AI Intelligence (`ai/webcam_server.py`, `ai/detector.py`, offline `yolo26n.pt`, isolated ingest token, `AiIntelligencePage.jsx`, detection history & snapshots) | Built (`accuracy: Not measured`) |
| Phase 19 | Mission Sessions (`server/src/missions.js`, `MissionSessionsPage.jsx`, single mission, pause/end stop + standby, restart `interrupted`, 5 s readings, CSV export) | Built |
| Phase 20 | Analytics & Reports (`server/src/analytics.js`, `AnalyticsReportsPage.jsx`, stored-data-only charts, simulated/real separation, daily/weekly views, print/PDF, Viewer no-export) | Built |
| Phase 21 | Device Management (`server/src/devices.js`, `DeviceManagementPage.jsx`, 6 parts, `Not confirmed`, live simulated updates, Admin CRUD, manual firmware history) | Built |
| Design Rollout + Audit Fixes | `docs/DESIGN.md` applied across shell, Login, modals, and all 19 pages; multi-touch `pointerdown` E-stop/Stop; all 8 Medium & 6 Low audit items fixed (`89 PASS / 0 FAIL / 13 NOT TESTED`) | Built |
| Phase 22 | Map & Navigation (`web/src/lib/geo.js`, `MapNavigationPage.jsx`, `wsManager.js` `gpsTrail`, offline SVG coordinate plot, `Simulated` warning, local-only reference markers, distinct stale/no-fix/unavailable/unknown states) | Built (real GPS hardware `TBD`) |
| Root RBAC & Demo Samples | Flag-based `isRoot` root protection (`npm run set-root` CLI only, zero hardcoded usernames), teammate Admin restrictions, `npm run add-user` hidden-password CLI, Demo Mode `Missions`/`Analytics`/`Devices` sample data (`ae18044`) | Built (teammate names & demo password skipped by user for now) |
| Settings Page (brief p. 13 / Page 16) | Consolidated `settings.json` single source of truth, `SettingsContext`, `SettingsPage.jsx`, `robotName`/date-time format, `stopTimeoutMs` `250–500 ms`, `joystickSensitivity`, `movementLock`, sensor limits/units, camera/AI/logs reuse, backup/restore (no secrets), safe restart preserving E-stop, `Not supported` markers, Admin-only writes | Built |
| Security & Users (brief p. 14 / Page 17) | Active sessions (`user`, `browser`, `lastActivityAt`, control status), sign-out releasing control & stopping rover, drive-hold protection against idle sign-out, root-only (`isRoot`) sign-out of other Admins, filtered Access History (logins, failed logins, sign-outs, account/settings changes; no passwords), unencrypted local HTTP notice | Built |
| About Page (Page 18) | `SENTRIX`, `TECHEXPO 2027`, goals, build metadata (`version`, `commit`, `last updated`), `JSON v1.0` rules, `Not added yet` team placeholders, `LaunchKit` & `Ultralytics YOLO (AGPL-3.0)` credits, software structure, honest 3-label feature statuses, `Not confirmed` hardware parts, zero accounts/secrets | Built (team info & hardware models pending) |
| Handover Docs & Demo Launchers | `README.md` troubleshooting, `ROUTES.md`, `messages.md` (`MOVEMENT_LOCKED`), `PIN_MAP.md`, `KNOWN_LIMITS.md`, `DEMO_GUIDE.md`, `ESP32_GUIDE.md`, `HANDOVER.md`, `start-demo.bat`, `stop-demo.bat` | Built (`6f56fe3`, `3db3c29`) |
| Rover Auth, Single `ROVER_SIMULATED` & ESP32 v0.1 (`firmware/`) | `ROVER_AUTH_TOKEN` WS handshake (`Authorization: Bearer` + `X-Rover-Token`, `HTTP 401`), single active rover link (`HTTP 409`), single `ROVER_SIMULATED` source of truth driving UI/SQLite/`/api/sim/*`, `firmware/` Arduino + PlatformIO LED-only firmware (`0.1.0-esp32-led`, pinned `espressif32 @ 6.10.0`, `ArduinoJson @ 7.2.1`, `WebSockets @ 2.6.1`, no motors, `secrets.h` gitignored) | Built (`pio run` PASS; board tests `NOT TESTED`) |

## Remaining Phases (`Planned` / `TBD`)

| Next Work | Depends On | Status |
| --- | --- | --- |
| Video recording | Final camera choice (`TBD`) | Planned (`TBD`) |
| Real ESP32 firmware (`firmware/`) | Parts finalized in [parts-list.md](../parts-list.md) | Planned (`TBD`) |
| Real GPS receiver, encoders, current sensor & assembled rover | Hardware selected and wired | Planned (`TBD`) |
| Hardware-in-the-loop safety testing | Assembled rover + physical E-stop | Planned (`TBD`) |
| TLS/WSS + deployment hardening | Deployment target decided | Planned (`TBD`) |
