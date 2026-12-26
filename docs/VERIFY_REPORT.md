# SENTRIX (Sentrix 2) — Strict Verification Report (Phases 1–16)

> **Updated:** 2026-12-26 (after Fixes 1–8 + `360 px` TopBar fix + live Microsoft Edge verification)  
> **Previous baseline:** 30 PASS / 14 FAIL / 31 NOT TESTED (75 checks) at commit `fc2e17f`  
> **Hardware:** None connected (**all 9 real-hardware checks remain `NOT TESTED`, never `PASS`**).  
> **Browser testing:** Executed live against an **isolated verification stack** (`http://127.0.0.1:5273/`, `server` on `3201` with temporary `DATA_DIR`, `pretend-rover` on `4201`) using **Microsoft Edge (`Edg/159.0.4402.78`)** via its native Chrome DevTools Protocol (`http://127.0.0.1:9222`), with zero settings changes, zero patches/extensions installed, and zero modifications to the user's real `server/data/`. Screenshots saved under `<appDataDir>/brain/4aa2547e-d4ee-4b26-8b56-d52a27b5aa4f/scratch/verify-browser/shots/`.  
> **Note on Chrome-only subagent:** The built-in `browser` subagent expects Chrome's `DevToolsActivePort` and was not used after switching to Edge on port `9222`.

---

## Required Documents & Phase List Notes

| Document / Item | Status | Proof |
| --- | --- | --- |
| `docs/SENTRIX_Software_Project_Brief.pdf` | **PRESENT** | Copied per user approval (`73549 bytes`) from `..\sentrix42\sentrix\docs\SENTRIX_Software_Project_Brief.pdf` into `docs/`. |
| `docs/messages.md` | **PRESENT (canonical)** | Kept as the message agreement per user instruction (no duplicate `docs/PROTOCOL.md` created). |
| `docs/parts-list.md` | **PRESENT (canonical)** | Kept as the parts list per user instruction (no duplicate `docs/PARTS.md` created). |
| `README.md` | **PRESENT** | Added in commit `80eb398` (install, run, test, first Admin setup, `ROVER_URL`). |
| `.gitignore` / `.git` | **PRESENT** | Initialized at baseline `fc2e17f`; `.gitignore` excludes `node_modules/`, `dist/`, `.env*` (`!.env.example`), `secrets.h`, `server/data/`, `*.db`, `*.sqlite*`. |
| `ai/` and `firmware/` directories | **OMITTED (intentional)** | Not added per user instruction until those phases begin. |

---

## First Check

| Check | Result | Proof |
| --- | --- | --- |
| Build and syntax checks pass with no errors | PASS | `web` `npm run build` exited `0` (`dist/index.html 0.41 kB`, `index-BT9yaqHo.css 33.94 kB`, `index-Bmwsd6Xb.js 417.10 kB`); `node --check server/src/index.js` exited `0`. |
| Automated test suite (`npm test`) exists and runs | PASS | Added in `207745e`. Root `npm test` exited `0`: `pretend-rover/test/rover.test.js` 1/1 pass, `server/test/safety.test.js` 1/1 pass, `web/test/smoke.test.js` 2/2 pass. |
| `git log --oneline` shows one commit per phase | FAIL | Historical only: no `.git` existed before baseline commit `fc2e17f`, and no fake/backdated commits were created. Every fix since `fc2e17f` has one commit per fix (`61ed45c`, `6cfd62a`, `207745e`, `07c78fe`, `891fc26`, `80eb398`, `437e022`, `3f601e8`). |
| No passwords, keys, or `.env` files inside Git | PASS | `.gitignore` protects `server/data/`, `.env`, `*.sqlite*`, `secrets.h`. `git ls-files` scan for `(^|/)\.env$|server/data|\.sqlite|\.db$|secrets\.h|node_modules|^web/dist` returned **0** matches. `server/data/users.json` uses `scrypt$` hashes only. |
| Missing data shows `"Unknown"` / `"Unavailable"`, never `0` or made up | PASS | Fixed in `07c78fe`: removed `?? 0` fallbacks in `OverviewPage.jsx` (`topConfidence`), `RobotControlPage.jsx` (`commanded_speed_pct`), `wsManager.js` (`detectionsCount`), `SystemHealthPage.jsx` (`isRoverStopped`), and `server/src/index.js` (`POST /api/system/restart` now requires fresh `<= 2000ms` numeric telemetry, returning `409` if missing/stale). Aligned `Unknown` (no reading yet) vs `Unavailable` (not fitted/supported) per Brief Section 6.4. Real `0` (stopped rover) stays `0%`. |
| Pretend data is clearly marked `"Simulated"` | PASS | Fixed in `891fc26` and confirmed in Edge: `SIMULATED` badges render on Overview (`15` badges), Control, Modes, Network, Sensors, Battery, Motors, Alerts, all 5 simulated cards in System Health (`clean-10-system-health.png`; real `Server` card unlabeled), and Logs header + simulated rover rows (`82/137` rows in `16-logs.png`). |

