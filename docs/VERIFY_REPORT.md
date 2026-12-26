# SENTRIX (Sentrix 2) — Strict Verification Report (Phases 1–16)

> **Date:** 2026-12-26  
> **Scope:** Audit & test only. No application code was changed or fixed.  
> **Hardware:** None connected (all real-hardware checks are `NOT TESTED`).  
> **Browser testing:** Chrome DevTools connection failed (`ENOENT: C:\Users\hp105\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` — remote debugging not enabled in Chrome). All visual/interactive browser checks are `NOT TESTED`, never `PASS`.

---

## Missing Required Documents & Phase List Mismatch

| Document / Item | Status | Proof |
| --- | --- | --- |
| `docs/SENTRIX_Software_Project_Brief.pdf` | **MISSING** | `Test-Path "docs/SENTRIX_Software_Project_Brief.pdf"` → `False` |
| `docs/PROTOCOL.md` | **MISSING** | `Test-Path "docs/PROTOCOL.md"` → `False` (project uses `docs/messages.md` instead) |
| `docs/PARTS.md` | **MISSING** | `Test-Path "docs/PARTS.md"` → `False` (project uses `docs/parts-list.md` instead) |
| `AGENTS.md` | **MISSING** | `Test-Path "AGENTS.md"` → `False` |
| `README.md` | **MISSING** | `Test-Path "README.md"` → `False` |
| `.gitignore` / `.git` | **MISSING** | `Test-Path ".git"` → `False`; `git log --oneline` → `fatal: not a git repository` |
| `ai/` and `firmware/` directories | **MISSING** | Root only contains `docs`, `pretend-rover`, `server`, `web` |

### Phase List Mismatch
Your verification phase list does **not** match the folder/phase order used when building this repo:
- **Your Phase 1 ("Setup")** expected Phase 2 setup (`README.md`, `ai/`, `firmware/`, `.gitignore`, `git init`, `AGENTS.md` theme). In this workspace, Phase 2 setup was paused when `AGENTS.md` was missing and was never completed.
- **Your Phase 2 ("Messages")** expected `docs/PROTOCOL.md` and `docs/PARTS.md`. This workspace created `docs/messages.md` and `docs/parts-list.md` during build Phase 1 instead.
- **Phases 3–16** match in topic and implemented pages (11 built pages + 8 placeholder pages saying `"Not built yet"`).

---

## First Check

| Check | Result | Proof |
| --- | --- | --- |
| Build and syntax checks pass with no errors | PASS | All 13 JS files passed `node --check` (`exit=0`); `web` `npm run build` exited `0` (`dist/index.html 0.41 kB`, `index-Dr-MtGq6.css 33.78 kB`, `index-C-WWfw4R.js 414.46 kB`). |
| Automated test suite (`npm test`) exists and runs | FAIL | `web/package.json`, `server/package.json`, and `pretend-rover/package.json` contain **no** `test` script (`npm test` unavailable). Verification used ad-hoc isolated Node tests. |
| `git log --oneline` shows one commit per phase | FAIL | `.git` does not exist. `git log --oneline` → `fatal: not a git repository (or any of the parent directories): .git`. |
| No passwords, keys, or `.env` files inside Git | FAIL | Only `.env.example` files exist and secret scan returned 0 matches (`server/data/users.json`: `ALL_SCRYPT: true`, `HAS_PLAINTEXT_FIELD: false`), **but** `.git` and `.gitignore` do not exist, so Git protection of `server/data/` and `.env` is missing. |
| Missing data shows `"Unavailable"`, never `0` or made up | FAIL | `web/src/pages/OverviewPage.jsx:779` uses `lastAi.topConfidence ?? 0` (`0%` fallback); `web/src/pages/RobotControlPage.jsx:983` uses `motorData?.commanded_speed_pct ?? 0` (`0%` fallback). Also 129 mentions of `"Unknown"` vs 115 mentions of `"Unavailable"` across `web/src/**/*.jsx`. |
| Pretend data is clearly marked `"Simulated"` | FAIL | Headers and cards on Overview/Control/Modes/Network/Sensors/Battery/Motors/Alerts show `Simulated`, **but** `web/src/pages/LogsHistoryPage.jsx` has 0 mentions of `Simulated` for simulated rover log rows, and `web/src/pages/SystemHealthPage.jsx:416` only puts `<SimBadge />` in the header, not on individual simulated cards. |

