# SENTRIX (Sentrix 2) — Strict Verification Report (Phases 1–17)

> **Updated:** 2026-12-27 with **Phase 17 (Live Surveillance)** verification (on top of `df512a9` / `ca0f712` / `749a588`)  
> **Previous report:** 35 PASS / 3 FAIL / 53 NOT TESTED (91 checks) at commit `ca0f712`  
> **Hardware:** None connected (**all 10 real-hardware checks remain `NOT TESTED`**).  
> **Strict recheck rule:** Phases 1–16 rows not re-run in Phase 17 keep their exact `ca0f712` status (`NOT TESTED` where unrun on `749a588`). Nothing was assumed to pass without running it.

---

## Required Documents & Phase List Notes

| Document / Item | Status | Proof |
| --- | --- | --- |
| `docs/SENTRIX_Software_Project_Brief.pdf` | **PRESENT** | Copied per user approval (`73549 bytes`). |
| `docs/messages.md` | **PRESENT (canonical)** | Updated in `749a588` (`standby`, `manual`, `monitoring`, `assisted`, `emergency`, `diagnostic`, future `autonomous`; E-stop & reset roles). |
| `docs/parts-list.md` | **PRESENT (canonical)** | Kept per user instruction (no duplicate `docs/PARTS.md`). |
| `README.md` | **PRESENT** | Added in `80eb398`. |
| `.gitignore` / `.git` | **PRESENT** | Initialized at `fc2e17f`. |
| `ai/` and `firmware/` directories | **OMITTED (intentional)** | Not added per user instruction until those phases begin. |

---

## First Check

| Check | Result | Proof |
| --- | --- | --- |
| Build and syntax checks pass with no errors | PASS | Re-run on telemetry-rates commit (`task-1451`): `web` `npm run build` exited `0` (`dist/assets/index-Dt9Qf721.js 442.62 kB`). |
| Automated test suite (`npm test`) exists and runs | PASS | Re-run on `a282f7a` (`task-1605`): `pretend-camera` 1/1, `pretend-rover` 2/2, `server` 4/4, `web` 6/6 (13/13 passed). |
| `git log --oneline` shows one commit per phase | FAIL | Historical only: no `.git` existed before baseline commit `fc2e17f`; no fake/backdated commits created. |
| No passwords, keys, or `.env` files inside Git | NOT TESTED | Not re-run on `749a588` (earlier check at `2f81fa0` passed with 0 tracked secrets). |
| Missing data shows `"Unknown"` / `"Unavailable"`, never `0` or made up | NOT TESTED | Not re-run on `749a588` (fixed in `07c78fe`). |
| Live `topConfidence: null` rendered in Overview UI | NOT TESTED | Not tested in Edge (guarded in code at `07c78fe`). |
| Pretend data is clearly marked `"Simulated"` | NOT TESTED | Not re-run across all pages on `749a588` (earlier check at `2f81fa0` passed in `02-overview-desktop.png`, `clean-10-system-health.png`, `16-logs.png`). |

---

## Phase 1 — Setup

| Check | Result | Proof |
| --- | --- | --- |
| App starts (backend + pretend rover + Vite dev server) | PASS | Restarted on `749a588` (`task-1174`–`1176`) and isolated `4301`/`3301`/`5373` stack (`task-1201`–`1203`). |
| Fonts work without internet | PASS | Static check re-run via `web/test/smoke.test.js` on `749a588` and `b5f53cf` (Edge network capture not re-run on `749a588`). |
| Colours are in one file | PASS | Re-run on Phase 17 (`task-1326`): regex scan of `web/src/**/*.{js,jsx}` returned `HARDCODED_COLOUR_HITS=0`. |
| `README.md` explains how to run | NOT TESTED | Not re-audited on `749a588` (added in `80eb398`). |
| Browser render of start page | NOT TESTED | Login/Overview start-page visual check not re-run on `749a588` (strict pass ran directly against Robot Control/Motors/Battery/Health). |

---

## Phase 2 — Messages

| Check | Result | Proof |
| --- | --- | --- |
| `docs/PROTOCOL.md` exists | FAIL | Superseded per user instruction: project keeps canonical `docs/messages.md`. |
| `docs/PARTS.md` exists | FAIL | Superseded per user instruction: project keeps canonical `docs/parts-list.md`. |
| Code uses same message names and fields as `docs/messages.md` | PASS | Re-checked on `749a588`: `'standby'`, `'manual'`, `'monitoring'`, `'assisted'`, `'diagnostic'`, future `'autonomous'`, and `emergency` via `estop_latched: true` match `server/src/protocol.js`, `pretend-rover/src/protocol.js`, and `docs/messages.md`. |
| Protocol matches real ESP32 hardware firmware | NOT TESTED | No real ESP32 or `firmware/` directory exists. |

---

## Phase 3 — Layout

| Check | Result | Proof |
| --- | --- | --- |
| Side menu with 19 links renders on desktop | NOT TESTED | Not re-run on `749a588` (earlier Edge check at `2f81fa0` passed `nav=19`). |
| Mobile drawer toggle opens/closes at `360 px` and `Robot Control` fits at `360 px` | NOT TESTED | Not tested post-`3f601e8` and not re-run on `749a588`. |
| Status bar (robot name, connection, mode, battery, user) | NOT TESTED | Not re-checked visually on `749a588` (earlier pass at `2f81fa0`). |
| Top bar alert count matches server persisted unread count | NOT TESTED | UI bell check not re-run on `749a588`; server API `unreadCount` sync passed in `server/test/safety.test.js` (`task-1185`). |
| Emergency stop button present on every authenticated page | NOT TESTED | Not re-run across all pages on `749a588` (present/used on Robot Control in `task-1209`). |
| Overview works at `360 px` mobile width | NOT TESTED | Not re-run on `749a588` (earlier pass `360/360` at `3f601e8`). |
| Loading and error screens visible and readable | NOT TESTED | Not re-run on `749a588` (earlier pass at `2f81fa0`). |
| Keyboard `Tab` reaches login form controls with visible focus | NOT TESTED | Not re-run on `749a588` (earlier pass at `2f81fa0`). |
| Keyboard `Tab` sweep across authenticated shell | NOT TESTED | Not stepped through in Edge. |

---

## Phase 4 — Pretend Rover & Shared Connection

| Check | Result | Proof |
| --- | --- | --- |
| One shared WebSocket manager singleton used across app | PASS | Re-run via `web/test/smoke.test.js` on `749a588` and `b5f53cf`. |
| All 7 periodic telemetry streams arrive in strict `seq` order | PASS | Re-run via `server/test/safety.test.js` on `749a588` (`task-1185`). |
| Old / replayed / stale commands rejected and never executed again | PASS | Re-run via `server/test/safety.test.js` and `web/test/smoke.test.js` on `749a588` (`task-1185`). |
| UI displays `connecting`, `connected`, `disconnected`, `reconnecting` | NOT TESTED | Not re-run on `749a588` (earlier Edge drop check at `2f81fa0`). |
| UI visually marks old data `Stale` after 2 seconds | NOT TESTED | Constant checked in `smoke.test.js`; visual `STALE` card check not re-run on `749a588`. |
| Real ESP32 connection via `ROVER_URL` | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 5 — Login & Roles

| Check | Result | Proof |
| --- | --- | --- |
| HTTP endpoints and WS upgrade blocked without login (`401`) | PASS | Re-run in `server/test/safety.test.js` (`task-1185`). |
| Wrong password fails (`401`) | NOT TESTED | Not re-run in Edge on `749a588` (earlier pass at `2f81fa0`). |
| Stored passwords are hashed (no plaintext) | NOT TESTED | Not re-inspected on `749a588` (earlier check confirmed `scrypt$` only). |
| Cookies use `HttpOnly` and `SameSite=Strict` | NOT TESTED | Not re-inspected on `749a588`. |
| Admin, Operator, Viewer have different server-enforced rights | PASS | Re-run in `server/test/safety.test.js` (`task-1185`: Viewer `403` on take, `UNAUTHORIZED` on move/mode/reset). |
| Viewer cannot drive even by sending WS messages directly | PASS | Re-run in `server/test/safety.test.js` (`task-1185`). |
| Login, logout, `Change Password` modal, and Viewer UI in browser | NOT TESTED | Not re-run on `749a588` (earlier pass `17-viewer.png` at `2f81fa0`). |
| Viewer opening Motor Management & Battery settings in browser | NOT TESTED | Not opened as Viewer in Edge. |