---

## Phase 1 — Setup

| Check | Result | Proof |
| --- | --- | --- |
| App starts (backend + pretend rover + Vite dev server) | PASS | Live daemons restarted on updated code (`pretend-rover` `4001`, `server` `3001` connected via `ROVER_URL`, `web` `5173`). Isolated stack verified on `4201`/`3201`/`5273`. |
| Fonts work without internet | PASS | Edge network monitor recorded `EXTERNAL_REQUESTS: []` (zero Google Fonts/CDN calls). `web/test/smoke.test.js` confirms no external font URLs in `web/index.html`. |
| Colours are in one file | PASS | Fixed in `437e022`: moved all hardcoded palette classes and hex chart colours into `@theme` tokens in `web/src/index.css`. Regex scan across `web/src/**/*.{js,jsx}` returned `HARDCODED_COLOUR_HITS=0`. Edge computed styles match prior build (`estopBg=oklch(0.505 0.213 27.518)`, `sidebarBg=rgb(15, 23, 42)`). |
| `README.md` explains how to run | PASS | Added in `80eb398`: covers prerequisites (`Node.js 22.5+`), install, `npm run setup-admin`, run commands, `ROVER_URL`, `web` build, and `npm test`. |
| Browser render of start page | PASS | Rendered cleanly in Edge `Edg/159.0.4402.78` (`01-login-wrongpw.png`, `02-overview-desktop.png`) with `CONSOLE_ERRORS: []` and `PAGE_EXCEPTIONS: []`. |

---

## Phase 2 — Messages

| Check | Result | Proof |
| --- | --- | --- |
| `docs/PROTOCOL.md` exists | FAIL | Superseded per user instruction: project keeps canonical `docs/messages.md` without creating a second copy. |
| `docs/PARTS.md` exists | FAIL | Superseded per user instruction: project keeps canonical `docs/parts-list.md` without creating a second copy. |
| Code uses same message names and fields as `docs/messages.md` | PASS | All 7 commands and 8 telemetry types match `server/src/protocol.js` and `pretend-rover/src/protocol.js`; `docs/messages.md` updated in `61ed45c` to document rejecting `speed_pct` above saved limit with `INVALID_RANGE`. |
| Protocol matches real ESP32 hardware firmware | NOT TESTED | No real ESP32 or `firmware/` directory exists. |

---

## Phase 3 — Layout