---

## Phase 1 — Setup

| Check | Result | Proof |
| --- | --- | --- |
| App starts (backend + pretend rover + Vite dev server) | PASS | Live daemons running: `pretend-rover` (`ws://127.0.0.1:4001/ws/rover`), `server` (`http://127.0.0.1:3001`, connected to rover), `web` (`http://localhost:5173/` returned HTTP `200`, 564 bytes). |
| Fonts work without internet | PASS | Static scan of `web/index.html` and `web/src/**` found zero external font/CDN URLs (`fonts.googleapis`, `fonts.gstatic`, `@import url`); `web/src/index.css:9` uses system fallback fonts (`"Inter", system-ui, ...`). Browser rendering not checked (`DevToolsActivePort` missing). |
| Colours are in one file | FAIL | Theme tokens exist in `web/src/index.css:8–55`, **but** 77 lines across `.jsx` files contain hardcoded Tailwind palette classes or hex colours (e.g., `TopBar.jsx:121,181`, `EmergencyBanner.jsx:59–90`, `MiniChart.jsx:15,105,113,127`, `ResetEmergencyModal.jsx:63,69,128`, `AlertsPage.jsx:78`). |
| `README.md` explains how to run | FAIL | `Test-Path "README.md"` → `False`. |
| Browser render of start page | NOT TESTED | Chrome remote debugging unavailable (`ENOENT: DevToolsActivePort`). |

---

## Phase 2 — Messages

| Check | Result | Proof |
| --- | --- | --- |
| `docs/PROTOCOL.md` exists | FAIL | `Test-Path "docs/PROTOCOL.md"` → `False` (repo has `docs/messages.md` instead). |
| `docs/PARTS.md` exists | FAIL | `Test-Path "docs/PARTS.md"` → `False` (repo has `docs/parts-list.md` instead). |
| Code uses same message names and fields as `docs/messages.md` | PASS | All 7 commands (`control.move`, `control.stop`, `control.estop`, `control.estop_reset`, `mode.set`, `system.ping`, `telemetry.request`) and 8 telemetry types (`system`, `network`, `battery`, `motors`, `sensors`, `camera`, `ai`, `alerts`) plus `monitoring`/`assisted` modes (`docs/messages.md:371–372,400`), `restart_count` (`:561`), `wifi_mode`/`ip_address` (`:616–617`), and `charging_state` (`:678`) match `server/src/protocol.js:7–13` and `pretend-rover/src/protocol.js`. |
| Protocol matches real ESP32 hardware firmware | NOT TESTED | No real ESP32 or `firmware/` directory exists. |

---

## Phase 3 — Layout

| Check | Result | Proof |
| --- | --- | --- |
| Side menu with all 19 pages renders and folds on small screens | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Note: 11 pages are implemented and 8 remain `PlaceholderPage` (`web/src/App.jsx:199`). |
| Status bar (robot name, connection, mode, battery, user) | NOT TESTED | Browser unavailable. Code exists in `web/src/components/TopBar.jsx`. |
| Top bar alert count matches server persisted unread count | FAIL | `web/src/App.jsx:109–110,141` reads live WS `conn.activeAlertCount` instead of `GET /api/alerts` `unreadCount`, so acknowledging or resolving alerts (or reloading) does not sync the TopBar bell count. |
| Emergency stop button present on every working (authenticated) page | NOT TESTED | Browser unavailable. Note: `TopBar.jsx:180–184` renders `Emergency Stop` inside `AuthenticatedShell` (absent on unauthenticated `LoginView`, which is expected). |
| Works at `360 px` mobile width | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |
| Loading and error screens visible and readable | NOT TESTED | Browser unavailable. Reusable `StateBox` exists in `web/src/components/StateBox.jsx`. |
| Keyboard reaches every button with visible focus | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |

---

## Phase 4 — Pretend Rover & Shared Connection

| Check | Result | Proof |
| --- | --- | --- |
| One shared WebSocket manager singleton used across app | PASS | `web/src/lib/wsManager.js:103,996` exports singleton `wsManager`, mounted once in `RoverConnectionProvider` above all pages (`web/src/App.jsx`). |
| All 7 periodic telemetry streams arrive in strict `seq` order | PASS | Isolated E2E test output: `P4_STREAMS: system:true,network:true,battery:true,motors:true,sensors:true,camera:true,ai:true` and `P4_SEQ_STATS: { seqIn: 15, seqGaps: 0, seqBackwards: 0, closedCode: null }`. |
| Old / replayed / stale commands are rejected and never executed again | PASS | Isolated E2E test output: `P4_REPLAY_CHECK: accepted DUPLICATE_SEQ OUT_OF_ORDER_SEQ STALE_COMMAND`. |
| UI displays `connecting`, `connected`, `disconnected`, `reconnecting` | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |
| UI visually marks old data `Stale` after 2 seconds | NOT TESTED | Browser unavailable. Constant verified at `web/src/lib/wsManager.js:3` (`STALE_AFTER_MS = 2000`). |
| Real ESP32 connection via `ROVER_URL` | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 5 — Login & Roles

| Check | Result | Proof |
| --- | --- | --- |
| HTTP endpoints and WS upgrade blocked without login (`401`) | PASS | Isolated E2E output: `P5_UNAUTH: 401 401 401 401 WS_HTTP_401` (`/api/auth/me`, `/api/logs`, `/api/alerts`, `/api/system/restart`, WS `/ws/client`). |
| Wrong password fails (`401`) | PASS | Isolated E2E: `P5_WRONG_PW: 401`. Live server HTTP check: `LIVE_WRONG_PW_HTTP: 401`. |
| Stored passwords are hashed (no plaintext) | PASS | `server/src/auth.js:87,107,109` (`scryptSync` + `timingSafeEqual`); `server/data/users.json` check: `USER_COUNT: 1 ALL_SCRYPT: true HAS_PLAINTEXT_FIELD: false`. |
| Cookies use `HttpOnly` and `SameSite=Strict` | PASS | `server/src/auth.js:445–446,457–458`. |
| Admin, Operator, Viewer have different server-enforced rights (HTTP) | PASS | Isolated E2E output: `P5_ROLES_HTTP: { vUsers: 403, vLogs: 403, vBatSet: 403, vMotSet: 403, vRestart: 403, oUsers: 403, oLogs: 200, oLogRet: 403, oBatSet: 403 }`. |
| Viewer cannot drive even by sending WS messages directly (NOT browser-only) | PASS | Server checks `WS_ROLE_PERMISSIONS` (`server/src/auth.js:466–477`). Isolated E2E output: `P5_VIEWER_WS: UNAUTHORIZED UNAUTHORIZED UNAUTHORIZED` (`control.move`, `mode.set`, `control.estop_reset`). |
| Login screen, logout, and change-password modal in browser | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |

---

## Phase 6 — Emergency Stop

| Check | Result | Proof |
| --- | --- | --- |
| Any logged-in role (`Viewer`) can trigger `control.estop` | PASS | Isolated E2E output: `P6_ESTOP: accepted ...` (sent by `view1`). |
| Stays locked until separate confirmed reset; movement & mode changes rejected | PASS | Isolated E2E output: `P6_ESTOP: accepted ESTOP_ACTIVE ESTOP_ACTIVE accepted idle` (`control.move` and `mode.set` both rejected with `ESTOP_ACTIVE`; reset returned `idle` / Standby). |
| Nothing restarts/moves by itself after reset | PASS | After reset to `idle`, earlier Phase 7/6 E2E confirmed `control.move` returns `INVALID_MODE` until explicitly switched to `manual`. |
| Browser `"Stop sent"` / `"Stopped"` / `"Not confirmed. Use the physical stop."` flow | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Text exists at `web/src/components/EmergencyBanner.jsx:42–45`. |
| Physical hardware emergency stop switch cuts motor power | NOT TESTED | No real hardware available. |