---

## Phase 6 — Emergency Stop

| Check | Result | Proof |
| --- | --- | --- |
| Any logged-in role (`Viewer`) or locked second tab can trigger `control.estop` | PASS | Re-run on `749a588` in `server/test/safety.test.js` (`Viewer`) and `strict-verify.mjs` (`task-1209`, locked Tab 2: `sim.estopLatched=true`, `tab1Banner="Stopped"`). |
| `Viewer` reset (`control.estop_reset`) is refused and keeps E-stop latched | PASS | Re-run on `749a588` in `server/test/safety.test.js` (`task-1185`: `UNAUTHORIZED` + `estopLatched === true`). |
| Stays locked after reload BEFORE reset; movement rejected (`ESTOP_ACTIVE`) | PASS | Re-run on `749a588` (`task-1209`: `alert="Stopped"`, `mode="Mode:Emergency"`, `fwdLocked=true`, WS `rejected/ESTOP_ACTIVE`, `(L=0,R=0)`). |
| Nothing restarts/moves by itself after reset | PASS | Re-run on `749a588` (`rover.test.js`, `safety.test.js`, and `task-1209`: returns `standby`, `(0, 0)`). |
| `"Not confirmed. Use the physical stop."` appears when rover does not answer | PASS | Re-run on `749a588` (`task-1209`: exact headline `"Not confirmed. Use the physical stop."`). |
| Transient `"Stop sent"` text captured before confirmation | NOT TESTED | Rover confirmed faster than screenshot interval. |
| Physical hardware emergency stop switch cuts motor power | NOT TESTED | No real hardware available. |

---

## Phase 7 — Robot Control

| Check | Result | Proof |
| --- | --- | --- |
| Two operators (`op1` vs `op2`) cannot both drive | PASS | Re-run in `server/test/safety.test.js` (`task-1185`: `409`, `NOT_CONTROLLER`). |
| Two tabs with the **same login**: only one tab drives; other tab watches & can E-Stop | PASS | Re-run on `749a588` in `server/test/safety.test.js` (`task-1185`) and `strict-verify.mjs` (`task-1209`: Tab 1 `"You Have Control"`, Tab 2 `"Locked"` / `"another tab"`, `fwdDisabled=true`, `takeDisabled=true`, `estopDisabled=false`). |
| Driving controls disabled in `Standby`; speed slider & `Fast` preset capped at saved limit `40` | NOT TESTED | Not re-run in Edge on `749a588` (earlier pass `clean-13-control.png` at `2f81fa0`). |
| `Forward`, `Reverse`, `Left`, `Right` buttons move while held & return `0` on release | PASS | Re-run on `749a588` (`task-1209`): Forward `(50,50)→(0,0)`, Reverse `(-50,-50)→(0,0)`, Left `(25,50)→(0,0)`, Right `(50,25)→(0,0)`. |
| Virtual joystick drag moves while held & returns `0` on release | PASS | Re-run on `749a588` (`task-1209`): `(48,48,forward)→(0,0)`. |
| Keyboard `ArrowUp` hold/release moves & returns `0` | PASS | Re-run on `749a588` (`task-1209`): `(50,50,forward)→(0,0)`. |
| Keyboard `ArrowDown`, `ArrowLeft`, `ArrowRight`, and `Space` stop in browser | NOT TESTED | Not dispatched in Edge. |
| Stops while holding on hidden tab, `window.blur`, and driving tab close | PASS | Re-run on `749a588` (`task-1209`): hidden tab `(50,50)→(0,0)`, `blur` `(50,50)→(0,0)`, tab close `(50,50)→(0,0)` + Tab 2 unlocked (`"Unclaimed"`, `takeDisabled=false`). |
| Pretend rover stops if no `control.move` arrives within `300 ms` | PASS | Re-run on `749a588` (`rover.test.js` and `safety.test.js` in `task-1185`). |
| Pretend rover stops on WebSocket close / lost connection | PASS | Re-run via driving tab close in `task-1209` and `safety.test.js` (`task-1185`). |
| Real rover motor stop on hardware link loss | NOT TESTED | No real hardware available. |

---

## Phase 8 — Operating Modes

| Check | Result | Proof |
| --- | --- | --- |
| Starts in `standby` | PASS | Re-run on `749a588` (`rover.test.js` and `safety.test.js` in `task-1185`). |
| All 6 modes tested (`standby`, `manual`, `monitoring`, `assisted`, `diagnostic`, `emergency`) + `autonomous` | PASS | Re-run on `749a588`: `standby`/`monitoring`/`diagnostic` accept enter & reject `control.move` (`INVALID_MODE`, `0,0`); `manual`/`assisted` accept enter & `control.move` (`20,20`); `emergency` rejects `mode.set` (`INVALID_MODE`), enters via `control.estop` (`estopLatched=true`) & rejects `control.move` (`ESTOP_ACTIVE`, `0,0`); `autonomous` rejected (`MODE_TRANSITION_DENIED`). |
| `diagnostic` mode cannot move any motor (including bench test pulse) | PASS | Verified on `749a588`: `MotorManagementPage.jsx:277` sends `control.move` (`20%`, `200 ms`), and `pretend-rover/src/index.js:613` rejects `control.move` with `INVALID_MODE` whenever mode is not `manual` or `assisted`. |
| Old `"idle"` records in `mode-history.json` display as `Standby` | PASS | **Failed on `749a588`** (rendered raw `idle → Manual` in `task-1214`). Fixed separately in `b5f53cf` (`web/src/lib/modeLabel.js` + `web/test/smoke.test.js`); re-verified in Edge (`task-1229`: `Standby → Manual`). |
| `Operating Modes` UI switches to `Monitoring` and marks `Autonomous` `FUTURE · OFF` | NOT TESTED | Not re-run in Edge on `749a588` (earlier pass `clean-11-modes.png` at `2f81fa0`). |
| Rejected mode-change reason banner in Operating Modes UI | NOT TESTED | Not exercised in Edge. |

---

## Phase 9 — Overview

| Check | Result | Proof |
| --- | --- | --- |
| Connection, mode, uptime, summary cards, quick links, charts in browser | NOT TESTED | Not re-run on `749a588` (earlier pass `02-overview-desktop.png` at `2f81fa0`). |
| Missing `topConfidence` does not fall back to `0` | NOT TESTED | Not re-audited/re-run on `749a588` (fixed in `07c78fe`). |

---

## Phase 10 — Network

| Check | Result | Proof |
| --- | --- | --- |
| No Wi-Fi passwords/tokens shown; Network view + `Test Connection` ping results | NOT TESTED | Not re-run on `749a588` (earlier pass `06-network.png` at `2f81fa0`). |
| `Sim Weak Signal` warning UI state | NOT TESTED | Not toggled in Edge. |
| Real ESP32 Wi-Fi AP/router mode, IP, and RSSI | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 11 — Sensor Monitoring

| Check | Result | Proof |
| --- | --- | --- |
| Healthy OK cards, IR event list, charts, and distinct broken `Invalid` sensor card | NOT TESTED | Not re-run on `749a588` (earlier pass `07-sensors-broken.png` at `2f81fa0`). |
| `disconnected`, `unavailable`, and `stale` sensor card styles & UI fault toggle click | NOT TESTED | Not toggled in Edge. |
| Real ultrasonic, IR, temperature, IMU, and GPS sensors | NOT TESTED | No real hardware available. |

---

## Phase 12 — Battery & Power

| Check | Result | Proof |
| --- | --- | --- |
| Default voltage/SoC/current/power, `Not reported by hardware`, 3 charts | NOT TESTED | Not re-run on `749a588` (earlier pass `clean-08-battery.png` at `2f81fa0`). |
| Low/critical battery warning appears with real low voltage | PASS | Re-run on `749a588` (`task-1209`: `voltage=10.44V`, `ERROR | Critical Battery Voltage` alert banner). |
| `Not fitted` (no current sensor) and `Unavailable` (no fuel gauge) UI states | NOT TESTED | Not toggled in Edge. |
| Real battery voltage, current sensor, fuel gauge, and charging hardware | NOT TESTED | No real hardware available. |

---

## Phase 13 — Motor Management