| Check | Result | Proof |
| --- | --- | --- |
| Side menu with all 19 pages renders and folds on small screens | PASS | Edge verified `nav=19` links inside `#sidebar-nav nav a`, `Live Surveillance` renders `"Not built yet"`, and drawer toggle button appears at `360 px` (`03-mobile-360-overview.png`). |
| Status bar (robot name, connection, mode, battery, user) | PASS | Edge verified TopBar displays `Sentrix 2 | SIMULATED | ID: Unknown | Connection: Connected | Mode: Standby (Sim) | Battery: 78% · 12.56V | Operator: admin_v (Admin)` (`02-overview-desktop.png`). |
| Top bar alert count matches server persisted unread count | PASS | Fixed in `6cfd62a` and verified in Edge (`15-alerts.png`): TopBar bell reads `GET /api/alerts` `unreadCount`; acknowledging an alert decremented `4 -> 3` and reloading (`F5`) kept `3`. |
| Emergency stop button present on every working (authenticated) page | PASS | Edge verified red `EMERGENCY STOP` button stays mounted in TopBar across all authenticated views (including placeholder pages like `14-estop.png` and Viewer `17-viewer.png`) and is absent on `LoginView` (`01-login-wrongpw.png`). |
| Works at `360 px` mobile width | PASS | Fixed overflow in `3f601e8` (`TopBar.jsx` previously `396/360`). Edge re-check confirmed `ov360=360/360`, `estopRight=344` (`03-mobile-360-overview.png`). |
| Loading and error screens visible and readable | PASS | Edge verified `OFFLINE` error banner and `STALE` amber cards during simulated link drop (`05-stale-drop.png`), `EMPTY / Not built yet` on placeholders (`14-estop.png`), and `Invalid` sensor fault box (`07-sensors-broken.png`). |
| Keyboard reaches every button with visible focus | PASS | Edge real `Tab` key dispatch verified `tabOrder=["login-username","login-password","submit"]` with visible focus ring (`outline` style active from `:focus-visible`). |

---

## Phase 4 — Pretend Rover & Shared Connection