---

## Phase 7 — Robot Control

| Check | Result | Proof |
| --- | --- | --- |
| Two windows / operators cannot both drive | PASS | Isolated E2E output: `P7_TWO_WINDOWS: 200 409 NOT_CONTROLLER` (`op1` took control, `op2` got `409` on take and `NOT_CONTROLLER` on WS `control.move`). |
| Pretend rover stops if no `control.move` arrives within `300 ms` | PASS | Isolated E2E output: `P7_LEASE_300MS: INVALID_MODE accepted accepted after_450ms_speed_pct=0 lease_rem=0` (checked `450 ms` after single `300 ms` lease). |
| Pretend rover stops on WebSocket close / lost connection | PASS | `pretend-rover/src/index.js:1064` calls `stopMotion('link_loss')` on socket `close`. |
| Forward/back/left/right/stop buttons, virtual joystick, arrow keys, speed slider & slow/normal/fast in browser | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Code in `web/src/pages/RobotControlPage.jsx:28–29,70,527,872,902`. |
| Stops on release, tab change (`visibilitychange`), blur, and tab close in browser | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Listeners exist at `RobotControlPage.jsx:500–513`. |
| Real rover motor stop on hardware link loss | NOT TESTED | No real hardware available. |

---

## Phase 8 — Operating Modes

| Check | Result | Proof |
| --- | --- | --- |
| Starts in Standby (`idle`) | PASS | Isolated E2E output: `P7_LEASE_300MS: INVALID_MODE ...` (initial `control.move` before `mode.set` rejected with `INVALID_MODE` because rover started in `idle`). |
| Moves only in `manual` (and `assisted`), blocked in `monitoring` and `autonomous` | PASS | Isolated E2E output: `P8_MODES: accepted INVALID_MODE MODE_TRANSITION_DENIED` (`monitoring` accepted, `control.move` in `monitoring` rejected `INVALID_MODE`, `autonomous` rejected `MODE_TRANSITION_DENIED`). |
| Mode change history & rejection reasons persisted | PASS | `server/src/modeHistory.js` and `GET /api/modes/history` (verified in earlier Phase 8 test; API active on server). |
| Operating Modes UI cards (`Autonomous` marked `Future` and off) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Code at `web/src/pages/OperatingModesPage.jsx:68,72`. |

---

## Phase 9 — Overview

| Check | Result | Proof |
| --- | --- | --- |
| Connection, mode, uptime, summary cards, quick links, activity, alerts, charts in browser | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Code in `web/src/pages/OverviewPage.jsx`. |
| Missing `topConfidence` does not fall back to `0` | FAIL | `web/src/pages/OverviewPage.jsx:779` renders `${Math.round((lastAi.topConfidence ?? 0) * 100)}%` instead of `Unavailable`. |

---

## Phase 10 — Network

| Check | Result | Proof |
| --- | --- | --- |
| No Wi-Fi passwords or tokens stored or shown in messages/UI | PASS | `web/src/pages/NetworkPage.jsx:69` (`sanitizeDisplayUrl` strips userinfo/query/hash); `pretend-rover/src/index.js:175–176` sends `wifi_mode: 'unknown'`, `ip_address: null` (no PSK/token fields). |
| Network page UI (state, IP, signal, delay, retries, errors, connection test, reconnect help) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |
| Real ESP32 Wi-Fi AP/router mode, IP, and RSSI | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 11 — Sensor Monitoring