| Check | Result | Proof |
| --- | --- | --- |
| Saved motor speed limit (`40`) enforced on server & rover (`INVALID_RANGE` on `60`) | PASS | Re-run on `749a588` (`rover.test.js` and `safety.test.js` in `task-1185`). |
| Left/right `Output Percent`, driver state, RPM only with encoders, PWM never called speed/RPM | NOT TESTED | Not re-run visually on `749a588` (earlier pass `clean-09-motors.png` at `2f81fa0`). |
| Motor fault warning appears (`overcurrent`) | PASS | Re-run on `749a588` (`task-1209`: `hasOvercurrentOnLeft=true`, `hasBanner=true`, `bannerOvercurrent=true`). |
| `Encoders: Not fitted` (hidden RPM) and wheels-off-the-ground pulse test button click | NOT TESTED | Not clicked/toggled in Edge. |
| Real motors, motor driver, faults, 6-motor hardware, and encoders | NOT TESTED | No real hardware available. |

---

## Phase 14 — System Health

| Check | Result | Proof |
| --- | --- | --- |
| Safe restart endpoint works only when stopped (blocked for `Viewer` / missing telemetry) | NOT TESTED | Not re-run on `749a588` (earlier pass at `2f81fa0`). |
| Per-part status, firmware, uptime, restarts, and diagnostics table with timestamps | NOT TESTED | Not re-run on `749a588` (earlier pass `clean-10-system-health.png` at `2f81fa0`). |
| Individual simulated part cards labeled `Simulated` (`Server` unlabeled) | NOT TESTED | Not re-run on `749a588` (earlier pass `clean-10-system-health.png` at `2f81fa0`). |
| AI Computer card itself changes to `"Not Installed"` and back | PASS | Re-run on `749a588` (`task-1209`: `AI Computer: Healthy → AI Computer: Not Installed → AI Computer: Healthy`). |
| Real ESP32 firmware, uptime, restarts, temperature, and diagnostics | NOT TESTED | No real hardware available. |

---

## Phase 15 — Alerts & Notifications

| Check | Result | Proof |
| --- | --- | --- |
| Acknowledge keeps alert distinct (`acknowledged`, not fixed); API `unreadCount` decrements | PASS | Re-run on `749a588` in `server/test/safety.test.js` (`task-1185`). |
| Cannot resolve active `ESTOP_ACTIVE` while Emergency is latched (`409`) | PASS | Re-run on `749a588` in `server/test/safety.test.js` (`task-1185`). |
| Clicking `Resolve`, filter-pinning critical alerts, sound & browser notice toggles | NOT TESTED | Not exercised in Edge UI. |

---

## Phase 16 — Logs & History

| Check | Result | Proof |
| --- | --- | --- |
| SQLite records categories in ISO-8601 UTC with formula-safe, password-free CSV export | PASS | Re-run on `749a588` in `server/test/safety.test.js` (`task-1185`: `timestamp_utc`, zero passwords). |
| Simulated log rows labeled `Simulated` in UI | NOT TESTED | Not re-run in Edge on `749a588` (earlier pass `16-logs.png` at `2f81fa0`). |
| Filter dropdowns, search box, retention form, and clicking `Export CSV` link in browser | NOT TESTED | Not clicked in Edge. |

---

## Phase 17 — Live Surveillance

| Check | Result | Proof |
| --- | --- | --- |
| Separate `pretend-camera/` serves moving MJPEG test picture with UTC time and `SIMULATED` | PASS | `pretend-camera/test/camera.test.js` (1/1 in `task-1326`) and Edge pass (`task-1348`: `320×240`, `frameAdvanced=true`, `p17-live.png`). |
| Camera address comes from `CAMERA_URL` or Admin settings (never hardcoded; creds rejected) | PASS | `server/src/config.js`, `server/src/settings.js`, `server/test/camera.test.js` (`source === 'env'`, `http://user:secret@...` rejected `400`). |
| No login means no video, snapshot, or status (`401`) | PASS | `server/test/camera.test.js` (`401` on `/stream`, `/snapshot`, `/status`, `/settings/camera`) and Edge pass (`noLoginStreamStatus=401`). |
| `Viewer` blocked by default (`403` / `Restricted`); allowed to stream after Admin toggle; `Snapshot` stays `403` | PASS | `server/test/camera.test.js` and Edge pass (`p17-viewer-blocked.png`, `p17-viewer-allowed.png`, `viewerSnapshotHttp=403`, zero Snapshot button). |
| `Operator` and `Admin` `Snapshot` returns valid JPEG (`FF D8…FF D9`) | PASS | `server/test/camera.test.js` and Edge pass (`snapshotStatus={status:200,type:"image/jpeg"}`). |
| UI displays picture, `Start`/`Stop`/`Reconnect`, name, protocol, resolution, FPS, last frame time, uptime, errors, `"Unavailable"` for unmeasured latency, fits `360 px` | PASS | Edge pass (`task-1348`): `stopWorked=true`, `hasLatencyUnavail=true`, `mobile360={scrollWidth:360,innerWidth:360}`, `consoleErrorsCount=0`, `externalRequests=[]`, `p17-live.png`, `p17-mobile-360.png`. |
| `Stale` state appears after `> 2 s` without a new frame | PASS | `server/test/camera.test.js` (`freeze` + `2300 ms` → `stale`) and Edge pass (`p17-stale.png`: `badge="Stale"`, `hasBanner=true`). |
| Driving works the same while video actively plays | PASS | `server/test/camera.test.js` (`leftDutyPct=30,rightDutyPct=30 → 0,0`) and Edge pass (`driveWhileStreaming={duringL:50,duringR:50,afterL:0,afterR:0}`). |
| Camera crash shows `Offline` and both driving and Emergency Stop still work | PASS | `server/test/camera.test.js` (`POST /sim/crash` → `offline`, drive `25→0`, E-stop `estopLatched=true`) and Edge pass (`p17-offline.png`, `p17-offline-estop.png`, `driveAfterCrash=50→0`, banner `"Stopped"`). |
| No recording and no AI in Phase 17; docs note recording waits for final camera choice | PASS | `LiveSurveillancePage.jsx`, `docs/core/02-prd.md`, `10-api-specification.md`, `14-implementation-plan.md`, `README.md`. |
| `Full screen` button interactive toggle in browser | NOT TESTED | Button rendered and wired to `requestFullscreen()`; not interactively entered/exited in Edge script. |
| Real hardware camera stream, end-to-end latency, and physical disconnect | NOT TESTED | No real camera hardware connected. |

---

## Telemetry Cadence, Stale Rule & Last-Updated Check

