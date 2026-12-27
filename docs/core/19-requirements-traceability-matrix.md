**Status:** Partly built

# 19 — Requirements Traceability Matrix (RTM)

Maps major brief requirements to real code files, tests, and honest status from [VERIFY_REPORT.md](../VERIFY_REPORT.md).

| Req ID | Requirement (Brief / User) | Code / Doc Location | Test / Evidence | Status |
| --- | --- | --- | --- | --- |
| REQ-01 | Responsive shell, 19 pages (brief said 18) | `web/src/App.jsx`, `Sidebar.jsx`, `pages.js` | Edge `nav=19`, `ov360=360/360` | Built (`rc360` post-fix `NOT TESTED`) |
| REQ-02 | Offline fonts & single theme file | `web/index.html`, `web/src/index.css` | `smoke.test.js`, `EXTERNAL_REQUESTS: []`, `HARDCODED_COLOUR_HITS=0` | Built & PASS |
| REQ-03 | Shared singleton WS + `Stale > 2 s` | `web/src/lib/wsManager.js`, `RoverConnectionContext.jsx` | `smoke.test.js`, `05-stale-drop.png` | Built & PASS |
| REQ-04 | Protocol agreement (`version`, `seq`, `4096 B`, no secrets) | `docs/messages.md`, `server/src/protocol.js`, `pretend-rover/src/protocol.js` | `safety.test.js` | Built (real ESP32 `NOT TESTED`) |
| REQ-05 | Auth, `scrypt` hash, no default password, RBAC on server | `server/src/auth.js`, `setup-admin.js`, `SecurityPage.jsx` | `safety.test.js`, `17-viewer.png` | Built & PASS |
| REQ-06 | Emergency Stop on every page, latched across reload, unconfirmed msg | `TopBar.jsx`, `EmergencyBanner.jsx`, `ResetEmergencyModal.jsx`, `server/src/emergency.js` | `safety.test.js`, strict Edge (`strict-estop-after-reload.png`, `strict-estop-unconfirmed.png`) | Built (physical E-stop `NOT TESTED`) |
| REQ-07 | Manual control (pad, joystick, arrows, slider, hold-to-move, `300 ms` lease) | `RobotControlPage.jsx`, `pretend-rover/src/index.js` | `rover.test.js`, `safety.test.js`, strict Edge `16/16` | Built (`ArrowDown/Left/Right/Space` `NOT TESTED`) |
| REQ-08 | Single-tab driving lock (same or different user) | `server/src/index.js` (`tokenHash` + `tabId`), `wsManager.js` | `safety.test.js`, strict Edge (`strict-two-tabs-same-login.png`) | Built & PASS |
| REQ-09 | Operating Modes (`Standby` start, `Autonomous` future/off) | `OperatingModesPage.jsx`, `server/src/modeHistory.js` | `rover.test.js`, `safety.test.js`, `clean-11-modes.png` | Built (history/rejection UI `NOT TESTED`) |
| REQ-10 | Overview dashboard + `Simulated` + no fake `0%` | `OverviewPage.jsx` | `02-overview-desktop.png`, `07c78fe` | Built (live `topConfidence: null` `NOT TESTED`) |
| REQ-11 | Network diagnostics, ping test, no Wi-Fi password | `NetworkPage.jsx` | `06-network.png` | Built (weak-signal UI & real Wi-Fi `NOT TESTED`) |
| REQ-12 | Sensor Monitoring (distinct states, limits, charts, IR events) | `SensorMonitoringPage.jsx` | `07-sensors-broken.png` | Built (other card states & real sensors `NOT TESTED`) |
| REQ-13 | Battery & Power (measured only, low/critical warnings) | `BatteryPowerPage.jsx`, `server/src/settings.js` | `clean-08-battery.png`, `strict-low-battery.png` | Built (no-sensor UI & real battery `NOT TESTED`) |
| REQ-14 | Motor Management (output %, faults, RPM w/ encoder, speed limit enforced) | `MotorManagementPage.jsx`, `server/src/index.js`, `pretend-rover/src/index.js` | `rover.test.js`, `safety.test.js`, `strict-motor-fault.png` | Built (real motors/encoders `NOT TESTED`) |
| REQ-15 | System Health (independent cards, diagnostics, safe restart) | `SystemHealthPage.jsx`, `server/src/index.js` | `clean-10-system-health.png`, `strict-ai-not-installed.png` | Built (real ESP32 `NOT TESTED`) |
| REQ-16 | Alerts & TopBar bell sync (ack ≠ resolved) | `AlertsPage.jsx`, `server/src/alerts.js`, `App.jsx` | `safety.test.js`, `15-alerts.png` | Built (`Resolve`/sound UI `NOT TESTED`) |
| REQ-17 | SQLite Logs & History (UTC, redaction, formula-safe CSV, retention) | `LogsHistoryPage.jsx`, `server/src/logsDb.js` | `safety.test.js`, `16-logs.png` | Built (filter/search click `NOT TESTED`) |
| REQ-18 | Live Surveillance (MJPEG proxy, Viewer toggle, Operator/Admin snapshot, crash isolation; no recording/AI) | `pretend-camera/`, `server/src/cameraProxy.js`, `LiveSurveillancePage.jsx` | `pretend-camera` 1/1, `server/test/camera.test.js` 1/1, Edge pass (`p17-*.png`) | Built (real camera & recording `NOT TESTED` / waits for camera choice) |
| REQ-19 | AI Intelligence, Map, Analytics, Device Mgmt, Settings, About, Mission Sessions | `PlaceholderPage.jsx` | Shows `"Not built yet"` | Planned |
| REQ-20 | Real ESP32 firmware & physical E-stop | `docs/parts-list.md` (`firmware/` omitted) | None | Planned (`TBD`) |
| REQ-21 | Real camera & AI inference service | `docs/extra/ai-specification.md` (`ai/` omitted) | None | Planned (`TBD`) |