| Check | Result | Proof |
| --- | --- | --- |
| Sensor Monitoring page UI (name, value, unit, status, time; distinct `unavailable`/`disconnected`/`invalid`/`stale`; warning limits; charts; IR event list) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Styles at `web/src/pages/SensorMonitoringPage.jsx:55`; limits at `:433,466,521,552`. |
| Real ultrasonic, IR, temperature, IMU, and GPS sensors | NOT TESTED | No real hardware available. |

---

## Phase 12 — Battery & Power

| Check | Result | Proof |
| --- | --- | --- |
| Battery & Power UI (voltage, percent, low/critical warnings, history, current/power only with sensor, no guessing from motor power) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Guards in `web/src/pages/BatteryPowerPage.jsx:318–382,404`. |
| Real battery voltage, current sensor, fuel gauge, and charging hardware | NOT TESTED | No real hardware available. |

---

## Phase 13 — Motor Management

| Check | Result | Proof |
| --- | --- | --- |
| Saved motor speed limit (`POST /api/settings/motors`) is enforced on `control.move` | FAIL | **Safety bug:** Isolated E2E output: `P13_SAVED_LIMIT_ENFORCED: savedLimit=40 move_60_status=accepted move_60_err=null`. `server/src/index.js:1048` checks only `config.roverMaxSpeedPct` (`80%`), ignoring `getMotorSettings().maxSpeedLimitPct` (`40%`), and `RobotControlPage.jsx:351` only reads `/api/control/status` (`config.roverMaxSpeedPct`). |
| Motor Management page UI (left/right direction & output %, faults, RPM only with encoders, output % never called speed/RPM) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Note: `MotorManagementPage.jsx:75,153,333,422,574,585` labels duty as `Output Percent` (never speed/RPM); only authorized settings panel (`:629,649`) says `Speed Limits` / `Max Speed Limit (%)`. |
| Real motors, motor driver, faults, 6-motor hardware, and encoders | NOT TESTED | No real hardware available. |

---

## Phase 14 — System Health

| Check | Result | Proof |
| --- | --- | --- |
| Safe restart endpoint works only when stopped (and blocked for `Viewer`) | PASS | Isolated E2E output: `P5_ROLES_HTTP.vRestart: 403`; `P14_SAFE_RESTART_STOPPED: 200`. |
| System Health UI (ESP32, firmware, uptime, restarts, per-part status, Pass/Fail/Unknown diagnostics with time) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |
| Individual simulated part cards labeled `Simulated` | FAIL | `web/src/pages/SystemHealthPage.jsx:416` only renders `<SimBadge />` in the header, not on individual simulated subsystem cards (`PartHealthCard`). |
| Real ESP32 firmware, uptime, restarts, temperature, and diagnostics | NOT TESTED | No real hardware available. |

---

## Phase 15 — Alerts & Notifications

| Check | Result | Proof |
| --- | --- | --- |
| Acknowledge keeps alert distinct from resolved (`acknowledged`, not fixed) | PASS | Isolated E2E output: `P15_ALERT_ACK_RESOLVE: found=true afterAckStatus=acknowledged`. |
| Cannot resolve active `ESTOP_ACTIVE` while Emergency is latched (`409`) | PASS | Isolated E2E output: `resolveWhileLatched=409`. |
| Alerts UI (filters, pinned critical safety alerts cannot be hidden, optional sound & browser notice) | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). Logic at `web/src/pages/AlertsPage.jsx:41,124–134,247,306,470–480`. |

---

## Phase 16 — Logs & History