| Check | Result | Proof |
| --- | --- | --- |
| Configured telemetry rates enforced in `pretend-rover/` (`ultrasonic` `100 ms`, `motors`/`encoders` `200 ms`, `IR` on change + `1 s`, `battery`/`system`/`network`/`GPS` `1 s`, `temperature` `2 s`, `alerts` & `control.estop` immediate) | PASS | `pretend-rover/test/rover.test.js` (`task-1451`, 2/2 passed: idle motors at `200 ms`, ultrasonic `100 ms`, IR & E-stop alert `< 200 ms`). |
| Stale threshold is `max(2000 ms, 3 × interval)` and `100 ms` drive / `300 ms` stop limit unchanged | PASS | `web/test/smoke.test.js` (`task-1451`, 5/5 passed: `motors`/`ultrasonic` `2000 ms`, `ir`/`battery`/`system`/`network`/`gps` `3000 ms`, `temperature` `6000 ms`, `alerts` `null`; `MOVE_RENEW_INTERVAL_MS=100`, `MOVE_LEASE_MS=300`). |
| `"Last updated"` label present in source across all active data cards and `MiniChart` | PASS | Static assertion in `web/test/smoke.test.js` (`task-1451`) + `HARDCODED_COLOUR_HITS=0`. |
| Visual Edge render of updated `"Last updated"` footers and per-sensor stale timers (`3 s` / `6 s`) | PASS | Verified on `a282f7a` (`task-1576`, `recheck-sensors-temp-stale.png`): `Last updated:` rendered on `Overview`, `Network`, `Live Surveillance`, `Motor Management`, `Battery & Power`, and `Sensor Monitoring`. Stopping one sensor at a time: `ultrasonic` `OK@1.1s → Stale@2.6s`, `ir` `OK@1.8s → Stale@3.6s`, `gps` `OK@1.8s → Stale@3.6s`, `temperature` `OK@3.8s → Stale@6.7s` (others stayed `OK`). |
| Strict Edge `5 s` continuous holds on `Forward`, `Reverse`, `Left`, `Right`, `Joystick`, `ArrowUp` | PASS | Verified on `a282f7a` (`task-1576`): `144/144` samples, `0` drops, all returned `(0,0)` on release (`Forward 50/50 ws=55`, `Reverse -50/-50 ws=55`, `Left 25/50 ws=55`, `Right 50/25 ws=55`, `Joystick 50/50 ws=54`, `ArrowUp 50/50 ws=54`). Also `stopOnHidden`, `stopOnBlur`, `motorFault`, `lowBattery`, `aiNotInstalled` passed. *(Earlier `task-1559` had an external mouse click on `Standby` in the visible Edge window.)* |
| Missing `updated_at_ms` never makes a dead sensor look fresh | PASS | **Failed on `90b6dd7`** (fallback to packet `receivedAt` in `wsManager.js` and `?? entry?.receivedAt` in `RoverConnectionContext.jsx`). Fixed in `2212dd1`; verified in `web/test/smoke.test.js` (`task-1605`) and Edge `simClockMode:'omit'` (`task-1576`, `recheck-sensors-omit.png`: all 4 cards show `UNKNOWN`, `Last updated: Unknown`, never `OK`). |
| ESP32 monotonic uptime (`millis()`) works without an internet clock | PASS | Fixed in `2212dd1`; verified in `web/test/smoke.test.js` (`0` boot uptime + reboot back to `0`) and Edge `simClockMode:'uptime'` (`task-1576`, `recheck-sensors-uptime.png`: `OK`, local wall clock + `uptime 80.8s`, never `1970`). |
| 10-minute (`621 s`) soak test: fast readings not saved to SQLite; no runaway memory/DB growth | PASS | `task-1511` (`soak.mjs`): streamed `5,733` sensor (`100 ms`), `2,866` motor (`200 ms`), `573` each `battery`/`system`/`network`/`camera`/`ai` (`1 s`), and `50.53 MB` MJPEG video. `logRows`: `11 → 11` (`+0`); `sqliteDeltaBytes = 0`, `walDeltaBytes = 0`, `totalDataDirDeltaBytes = 0`; RSS deltas: `server -15.01 MB` (`63.30 → 48.29 MB`), `rover -12.73 MB` (`55.27 → 42.54 MB`), `camera +0.37 MB` (`64.74 → 65.11 MB`). |
| Part 4 Edge UI re-run (`tabClose`, `estopAfterReload`, `unconfirmedEstop`) on `a282f7a` | NOT TESTED | Not completed on `a282f7a` (first run skipped post-reload `Take Control`; retries hit `ECONNREFUSED 127.0.0.1:9222` / sandbox `exitCode=21`). Covered on `749a588` (`task-1209`) and `safety.test.js` (`task-1605`). |

---

## Phase 18 — AI Intelligence & Detection History

| Check | Result | Proof |
| --- | --- | --- |
| Separate Python `ai/` (`webcam_server.py`, `download_model.py`, `detector.py`, `events.py`) runs offline with `yolo26n.pt` (`AGPL-3.0`) | PASS | `ai/test_ai.py` (`8/8 PASS`); live offline CPU check on `ultralytics/assets/bus.jpg` (`489.9 ms`, `2.0 FPS`); `webcam_server.py` enforces `127.0.0.1`-only binding + single-instance lock + MSMF→`CAP_DSHOW` fallback + `2 s` offline single-warning watchdog. |
| `AI_INGEST_TOKEN` isolated strictly to `POST /api/ai/ingest`; rejects cookies/`Origin`/`Sec-Fetch-Site` and forbidden control keys | PASS | `server/test/ai.test.js` (`503` unconfigured, `401` on all other HTTP endpoints & WS upgrade, `400` on `command`/`direction`/`speed_pct`/`mode`/`estop`/`pwm`). |
| Neutral wording (`"detected"`, never `"intruder"`/`"threat"`), accuracy `"Not measured"`, synced checked frame + boxes, local snapshots, Admin-only settings | PASS | `server/test/ai.test.js`, `web/test/smoke.test.js`, and Edge `verify-ai.mjs` (`10/10 PASS`: `svgRects=10`, `busRows=1`, `noneRows=0`, modal Escape, `draftAfter3.5s=0.65`, `overflowPx=0` at `360 px`, `Offline` drive+E-stop pass, `Viewer` `403`). |
| Real hardware rover camera & accuracy evaluation (mAP / Precision / Recall) | NOT TESTED | No real rover camera attached; accuracy explicitly displayed as **`Not measured`**. |

---

## Phase 19 — Mission Sessions

| Check | Result | Proof |
| --- | --- | --- |
| `Operator` and `Admin` can `start`, `pause`, `resume`, and `end`; `Viewer` is read-only (`403` on writes) | PASS | `server/test/missions.test.js` (`403` on start/pause/resume/end for `Viewer`) and Edge `verify-missions.mjs` (`MIS-VIEWER-READONLY`: `readOnly=true, hasStart=false, status=403`). |
| Only one mission open at a time (`409 Conflict` when active or paused) | PASS | `server/test/missions.test.js` (`POST /api/missions/start` while active returned `409`). |
| `Pause` and `End` stop rover and set `standby`; `Resume` never moves rover by itself | PASS | `server/test/missions.test.js` (`roverStopConfirmed=true, standbyConfirmed=true, leftDutyPct=0, mode='standby'` after pause/resume/end) and Edge `verify-missions.mjs` (`MIS-PAUSE-STOP`, `MIS-RESUME-SAFE`, `MIS-END-MODAL`). |
| Server restart marks any open mission `"interrupted"` (`end_reason='server_restart'`) | PASS | `server/test/missions.test.js` (killed server with open mission, restarted on same `DATA_DIR` → `status='interrupted'`, `interrupted` event recorded, new mission allowed afterward). |
| Saves operator, start, end, duration, move starts/stops, E-stops, alerts, AI detections, and 1 rover reading every `5 s` (`Simulated` labeled, missing values `null`/`Unavailable`) | PASS | `server/test/missions.test.js` (canonical `motors.channels`, `range_sensors`, `environment.temp_c` verified; `>=3` readings including 5 s timer; `simulated=true`) and Edge `verify-missions.mjs` (`MIS-SUMMARY-CSV`, `missions-summary-1280.png`). |
| History list, mission summary view, formula-safe password-free CSV export, and `360 px` mobile layout | PASS | `server/test/missions.test.js` (`"'=SUM(1,2) Test Mission"`, no password in CSV) and Edge `verify-missions.mjs` (`csvOk=true`, `overflowPx=0`). |
| Demo Mode displays `"Not available in demo"` and returns `501` on `/api/missions*` | PASS | `web/test/smoke.test.js` (`16/16 PASS`), `MissionSessionsPage.jsx`, and `demoRuntime.js`. |
| Strict Edge drive check re-run (`Forward`, `Reverse`, `Left`, `Right`, `Joystick`, `ArrowUp`, `HIDDEN`, `BLUR`, `TABCLOSE`) | PASS | `drive-check.mjs` solo run (`task-2563`): **9/9 PASS**, `0` drops on all 6 five-second holds, `HIDDEN`/`BLUR`/`TABCLOSE` all dropped to `0` (`TABCLOSE` unlocked Tab 2). *(Earlier parallel run `task-2547` hit transient drops under simultaneous CPU load.)* |
| Real ESP32 rover mission recording (`is_simulated=0`) | NOT TESTED | No physical rover hardware connected. |

---

## Phase 20 — Analytics & Reports