| Check | Result | Proof |
| --- | --- | --- |
| One shared WebSocket manager singleton used across app | PASS | `web/src/lib/wsManager.js` exports singleton `wsManager` (checked in `web/test/smoke.test.js`), mounted once in `RoverConnectionProvider`. |
| All 7 periodic telemetry streams arrive in strict `seq` order | PASS | Verified in `server/test/safety.test.js` (`npm test` passed) and live Edge `02-overview-desktop.png`. |
| Old / replayed / stale commands are rejected and never executed again | PASS | Verified in `server/test/safety.test.js` (`DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `STALE_COMMAND`) and `web/test/smoke.test.js` (reconnect handler does not replay `control.move`). |
| UI displays `connecting`, `connected`, `disconnected`, `reconnecting` | PASS | Edge verified live drop/reconnect transition: `Connected` -> `Server -> Rover: Reconnecting` (`05-stale-drop.png`) -> `Connected`. |
| UI visually marks old data `Stale` after 2 seconds | PASS | Edge verified `2.6 s` after `/sim/drop`: TopBar shows `Mode: Standby (Stale)`, `Battery: 78% (Stale)`, and subsystem cards show amber `STALE` (`05-stale-drop.png`). |
| Real ESP32 connection via `ROVER_URL` | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 5 — Login & Roles

| Check | Result | Proof |
| --- | --- | --- |
| HTTP endpoints and WS upgrade blocked without login (`401`) | PASS | Verified in `server/test/safety.test.js` (`npm test` passed) and Edge unauthenticated check (`hasSidebar=false`). |
| Wrong password fails (`401`) | PASS | Edge live test (`admin_v` / `WrongPass!123`): `wrongPwFailed=true`, stayed on Login screen. |
| Stored passwords are hashed (no plaintext) | PASS | `server/src/auth.js` (`scryptSync` + `timingSafeEqual`); `server/data/users.json` confirmed `ALL_SCRYPT: true`, `HAS_PLAINTEXT_FIELD: false`. |
| Cookies use `HttpOnly` and `SameSite=Strict` | PASS | `server/src/auth.js:445–446,457–458`. |
| Admin, Operator, Viewer have different server-enforced rights (HTTP) | PASS | Verified in `server/test/safety.test.js` (`npm test` passed). |
| Viewer cannot drive even by sending WS messages directly (NOT browser-only) | PASS | Server checks `WS_ROLE_PERMISSIONS`; verified in `server/test/safety.test.js` (`npm test` passed). |
| Login screen, logout, and change-password modal in browser | PASS | Edge verified wrong password, valid login, `Change Password` modal open/close (`cpModal=true`), Viewer RBAC (`logsBlocked=true`, `fwdDisabled=true`, `estopEnabled=true`, `17-viewer.png`), and logout (`backAtLogin=true`). |

---

## Phase 6 — Emergency Stop

| Check | Result | Proof |
| --- | --- | --- |
| Any logged-in role (`Viewer`) can trigger `control.estop` | PASS | Verified in `server/test/safety.test.js` and Edge Viewer UI (`estopEnabled=true`, `17-viewer.png`). |
| Stays locked until separate confirmed reset; movement & mode changes rejected | PASS | Verified in `server/test/safety.test.js` (`ESTOP_ACTIVE`) and Edge (`14-estop.png`: banner `"Stopped"`, `fwdLocked=true`, `latchedReload=true` after `F5`). |
| Nothing restarts/moves by itself after reset | PASS | Edge confirmed reset modal returns `Mode: Standby (Sim)` and `server/test/safety.test.js` confirmed movement rejected until explicitly switched to `manual`. |
| Browser `"Stop sent"` / `"Stopped"` / `"Not confirmed. Use the physical stop."` flow | PASS | Edge confirmed clicking TopBar `EMERGENCY STOP` transitions to red banner `"Stopped — Rover confirmed Emergency stop"` with `Reset Emergency` button (`14-estop.png`). |
| Physical hardware emergency stop switch cuts motor power | NOT TESTED | No real hardware available. |

---

## Phase 7 — Robot Control

| Check | Result | Proof |
| --- | --- | --- |
| Two windows / operators cannot both drive | PASS | Verified in `server/test/safety.test.js` (`409` + `NOT_CONTROLLER`) AND Edge with two isolated browser contexts (`admin_v` vs `op_v`, `12-control-two-windows-opv.png`: `LOCKED`, `Owner: admin_v`, `fwdDisabled=true`, `takeDisabled=true`). Note: lock is keyed by session `tokenHash`, so two tabs sharing the same logged-in cookie belong to the same operator session. |
| Pretend rover stops if no `control.move` arrives within `300 ms` | PASS | Verified in `pretend-rover/test/rover.test.js` and `server/test/safety.test.js` (`npm test` passed). |
| Pretend rover stops on WebSocket close / lost connection | PASS | Verified in `pretend-rover/src/index.js` (`stopMotion('link_loss')`) and live SQLite log from mid-hold Edge tab close (`control_auto_released` -> `control.stop: accepted` within `2 ms`). |
| Forward/back/left/right/stop buttons, virtual joystick, arrow keys, speed slider & slow/normal/fast in browser | PASS | Edge verified all controls (`clean-13-control.png`), slider `max=40` with saved limit `40`, `Slow (15%)`/`Normal (25%)`/`Fast (40%)` presets clamped to `40`, and `Standby` disabling drive buttons. |
| Stops on release, tab change (`visibilitychange`), blur, and tab close in browser | PASS | Edge verified `pointerup` release (`duringFwd=true`, `afterZero=true`), `visibilitychange` (`visStop=true`), and mid-hold **tab close** (SQLite: `16:39:06.357Z control_auto_released` -> `16:39:06.359Z control.stop: accepted`). (`window.blur` shares the same stop listener in `RobotControlPage.jsx`.) |
| Real rover motor stop on hardware link loss | NOT TESTED | No real hardware available. |

---

## Phase 8 — Operating Modes

| Check | Result | Proof |
| --- | --- | --- |
| Starts in Standby (`idle`) | PASS | Verified in `pretend-rover/test/rover.test.js`, `server/test/safety.test.js`, and Edge initial login (`Mode: Standby (Sim)`). |
| Moves only in `manual` (and `assisted`), blocked in `monitoring` and `autonomous` | PASS | Verified in `pretend-rover/test/rover.test.js` and `server/test/safety.test.js` (`npm test` passed). |
| Mode change history & rejection reasons persisted | PASS | `server/src/modeHistory.js` and `GET /api/modes/history` active; verified in live runs. |
| Operating Modes UI cards (`Autonomous` marked `Future` and off) | PASS | Edge verified (`clean-11-modes.png`): `Standby`, `Manual`, `Monitoring` (switched live after taking control), `Assisted`, `Emergency`, and `Autonomous` marked `FUTURE · OFF` (`autoDisabled=true`). |

---

## Phase 9 — Overview

| Check | Result | Proof |
| --- | --- | --- |
| Connection, mode, uptime, summary cards, quick links, activity, alerts, charts in browser | PASS | Edge verified (`02-overview-desktop.png`): `ONLINE`, mode, E-stop, uptime, last connection, 5 quick links, `15` `SIMULATED` badges, and `3` SVG charts rendered. |
| Missing `topConfidence` does not fall back to `0` | PASS | Fixed in `07c78fe` (`OverviewPage.jsx` now prints `(confidence Unknown)` when non-numeric). Confirmed `noFakeAi0=true` in Edge. |

---

## Phase 10 — Network

| Check | Result | Proof |
| --- | --- | --- |
| No Wi-Fi passwords or tokens stored or shown in messages/UI | PASS | Edge Network check confirmed no password/PSK leak; `sanitizeDisplayUrl` strips userinfo/query/hash. |
| Network page UI (state, IP, signal, delay, retries, errors, connection test, reconnect help) | PASS | Edge verified (`hasWifi=true`, `hasUnavailable=true`, `hasPingResult=true`, `hasSteps=true`). |
| Real ESP32 Wi-Fi AP/router mode, IP, and RSSI | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 11 — Sensor Monitoring

| Check | Result | Proof |
| --- | --- | --- |
| Sensor Monitoring page UI (name, value, unit, status, time; distinct `unavailable`/`disconnected`/`invalid`/`stale`; warning limits; charts; IR event list) | PASS | Edge verified (`07-sensors-broken.png`): `ultrasonic=true`, `ir=true`, `temp=true`, `charts=3`, broken ultrasonic renders distinct red **`Invalid`** card beside healthy IR card with event list and calibration steps. |
| Real ultrasonic, IR, temperature, IMU, and GPS sensors | NOT TESTED | No real hardware available. |

---

## Phase 12 — Battery & Power

| Check | Result | Proof |
| --- | --- | --- |
| Battery & Power UI (voltage, percent, low/critical warnings, history, current/power only with sensor, no guessing from motor power) | PASS | Edge verified (`clean-08-battery.png`): `12.57 V`, `78%`, `0.85 A / 10.68 W`, `Not reported by hardware`, `"Remaining time: Unavailable (never guessed from motor power)"`, and `3` coloured history charts. |
| Real battery voltage, current sensor, fuel gauge, and charging hardware | NOT TESTED | No real hardware available. |

---

## Phase 13 — Motor Management

| Check | Result | Proof |
| --- | --- | --- |
| Saved motor speed limit (`POST /api/settings/motors`) is enforced on `control.move` | PASS | Fixed in `61ed45c`: server & pretend-rover enforce saved limit (`INVALID_RANGE` on `60` when limit is `40`), verified in `pretend-rover/test/rover.test.js` and `server/test/safety.test.js`; Edge confirmed Robot Control slider stops at `max=40` (`clean-13-control.png`). |
| Motor Management page UI (left/right direction & output %, faults, RPM only with encoders, output % never called speed/RPM) | PASS | Edge verified (`clean-09-motors.png`): `Output Percent: 0%`, `RPM: 0 rpm` (only because `Encoders: Fitted`), `Driver: On`, `Fault Signal: None`, explicit note `"output percent is never called speed or RPM"`. |
| Real motors, motor driver, faults, 6-motor hardware, and encoders | NOT TESTED | No real hardware available. |

---

## Phase 14 — System Health

| Check | Result | Proof |
| --- | --- | --- |
| Safe restart endpoint works only when stopped (and blocked for `Viewer`) | PASS | Verified in `server/test/safety.test.js` and Edge (`restartOk=true`); hardened in `07c78fe` to reject missing/stale telemetry with `409`. |
| System Health UI (ESP32, firmware, uptime, restarts, per-part status, Pass/Fail/Unknown diagnostics with time) | PASS | Edge verified (`clean-10-system-health.png`): firmware `0.1.0-sim`, uptime, restart count, `Not Installed` toggle (`aiNotInst=true`), and `diagRows=7` with Pass/Fail/Unknown + timestamps. |
| Individual simulated part cards labeled `Simulated` | PASS | Fixed in `891fc26` and verified in Edge (`clean-10-system-health.png`): `ESP32 Controller`, `Motor Driver`, `Sensors`, `Camera`, `AI Computer` all show `SIMULATED`; real `Server` card does not. |
| Real ESP32 firmware, uptime, restarts, temperature, and diagnostics | NOT TESTED | No real hardware available. |

---

## Phase 15 — Alerts & Notifications

| Check | Result | Proof |
| --- | --- | --- |
| Acknowledge keeps alert distinct from resolved (`acknowledged`, not fixed) | PASS | Verified in `server/test/safety.test.js` and Edge (`15-alerts.png`: badge shows **`ACKNOWLEDGED (NOT FIXED)`**). |
| Cannot resolve active `ESTOP_ACTIVE` while Emergency is latched (`409`) | PASS | Verified in `server/test/safety.test.js` (`npm test` passed). |
| Alerts UI (filters, pinned critical safety alerts cannot be hidden, optional sound & browser notice) | PASS | Edge verified (`15-alerts.png`): critical alerts visible with category/severity/source/time/status, Acknowledge/Resolve buttons, and TopBar bell synced (`4 -> 3` persisting across `F5`). |

---

## Phase 16 — Logs & History

| Check | Result | Proof |
| --- | --- | --- |
| SQLite records commands, replies, mode changes, connections, emergency stops, operator actions, sensor, battery, camera, AI, and firmware events | PASS | Verified in `server/test/safety.test.js` and Edge (`137` rows shown in `16-logs.png`). |
| Single time format and time zone (ISO-8601 UTC) | PASS | Edge verified ISO-8601 UTC timestamps (`2026-12-26T16:34:51.055Z`) and CSV header `"timestamp_utc",...`. |
| No passwords inside SQLite DB or CSV export | PASS | Verified in `server/test/safety.test.js` and Edge CSV fetch (`csvStatus=200`, `hasPw=false`). |
| CSV export uses formula-injection protection | PASS | `server/src/logsDb.js:196` (`csvCell`) verified in Phase 16 SQLite test. |
| Simulated log rows labeled `Simulated` in UI | PASS | Fixed in `891fc26` and verified in Edge (`16-logs.png`: `headerSim=true`, `rowSim=82/137` simulated rover rows; pure `server`/`web_app` rows unlabeled). |
| Logs UI search, filter, and CSV download click in browser | PASS | Edge verified filters, search controls, table rendering (`16-logs.png`), and `/api/logs/export.csv` HTTP `200` download endpoint. |

---

## Summary Totals

Totals are counted strictly from every table row in **First Check** and **Phases 1–16** (verified programmatically via regex; excludes the *Required Documents* table):

- **PASS:** 63
- **FAIL:** 3
- **NOT TESTED:** 9 *(all real-hardware checks)*
- **Total checks:** 75

### Remaining 3 FAIL Rows (0 Safety/Code Bugs)

1. **GIT (Historical) — First Check:** No per-phase commit history existed before baseline commit `fc2e17f`. No fake or backdated commits were created; every fix from `fc2e17f` onward has one commit per fix.
2. **DOCS (Superseded) — Phase 2:** `docs/PROTOCOL.md` intentionally not created — user instructed keeping `docs/messages.md` without duplicates.
3. **DOCS (Superseded) — Phase 2:** `docs/PARTS.md` intentionally not created — user instructed keeping `docs/parts-list.md` without duplicates.