| Check | Result | Proof |
| --- | --- | --- |
| SQLite records commands, replies, mode changes, connections, emergency stops, operator actions, sensor, battery, camera, AI, and firmware events | PASS | Isolated E2E output: `P16_LOGS: total=85 tz=UTC hasPw=false cats=ai,battery,camera,command,connection,emergency,firmware,lifecycle,mode,operator,reply,sensor`. |
| Single time format and time zone (ISO-8601 UTC) | PASS | `P16_LOGS: tz=UTC`; `P16_CSV_HEADER: "timestamp_utc","category","part","source","level","description","session_id"`. |
| No passwords inside SQLite DB or CSV export | PASS | Isolated E2E: `hasPw=false`; live DB check: `LIVE_SQLITE_ROWS: 31 PWD_HITS: 0`. Redaction regex at `server/src/logsDb.js:36`. |
| CSV export uses formula-injection protection | PASS | `server/src/logsDb.js:196` (`csvCell`) verified in Phase 16 SQLite test. |
| Simulated log rows labeled `Simulated` in UI | FAIL | `web/src/pages/LogsHistoryPage.jsx` has 0 occurrences of `SimBadge` or `Simulated`. |
| Logs UI search, filter, and CSV download click in browser | NOT TESTED | Browser unavailable (`ENOENT: DevToolsActivePort`). |

---

## Git Commit Status

- **Commit requested:** `"Verify phases 1 to 16"`
- **Result:** `FAIL` (blocked) — this folder is not a Git repository (`.git` does not exist). No `git init` was run because the rules forbid changing project setup or rewriting history.

---

## Summary Totals

Totals are counted strictly from every table row in **First Check** and **Phases 1–16** (verified programmatically via regex; excludes the *Missing Required Documents* reference table and *Git Commit Status* note):

- **PASS:** 30
- **FAIL:** 14
- **NOT TESTED:** 31
- **Total checks:** 75

### All 14 FAILs (Safety Problems First)

1. **SAFETY — Phase 13:** Saved motor speed limit (`POST /api/settings/motors` `maxSpeedLimitPct`) is **not enforced** by `server/src/index.js:1048` on `control.move` nor read by `RobotControlPage.jsx:351` (setting `40%` still allowed `60%` movement).
2. **SAFETY — Phase 3:** TopBar alert bell unread count (`web/src/App.jsx:109–110,141`) reads live WS `conn.activeAlertCount` instead of persisted `GET /api/alerts` `unreadCount`, so acknowledging/resolving or reloading desyncs the unread count.
3. **SECURITY / GIT — First Check:** No passwords/keys/secrets found in source (`server/data/users.json` uses `scrypt$`), **but** `.git` and `.gitignore` do not exist, so `server/data/` and future `.env` files are unprotected from accidental commits.
4. **DATA INTEGRITY — First Check:** Missing data uses `?? 0` on `OverviewPage.jsx:779` (`topConfidence ?? 0`) and `RobotControlPage.jsx:983` (`commanded_speed_pct ?? 0`), plus mixed `"Unknown"` (129) vs `"Unavailable"` (115) labels.
5. **DATA INTEGRITY — Phase 9:** `OverviewPage.jsx:779` falls back to `0%` when `lastAi.topConfidence` is missing instead of showing `Unavailable`.
6. **SIMULATION LABELING — First Check:** Simulated labeling is inconsistent across pages (`LogsHistoryPage.jsx` lacks `Simulated`; `SystemHealthPage.jsx:416` only badges the header).
7. **SIMULATION LABELING — Phase 14:** `SystemHealthPage.jsx:416` does not render `<SimBadge />` on individual simulated `PartHealthCard` cards.
8. **SIMULATION LABELING — Phase 16:** `LogsHistoryPage.jsx` has zero `Simulated` labels for simulated rover log rows.
9. **TESTING — First Check:** Zero `test` scripts exist in `web/package.json`, `server/package.json`, or `pretend-rover/package.json`.
10. **THEMING — Phase 1:** 77 lines across `.jsx` files contain hardcoded Tailwind palette classes or hex colours outside `web/src/index.css`.
11. **GIT — First Check:** No Git repository or per-phase commit history (`.git` missing; `git log --oneline` fails; cannot commit `"Verify phases 1 to 16"`).
12. **DOCS — Phase 1:** `README.md` is missing.
13. **DOCS — Phase 2:** `docs/PROTOCOL.md` is missing (project uses `docs/messages.md`).
14. **DOCS — Phase 2:** `docs/PARTS.md` is missing (project uses `docs/parts-list.md`).