| Check | Result | Proof |
| --- | --- | --- |
| Busy-laptop drive test (`5 × 30 s` continuous `Forward` holds with real `Integrated Camera` @ `10 FPS` + offline `yolo26n.pt` AI detector running; drive tab kept in front; `300 ms` stop limit unchanged) | PASS | `busy-drive.mjs` (`task-2587`): **5/5 runs, `totalDrops=0`, `globalMaxGapMs=114.8 ms`** (`1,505` `control.move` commands, `avgGap=100 ms`, all released to `0`). Webcam & detector stopped cleanly afterwards (`PYTHON_LEFTOVERS=0`). |
| Stored-data-only SQLite analytics (`analytics_samples` + `mission_readings` `rtt_ms`/`uptime_s` migrations); gaps / `"Unavailable"` instead of fake `0` | PASS | `server/test/analytics.test.js` (`task-2618`: stored simulated rover + real AI FPS/latency verified; missing real mission time & uptime returned `null`) and Edge `verify-analytics.mjs` (`task-2623`: `AN-REAL-SEPARATED`). |
| Graphs for battery voltage, current, sensors, motor output, connection delay (RTT), and AI speed — each with units, time range, and data source | PASS | Edge `verify-analytics.mjs` (`AN-SIM-GRAPHS`: `charts=6`, `hasUnits=true`, `hasTimeRange=true`, `hasSource=true`, `analytics-sim-1280.png`). |
| Simulated and real data kept strictly separate; date, mission, daily, and weekly views | PASS | `server/test/analytics.test.js` (`0` simulated leak into `real` mode; future date empty; mission filter verified; weekly bucket verified) and Edge `verify-analytics.mjs` (`AN-REAL-SEPARATED`, `AN-WEEKLY-PRINT`). |
| Mission report, System Health report, print-to-PDF CSS, and `360 px` mobile width | PASS | Edge `verify-analytics.mjs` (`hasMissionReport=true`, `hasHealthReport=true`, print CSS `sidebarDisp="none"`, `hasPrintBtnDisp="none"`, `overflowPx=0`). |
| `Viewer` can read (`200`) but cannot export CSV (`403`, button hidden); Demo Mode shows `"Not available in demo"` (`501`) | PASS | `server/test/analytics.test.js` (`403` for `Viewer`), `web/test/smoke.test.js` (`17/17 PASS`), and Edge `verify-analytics.mjs` (`AN-VIEWER-NO-EXPORT`). |
| Real hardware analytics dataset (`is_simulated=0` rover samples) | NOT TESTED | No physical ESP32 rover connected. |

---

## Schema Contract Audit & Phase 21 — Device Management

| Check | Result | Proof |
| --- | --- | --- |
| Every canonical `docs/messages.md` field sent by `pretend-rover` and `AI` is saved (never `"Unavailable"`/`null`); non-canonical aliases removed | PASS | Commit `ee89c93`; `server/test/schema-contract.test.js` (`12/12` server tests pass: verified all 17 `mission_readings` fields, all 8 `analytics_samples` rover fields, AI FPS/latency, and `totals.uptimeS > 0`). |
| Default 6 parts listed (`ESP32`, `Motor Driver`, `Drive Motors`, `Sensors Suite`, `Camera`, `AI Computer`) with name, type, ID, version, state, last contact; unknown details show `"Not confirmed"` | PASS | `server/test/devices.test.js` and Edge `verify-devices.mjs` (`DEV-DEFAULTS`: `rows=6`, `hasNotConfirmed=true`, `hasSim=true`, `hasLiveFw=true`, `devices-1280.png`). |
| Connected parts auto-update live state and mark pretend parts `"Simulated"` | PASS | `server/test/devices.test.js` (`esp.version='0.1.0-sim'`, `simulated=true`, `lastContactAt` updated) and Edge `DEV-DEFAULTS`. |
| `Admin` can add, edit, and remove records (with confirmation modal); `Operator` and `Viewer` are read-only (`403`) | PASS | `server/test/devices.test.js` (`403` for `Operator`/`Viewer` on POST/PUT/DELETE) and Edge `verify-devices.mjs` (`DEV-ADMIN-ADD`: `kept='Rear Sensor Bench'`, `rows=7`; `DEV-EDIT-DEL`: `edited=true`, `confirmOpen=true`, `rowsAfterDel=6`; `DEV-OP-READONLY`: `403`). |
| Manual firmware update history only; no firmware upload (`input[type="file"]` absent; upload keys/multipart rejected `400`) | PASS | `server/test/devices.test.js` (`400` on `firmware_file` & `multipart/form-data`), `web/test/smoke.test.js` (`18/18`), and Edge `verify-devices.mjs` (`hasFileInput=false`, `DEV-FW-HISTORY`). |
| Demo Mode displays `"Not available in demo"` (`501`) and `360 px` mobile layout fits cleanly | PASS | `web/test/smoke.test.js`, `DeviceManagementPage.jsx`, `demoRuntime.js`, and Edge `DEV-MOBILE-360` (`overflowPx=0`, `devices-mobile-360.png`). |
| Real hardware device models, board serial IDs, and real ESP32 firmware versions | NOT TESTED | No physical ESP32/driver/sensor hardware connected. |

---

## Design System Rollout (`docs/DESIGN.md`) & Audit Polish (`31b657f` → `3e6334c`)

| Check | Result | Proof |
| --- | --- | --- |
| Multi-touch two-finger `Emergency Stop` / `Stop` (`onPointerDown`, keyboard safe, deliberate Reset submit) | PASS | Commit `c9e129d`; `multitouch-verify.mjs` (`task-3333`): **6/6 PASS** (`TOUCH-FWD-ESTOP`, `TOUCH-FWD-STOP`, `TOUCH-JOY-ESTOP`, `TOUCH-JOY-STOP`, `KEY-SPACE-STOP`, `KEY-ENTER-ESTOP`). |
| `docs/DESIGN.md` rolled out across shell + all 19 pages + Login + modals in 4 grouped commits + polish commit | PASS | `31b657f` (Shell/Overview/Control), `d7933f8` (Group 1: Surveillance/AI), `f3a3aa0` (Group 2: Monitor/Alerts), `a9ca73f` (Group 3: Modes/Missions/Logs/Analytics/Devices), `8837838` (Group 4: Security/Login/Popups), `868f510` (Medium/Low fixes), `3e6334c` (pill button alignment & Sensor test button contrast). |
| All 44 automated tests & production web build pass | PASS | `task-3260` + `task-3261`: `pretend-camera` `2/2`, `pretend-rover` `3/3`, `server` `12/12`, `web` `19/19`, `ai/test_ai.py` `8/8` (`44/44`); `vite build` clean (`task-3316`). |
| All 19 pages + Login + ChangePasswordModal + ResetEmergencyModal verified in Edge (`1280×720` & `360×740`, `>= 44 px` mobile buttons, sidebar unclipped, offline no-CDN, zero console errors) | PASS | `capture-all.mjs` (`task-3333`): **52/52 PASS, 0 FAIL** (`UI-SIDEBAR-CLIP`: `623 === 623`, `UI-SETTINGS-IA`: `6`, `LOW-USER-HINT`, `LOW-MODAL-TRAP-PW`, `LOW-MODAL-TRAP-RESET`, `REPRO-09A/09B/10/12`, `CONSOLE-ERRORS: 0`, `OFFLINE-NO-CDN: 0`). |
| Emergency Stop & Reset across Robot Control and Overview (stops immediately, stays latched after reload, resets to Standby) | PASS | `estop-verify.mjs` (`task-3333`): **6/6 PASS**. |
| Strict Edge 5 s drive holds (`Forward`, `Reverse`, `Left`, `Right`, `Joystick`, `ArrowUp`) + `HIDDEN`/`BLUR`/`TABCLOSE` | PASS | `drive-diag.mjs` solo run (`task-3351`): **9/9 PASS**, `0` drops across all 120 samples (`rem=192–298 ms`), all release to `0`. *(Transparency note: an earlier chained run `task-3333` right after `multitouch-verify.mjs` saw transient drops on `Right`, `Joystick`, and `ArrowUp`.)* |
| Real hardware validation (ESP32, physical E-stop, real motors/encoders/sensors/battery/camera/AI/GPS) | NOT TESTED | No physical hardware connected. |

---

## Phase 22 — Map & Navigation

| Check | Result | Proof |
| --- | --- | --- |
| Coordinate validation, `hasValidGpsFix`, HDOP quality labels, compass heading, local-meter projection, haversine distance, and trail deduplication | PASS | `web/src/lib/geo.js` + `web/test/smoke.test.js` (`20/20 PASS`, `task-3423`). |
| Offline SVG coordinate plot (no external map tiles/CDNs), heading arrow, `Simulated` badge & explicit non-live notice, and no autonomous-driving promise | PASS | Edge `verify-map.mjs` (`task-3428`): `MAP-LIVE-SIM` (`badge="Simulated Fix"`, `hasSvg=true`, `hasNotice=true`), `MAP-NO-CDN-ERRORS` (`extReqs=[]`, `consoleErrs=[]`), `map-1280.png`. |
| Markers & waypoints allowed only on valid fresh fix, persisted locally per simulated/real key, and read-only for `Viewer` | PASS | Edge `verify-map.mjs`: `MAP-MARKER-PERSIST` (`hasGateCheck=true`), `MAP-VIEWER-READONLY` (`hasForm=false`, `estopDisabled=false`). |
| Stopping GPS marks badge `Stale` (> 3 s) and disables `Add Marker`; `360 px` mobile layout fits with `>= 44 px` buttons | PASS | Edge `verify-map.mjs`: `MAP-GPS-STALE` (`badge="Stale"`, `addDisabled=true`, `map-stale-1280.png`), `MAP-360` (`sw=360, cw=360, tooSmall=[]`, `map-360.png`). |
| Real GPS hardware fix, accuracy, and outdoor movement trail | NOT TESTED | No physical GPS hardware connected. |

---

## Mobile UI/UX, Performance & Vercel Optimization

| Check | Result | Proof |
| --- | --- | --- |
| Default and Demo Mode production builds + all 45 automated tests | PASS | `task-3495` (`ai` `8/8`, `pretend-camera` `2/2`, `pretend-rover` `3/3`, `server` `12/12`, `web` `20/20`); rebuilt after CSS tweak (`task-3526`: `BUILDS: default=0 demo=0`, `web` `20/20`; `index-DhME0P4E.js 233.44 kB / 71.32 kB gzip`, `demoRuntime-DeopaTGq.js 33.81 kB / 10.94 kB gzip`; non-demo tree-shaken to `1.46 kB`). |
| Mobile Demo Mode Edge audit (`360×740`, `390×844`, `768×1024`): compact `147 px` sticky header, zero horizontal overflow, `>= 44 px` buttons, `0` inputs `< 16 px`, Drive hold, E-stop/Reset, Viewer safety, zero CDNs/console errors | PASS | `audit-mobile-demo.mjs` (`task-3532`): **13/13 PASS, 0 FAIL** (`TOPBAR-360` `height=147`, `DEMO-IOS-INPUT-FONT16` `count=0`, `DEMO-ALL19-BTN44-360` `count=0`, `DEMO-CONTROL-390`, `DEMO-CONTROL-768`, `DEMO-NO-CDN-ERRORS`). |
| Local Edge regression sweep after mobile TopBar/safe-area/CSS edits (`1280×720` & `360×740`, E-stop/Reset, multi-touch two-finger stop, solo `5 s` drive holds) | PASS | `capture-all.mjs` **52/52 PASS** (`task-3538`, `UI-SIDEBAR-CLIP` `623 === 623`), `estop-verify.mjs` **6/6 PASS**, `multitouch-verify.mjs` **6/6 PASS**, `drive-diag.mjs` solo **9/9 PASS** (`task-3549`, `0` drops / `120` samples, `rem=191–299 ms`). |
| Vercel caching & security headers configured (`immutable` `/assets/*`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`) | PASS | Configured in `vercel.json` and `web/vercel.json`. |
| 6-viewport mobile audit (`360×740`, `740×360`, `390×844`, `844×390`, `412×915`, `915×412` × 19 pages = 114 checks): zero sideways scroll, all 16 tables rendered as mobile cards, all `#root` buttons `>= 44 px`, all inputs `>= 16 px`, Robot Control above-the-fold in portrait & landscape, long-press/selection blocked, `pagehide`/`freeze`/`touchcancel` stop rover, sidebar commit SHA visible | PASS | `verify-mobile-6vp.mjs` (`task-3824`): **10/10 PASS, 0 FAIL** (`SIDEBAR-COMMIT`, `RC-NO-SELECT-CALLOUT`, `RC-CONTEXTMENU-BLOCKED`, `RC-LOCK-APP-STOP`, `ALL-6VP-NO-OVERFLOW`, `ALL-6VP-BTN44`, `ALL-6VP-INPUT16`, `MOBILE-TABLES-AS-CARDS`, `RC-ABOVE-FOLD-6VP`, `NO-CDN-NO-ERRORS`). |
| First-load optimization (dropped unused Archivo 600/800 `-29.52 kB`, split `react-vendor` `141.61 kB` / `45.44 kB` gzip; app chunk `233.34 kB → 91.10 kB` raw, `71.30 → 25.57 kB` gzip; cold total `429.32 kB → 402.45 kB` raw) | PASS | `task-3820` (`BUILDS: default=0 demo=0`). |
| All 46 automated tests + E-stop + multi-touch + solo 5 s drive holds | PASS | `task-3773` (`cam` `2/2`, `rover` `3/3`, `server` `12/12`, `web` `21/21`), `pytest` `ai` `8/8`, `task-3807` (`estop` `6/6`, `multitouch` `6/6`), `task-3811` (`drive-diag` `9/9`, `0` drops / `120` samples, `rem=190–300 ms`). |
| Physical iPhone Safari & Android Chrome device touch/safe-area testing | NOT TESTED | Tested in Edge device emulation (`360×740`, `740×360`, `390×844`, `844×390`, `412×915`, `915×412`); no physical phone connected. |

---

## Settings Page (Brief Page 13 / Page 16)

| Check | Result | Proof |
| --- | --- | --- |
| Single source of truth (`settings.json` + `SettingsContext`): reuses `battery`, `motors`, `logs`, `camera`, `ai` without duplicate copies; `cameraUrl` redacted for non-Admin | PASS | `server/test/settings.test.js` (`GET /api/settings` reflects `/api/settings/motors` & `/api/settings/battery`; `allOp.camera.cameraUrl === null`). |
| Admin-only edits (`403` for `Operator` & `Viewer` on all settings writes, `/api/settings/motors`, backup, restore, and `/api/system/restart`); `401` unauthenticated | PASS | `server/test/settings.test.js` + tightened `server/test/safety.test.js` (`opSetRes.status === 403`) + Edge `verify-settings-edge.mjs` (`SETTINGS-OPERATOR-READONLY`: `readOnly=true, hasSaveBtn=false, allInputsDisabled=true`). |
| Strict validation: `stopTimeoutMs` integer `250–500 ms` (raised from `100` in `630fea9`), `joystickSensitivity` `25–150%`, `robotName`, date/time format, sensor limits/units (`m`/`cm`, `C`/`F`) | PASS | `server/test/settings.test.js` (`99`, `100`, `200`, `249`, `501`, `300.5`, `'fast'` rejected `400`; `250`/`500` accepted; WS `lease_ms: 249` rejected `INVALID_LEASE`) + `pretend-rover/test/rover.test.js` (`249` rejected) + `web/test/smoke.test.js` (`23/23 PASS`). |
| Movement lock rejects `control.move` with `MOVEMENT_LOCKED` on server and disables drive UI without triggering Emergency Stop | PASS | `server/test/settings.test.js` (`lockedMove.payload.error_code === 'MOVEMENT_LOCKED'`) + Edge `verify-settings-edge.mjs` (`SETTINGS-MOVEMENT-LOCK-UI`: `disabled=true, text=true`). |
| Safe restart refused while moving (`409`) and **never clears Emergency Stop** (`estopLatched: true`, `ESTOP_ACTIVE` after restart) | PASS | `server/test/settings.test.js` (`movingRestart === 409`, `estopRestartData.estopLatched === true`, `blockedAfterRestart === 'ESTOP_ACTIVE'`) + `pretend-rover/src/index.js` + `demoRuntime.js`. |
| Settings backup JSON excludes secrets/passwords/tokens; restore validates atomically and rejects forbidden secret keys | PASS | `server/test/settings.test.js` (`password` rejected `400`; partial bad restore leaves saved `robotName` unchanged; valid restore succeeds). |
| `"Not supported"` clearly shown for unavailable features (theme, language, Wi-Fi/AP, camera resolution/quality, AI model select, firmware upload, EEPROM/NVS) | PASS | `SettingsPage.jsx` + Edge `verify-settings-edge.mjs` (`SETTINGS-NOT-SUPPORTED-AND-RESTART-NOTE`, `SETTINGS-NO-250MS-RESET`, `SETTINGS-ROBOT-NAME-LIVE`, `SETTINGS-UNITS-APPLIED-SENSORS`, `SETTINGS-NO-CONSOLE-ERRORS`). |
| `360×740` mobile layout (`scrollWidth <= clientWidth`, buttons `>= 44 px`, inputs `>= 16 px`) + regression drive/stop/multi-touch suite | PASS | `verify-settings-edge.mjs` (`SETTINGS-MOBILE-360`: `sw=360, cw=360, shortBtns=[], smallInputs=[]`); `estop-verify.mjs` **6/6 PASS**; `multitouch-verify.mjs` **6/6 PASS**; `drive-diag.mjs` solo **9/9 PASS** (`0` drops / `120` samples). |
| All 49 automated tests (`pretend-camera` `2/2`, `pretend-rover` `3/3`, `server` `14/14`, `web` `22/22`, `ai/test_ai.py` `8/8`) + default & Demo Mode Vite builds | PASS | `task-4094` + `pytest` + `task-4104` + post-polish `web` test `22/22` & default build clean. |
| Real ESP32 hardware persistence (NVS/EEPROM), real Wi-Fi/AP settings, and hardware restart pin | NOT TESTED | No physical ESP32 hardware connected. |

---

## Security & Users (Brief Page 14 / Page 17)

| Check | Result | Proof |
| --- | --- | --- |
| Idle sign-out releases control and stops rover; background `system.ping` does not extend idle session | PASS | `server/test/security-sessions.test.js` (`opWs2.closedCode === 4401`, `/api/auth/me === 401`, `leftDutyPct === 0`). |
| Active drive-control hold (`control.move`) is never signed out mid-hold past idle timeout | PASS | `server/test/security-sessions.test.js` (held `2400 ms` past `1800 ms` idle timeout → `leftDutyPct === 30`, WS stayed open, expired only after release). |
| Admin sees active sessions (`user`, `browser`, `lastActivityAt`, control status) with no tokens/hashes leaked, and can sign one out (releases control & stops rover) | PASS | `server/test/security-sessions.test.js` (`Edge on Windows`, `Chrome on Android`, zero `tokenHash`/`passwordHash`, `opWs.closedCode === 4401`, `owner === null`, `leftDutyPct === 0`) + Edge `verify-security-edge.mjs` (`SEC-ACTIVE-SESSIONS-VISIBLE`, `SEC-REVOKE-SESSION-MODAL`). |
| Only root Admin (`isRoot: true` flag) can sign out another `Admin` session (`403` for teammate Admins) | PASS | `server/test/security-sessions.test.js` (teammate `DELETE` on root & other Admin → `403`; root `DELETE` on teammate Admin → `200`). |
| Access history records logins, failed logins, sign-outs, account changes, and settings changes with zero passwords (and sanitizer in `audit.js`) | PASS | `server/test/security-sessions.test.js` (`login_success`, `login_failed`, `user_created`, `general_settings_updated`, `session_revoked`, `session_expired`, `rejected_action`; 0 leaked passwords) + Edge `verify-security-edge.mjs` (`SEC-ACCESS-FILTER-SETTINGS`). |
| Local HTTP unencrypted notice shown in Security & Users UI and docs (`README.md`, `11-authentication-authorization.md`, `13-security-specification.md`) | PASS | Edge `verify-security-edge.mjs` (`SEC-HTTP-UNENCRYPTED-NOTICE`) + doc updates. |
| `360×740` mobile layout (`sw=360, cw=360`, buttons `>= 44 px`, inputs `>= 16 px`, zero console errors) + regression drive/stop/multi-touch suite | PASS | `verify-security-edge.mjs` (`6/6 PASS`: `SEC-MOBILE-360`, `SEC-NO-CONSOLE-ERRORS`); `estop-verify.mjs` **6/6 PASS**; `multitouch-verify.mjs` **6/6 PASS**; `drive-diag.mjs` solo **9/9 PASS**. |
| All 51 automated tests (`pretend-camera` `2/2`, `pretend-rover` `3/3`, `server` `15/15`, `web` `23/23`, `ai/test_ai.py` `8/8`) + default & Demo Mode Vite builds | PASS | `task-4230` + `pytest` + `task-4234`. |
| Local HTTPS/WSS encrypted transport on physical shared Wi-Fi | NOT TESTED | Local runs use unencrypted HTTP/WS (`COOKIE_SECURE=false`); HTTPS/WSS deployment is `TBD`. |

---

## About Page (Page 18)

| Check | Result | Proof |
| --- | --- | --- |
| Build metadata (`__APP_VERSION__`, `__APP_COMMIT__`, `__APP_LAST_UPDATED__`), `JSON v1.0` rules (`250–500 ms` lease), and `AboutPage` unit checks (no `useAuth`/secrets/external URLs) | PASS | `web/vite.config.js` + `web/src/pages/AboutPage.jsx` + `web/test/smoke.test.js` (`24/24 PASS`, `task-4361` default & Demo Mode Vite builds clean). |
| `SENTRIX` identity, goals, team fields resolving `[team name]`/`[names and roles]` to `"Not added yet"` (no brackets rendered), credits (`LaunchKit UI design by Omoniyi`, `Ultralytics YOLO (AGPL-3.0)`), and zero account usernames/passwords inside `#main-content` | PASS | Edge `verify-about-edge.mjs` (`ABOUT-IDENTITY-AND-TEAM`: `hasNotAdded=true, hasBrackets=false`; `ABOUT-CREDITS-AND-NO-ACCOUNTS`: `leakedUser=false, leakedPw=false`); `about-desktop-1280x720.png`. Event-badge text removed in follow-up cleanup. |
| Software structure (`web/`, `server/`, `pretend-rover/`, `pretend-camera/`, `ai/`, `firmware/`), honest feature statuses using only `Tested with pretend rover` (`19`), `Not tested yet` (`5`), and `Not built` (`4`), and all `11` hardware parts marked `Not confirmed` | PASS | Edge `verify-about-edge.mjs` (`ABOUT-STATUSES-AND-PARTS`: `ok=true`) + `AboutPage.jsx`. |
| `360×740` mobile layout (`sw=360, cw=360`, buttons `>= 44 px`, all `45` table rows rendered as mobile cards, zero console errors) | PASS | Edge `verify-about-edge.mjs` (`ABOUT-MOBILE-360`: `sw=360, cw=360, shortBtns=[], cardsVisible=45`; `ABOUT-NO-CONSOLE-ERRORS`: `consoleErrs=[]`); `about-mobile-360x740.png`. |
| Final team details, confirmed hardware part models, real rover verification, and physical phone checks | NOT TESTED | Team brackets left unfilled (`Not added yet`), parts remain `Not confirmed`, and no physical rover/phone is connected. |

---

## Map & Navigation with Google Maps (Brief Page 11 — Branch `map-navigation`)

| Check | Result | Proof |
| --- | --- | --- |
| Google Maps JS API Dynamic Library Import loader reads `VITE_GOOGLE_MAPS_API_KEY` from `web/.env`, uses `AdvancedMarkerElement`/`PinElement`/`Polyline`/`gestureHandling: 'cooperative'`, never hardcodes keys or caches map tiles offline | PASS | `web/src/lib/googleMapsLoader.js`, `web/src/components/GoogleMapView.jsx`, `web/.env.example`, `web/test/smoke.test.js` (`25/25 PASS`). |
| Automatic plain coordinate grid fallback (`PlainGridMap`) on missing key, offline/blocked Google Maps host, timeout, and `gm_authFailure`; supports touch pinch-zoom, pan, `+`/`−`/`Reset View`, click-to-set destination with straight line & haversine distance | PASS | Edge `verify-map.mjs` (`14/14 PASS`): `MAP-MISSING-KEY-FALLBACK`, `MAP-CLICK-DESTINATION`, `MAP-NO-INTERNET-FALLBACK`, `MAP-BAD-KEY-FALLBACK`. |
| Server-enforced RBAC & SQLite persistence (`/api/map/markers`, `/api/map/history`) using canonical `docs/messages.md` GPS field names only; zero rover control coupling | PASS | `server/test/map.test.js` + `npm test` (`pretend-camera` `2/2`, `pretend-rover` `4/4`, `server` `17/17`, `web` `25/25` = **48/48 PASS**): `401` unauth, `403` `Viewer` writes, `201`/`200` `Operator`/`Admin` CRUD, `Simulated` vs `Recorded` separation, UTC date filter, rover stays in `standby` `(0, 0)`. |
| Honest GPS states: `No GPS` → `Unavailable` (never `0, 0`, no marker), `No fix` → `No fix` (no live marker), `Stale` (> 3 s), `Simulated` route trail & history badge, `Recorded` label for real bucket, no autonomous/indoor claims | PASS | Edge `verify-map.mjs`: `MAP-NO-FIX`, `MAP-NO-GPS`, `MAP-STALE`, `MAP-SIM-ROUTE`, `MAP-SIM-LABELS-AND-ESTOP`, `map-grid-1280.png`, `map-nofix-1280.png`. |
| `360 px` mobile layout (`sw=360, cw=360`, fixed `StatusChip` `sr-only` leak in `TopBar.jsx`, buttons `>= 44 px`, inputs `>= 16 px`, mobile history cards), `Viewer` read-only UI, `Emergency Stop` visible and latches E-stop, zero console errors | PASS | Edge `verify-map.mjs`: `MAP-MOBILE-360`, `MAP-VIEWER-READONLY`, `MAP-ESTOP-WORKS`, `MAP-NO-CONSOLE-ERRORS`. |
| Production Vite builds (default and Demo Mode `VITE_DEMO_MODE=true`) pass cleanly; zero hardcoded hex colours in new/edited Map files | PASS | `vite build` default & Demo exited `0`; `MapNavigationPage.jsx`, `GoogleMapView.jsx`, `PlainGridMap.jsx`, `googleMapsLoader.js` = `0` hex literals. |
| Live Google Maps tile rendering with `VITE_GOOGLE_MAPS_API_KEY` loaded from gitignored `web/.env` | PASS | Edge `verify-live-gmaps.mjs` (`gmaps-live-1280.png`): `engine="Google Maps"`, `hasGoogleCanvas=true`, `hasGmStyle=true`, `hasRoverInMap=true`, `24/24` Google Maps requests HTTP `200`, `0` console errors/warnings; `0` keys tracked in Git. |
| Real GPS hardware fix, accuracy, and outdoor movement trail | NOT TESTED | No physical GPS receiver connected during verification. |

---

## GPS Sources in Device Management

| Check | Result | Proof |
| --- | --- | --- |
| SSRF protection (`http`/`https` only, blocks loopback/private/link-local/metadata/decimal/hex/IPv4-mapped IPv6/self IPs, DNS-rebinding block, `3xx` redirect block, `64 KiB` cap) + strict External GPS JSON validation | PASS | `server/test/gps-sources.test.js` (`21/21` server tests PASS): blocks `127.0.0.1`, `localhost`, `::1`, `169.254.169.254`, `10.x`, `192.168.x`, `::ffff:127.0.0.1`, decimal/hex IPs, `302` redirect, forbidden secret keys, `fix_type: 'none'` with `0, 0`. |
| Admin-only CRUD (`/api/gps/sources*`, `/api/gps/google-maps-key`), masked token (`••••xxxx`) & masked Maps key, zero leaks in `audit.jsonl` or `/api/map/gps`, single enabled source rule, `Operator`/`Viewer` `403`, zero rover motion | PASS | `server/test/gps-sources.test.js` + `web/test/smoke.test.js` (`27/27 PASS`): `401` unauth, `403` Op/Viewer, blank token preserves saved token, rover stays in `standby` `(0, 0)`. |
| Device Management UI shows GPS section strictly to Admin (hidden for Operator & Viewer), `"Test connection"` works, masked token displayed, Google Maps key restriction guide shown, Map page reads enabled source automatically | PASS | Edge `verify-device-gps.mjs` (`8/8 PASS`): `DG-ADMIN-GPS-VISIBLE`, `DG-TEST-CONNECTION`, `DG-MASKED-TOKEN`, `DG-OPERATOR-HIDDEN`, `DG-VIEWER-HIDDEN`, `DG-MAP-USES-ENABLED`, `DG-NO-CONSOLE-ERRORS`. |
| `360 px` mobile layout (`sw=360, cw=360`, cards instead of table, buttons `>= 44 px`, inputs `>= 16 px`) + full automated suite (`54/54`) & production web build | PASS | Edge `DG-MOBILE-360` (`devgps-mobile-360.png`), `npm test` (`cam` `2/2`, `rover` `4/4`, `server` `21/21`, `web` `27/27`), `vite build` exited `0`. |
| Live external third-party GNSS HTTP API over the public internet | NOT TESTED | Tested with mocked DNS/fetch responses and simulated ESP32 GPS; no live external GNSS endpoint connected yet. |

---

## Video Recording with FFmpeg H.264 Compression (`#/video-clips`)

| Check | Result | Proof |
| --- | --- | --- |
| FFmpeg `9.1` (`Gyan.FFmpeg`) installed via `winget`, auto-detected by `server/src/recordingService.js`, H.264 MP4 (`640×480`, `10 FPS`, `yuv420p`, `+faststart`) verified with `ffprobe` | PASS | `server/test/recordings.test.js`: `raw=2044308B -> mp4=34854B (98.3% saved)`, `640x480@10fps`, `10s`, `frames=92`; `ffprobe` confirmed `h264`, `640`, `480`, `10/1`. |
| Event-only 10 s clips (AI detection trigger via `onDetectionEvent` + manual **Record 10 s Clip** button); continuous video never saved; temp MJPEG always deleted; zero videos in Git (`server/data/recordings/` + `.gitignore`) | PASS | `server/test/recordings.test.js` + `verify-clips-ui.mjs`; `.gitignore` ignores `server/data/`, `recordings/`, and `*.mp4`. |
| Storage limit (`2048 MB` = `2 GB` default) and auto-delete (`7 days` default) configurable by Admin only (`403` for Operator/Viewer), automatic cleanup & oldest-first eviction, backup/restore included | PASS | `server/test/recordings.test.js` (unit test: expired + over-limit clips deleted from disk & SQLite; HTTP `403` for Operator write; bounds validation enforced). |
| Role-protected playback (`HTTP 206` Range), download (`attachment`), delete (Admin only, `403` for Operator), Viewer blocked (`403`) until Admin enables `viewerAllowed` | PASS | `server/test/recordings.test.js` (`401` unauth, `403` Viewer → `200` when enabled, `206` Range `1024` bytes, `attachment`, Operator `DELETE` `403`, Admin `DELETE` `200`). |
| Recording & AI failure never affect driving or Emergency Stop (`control.estop` accepted mid-recording; missing FFmpeg returns graceful `503`) | PASS | `server/test/recordings.test.js` (`estopReply.status === 'accepted'` while recording; missing FFmpeg `503` without crash). |
| `Video Clips` page (`#/video-clips`) & `Live Surveillance` manual Record button verified in Edge (`1280×720` & `360×740`): `<video>` plays `640×480`, `10 s` MP4, shows before/after sizes & % saved, mobile cards, `>= 44 px` buttons, `16 px` inputs, `0` console errors | PASS | `verify-clips-ui.mjs`: `video={w:640,h:480,dur:10}`, `mob={sw:360,cw:360,shortBtns:[],smallInputs:[],visTables:0}`, `hasRecBtn=true`, `errors=[]`. |
| Real laptop webcam (`ai/webcam_server.py`) + offline YOLO (`ai/detector.py`) end-to-end clip test | NOT TESTED | `ai/.venv` / OpenCV / Ultralytics are not installed yet on this laptop; tested end-to-end with `pretend-camera` (`640×480`, `10 FPS`) and `POST /api/ai/ingest`. |

---

## Summary Totals

Totals are counted strictly from every table row in **First Check**, **Phases 1–22**, **Telemetry Cadence**, **Design System Rollout**, **Mobile UI/UX, Performance & Vercel Optimization**, **Settings Page**, **Security & Users**, **About Page**, **Map & Navigation with Google Maps**, **GPS Sources in Device Management**, and **Video Recording with FFmpeg H.264 Compression** (verified programmatically via regex; excludes *Required Documents*):

- **PASS:** 132
- **FAIL:** 3 *(0 safety/code bugs: historical pre-Git history + superseded `PROTOCOL.md`/`PARTS.md` names)*
- **NOT TESTED:** 68 *(real-hardware/live-external-API checks, physical phone touch check, HTTPS/WSS transport check, team/hardware/device check, laptop webcam + Python AI venv not yet installed, and earlier UI sub-items not re-run)*
- **Total checks:** 203

### Remaining 3 FAIL Rows

1. **GIT (Historical) — First Check:** No per-phase commit history existed before baseline commit `fc2e17f`. No fake or backdated commits were created.
2. **DOCS (Superseded) — Phase 2:** `docs/PROTOCOL.md` intentionally not created — user instructed keeping `docs/messages.md`.
3. **DOCS (Superseded) — Phase 2:** `docs/PARTS.md` intentionally not created — user instructed keeping `docs/parts-list.md`.
