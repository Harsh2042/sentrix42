# SENTRIX — Final Testing Report

Date: 2026-12-30  
Scope: Fresh-clone `README.md` verification, Brief PDF Section 8 acceptance checklist, all automated test suites, web builds, safety/Edge checks, 19-page × 3-role × 2-viewport sweep, and honesty check.  
Hardware status: **No physical rover hardware, ESP32, sensors, encoders, GPS, or physical phone is connected.** All real-hardware checks remain `NOT TESTED`.

---

## 1. Fresh Copy Walkthrough (`README.md`)

Cloned `c:\Users\hp105\Desktop\sentrix 2` (`HEAD` `341fb85`) into temporary directory `%TEMP%\sentrix-fresh-c4efcfe5` (Node `v26.13.0`, npm `11.20.0`), executed setup/install/build/test/start using temporary `DATA_DIR`, and cleaned up afterwards (`FRESH_CLEANED=True`).

| Check | Result | Proof |
| --- | --- | --- |
| Clone & install (`pretend-rover`, `server`, `web`) | PASS | `task-4432`: all 3 `npm install` commands exited `0` with `0` vulnerabilities. |
| Create temporary test Admin via `setup-admin` (`DATA_DIR` override) | PASS | `task-4442`: `Root Admin account "fresh_admin" created successfully.` (in temp folder only, never committed). |
| Production web build (`npm --prefix web run build`) | PASS | `task-4442`: built cleanly in `5.44s` (`index-lYNV_B2p.js 93.62 kB / 26.44 kB gzip`). |
| Start `pretend-rover`, `pretend-camera`, `server`, and Vite dev proxy | PASS | `FRESH_HEALTH_OK=True`, `roverLinkState: "connected"`, `FRESH_CAM_SNAPSHOT=200`, `FRESH_LOGIN_USER=fresh_admin ROLE=Admin ROOT=True`, `FRESH_ME=fresh_admin`, `FRESH_VITE_DEV_STATUS=200`. |
| `npm test` in fresh clone (caught startup race, fixed in `b3341e6`) | PASS | Initial fresh-clone run hit `ECONNREFUSED` in `ai.test.js:42` (`wait(900)`); fixed by polling `/health` via shared `server/test/helpers.js` across 9 server test files (`b3341e6`). Re-run `task-4541` passed `44/44` JS tests. |

### README & Env Fixes Caught During Fresh-Clone Audit (`a7ff56b`)
1. `docs/VERIFY_REPORT.md` description updated from `Phases 1–16` to `Phases 1–22, Settings, Security & Users, and About` (plus linked `docs/FINAL_TEST.md`).
2. Added `npm run add-user`, `DATA_DIR`, and `ai-snapshots/` (noting `missions`/`analytics`/`devices` live inside `sentrix-logs.sqlite`).
3. Added Windows PowerShell `$env:CAMERA_URL=...` syntax alongside bash syntax.
4. Removed obsolete `VITE_SIM_CONTROL_URL` from `README.md` and `web/.env.example` (fault controls proxy via Admin-only `/api/sim/*`); documented `ROVER_SIMULATED=false` for real ESP32 hardware.
5. Updated `npm test` summary to list all 10 server test files, configurable `250–500 ms` stop timeout (`300 ms` default), and `MapNavigationPage`/`SettingsPage`/`SecurityPage`/`AboutPage`.

---

## 2. Brief PDF Section 8 Acceptance Checklist (Page 19)

| # | Brief Section 8 Item | Result | Proof |
| --- | --- | --- | --- |
| 1 | Website opens on supported laptop and mobile browsers | PASS | `verify-all19-roles.mjs` (`task-4552`): `114/114` views clean in Edge at `1366×768` and `360×740` emulation (zero overflow, buttons `>= 43 px`, inputs `>= 16 px`, mobile cards, zero console errors). *Physical iOS/Android phones remain `NOT TESTED` below.* |
| 2 | Robot connection state is accurate and connection loss is detected | PASS | `pretend-rover/test/rover.test.js` + `server/test/safety.test.js` (`task-4541`); fresh-clone `/health` reported `roverLinkState: "connected"`. |
| 3 | System starts in Standby; browser refresh does not cause movement | PASS | `rover.test.js`, `safety.test.js` (`task-4541`), `estop-verify.mjs` `ESTOP-CONTROL-RELOAD` & `ESTOP-OVERVIEW-RELOAD` (`l=0`). |
| 4 | Reconnect does not replay previous movement commands | PASS | `server/test/safety.test.js` (`task-4541`) + `web/test/smoke.test.js` (`24/24`). |
| 5 | Forward, reverse, left, right and stop commands are acknowledged correctly | PASS | `drive-diag.mjs` (`task-4471`): `DRV-Forward`, `DRV-Reverse`, `DRV-Left`, `DRV-Right`, `DRV-Joystick`, `DRV-ArrowUp` all held `5 s` (`0` drops / `120` samples) and stopped to `0` on release; `KEY-SPACE-STOP` (`stopL=0`). |
| 6 | Movement controls are disabled for unauthorized users and invalid modes | PASS | `server/test/safety.test.js` (`6-mode movement matrix` + Viewer direct WS rejected) + `task-4552` (`ROLE-VIEWER-DRIVE-DISABLED: fwdDis=true`). |
| 7 | Releasing a held control or losing the connection causes a stop within the agreed timeout | PASS | `drive-diag.mjs` (`task-4471`): `DRV-HIDDEN`, `DRV-BLUR`, `DRV-TABCLOSE` all dropped to `0`; `rover.test.js` (`250–500 ms` lease, `300 ms` default) & `safety.test.js` (`task-4541`). |
| 8 | Physical emergency stop independently disables motor actuation | NOT TESTED | No physical rover or hardwired NC emergency stop switch connected (`Not confirmed` in [parts-list.md](parts-list.md)). |
| 9 | Emergency state remains latched until deliberate safe reset | PASS | `estop-verify.mjs` `6/6` (`task-4471`), `multitouch-verify.mjs` `6/6` (`TOUCH-FWD-ESTOP`, `TOUCH-JOY-ESTOP`, `KEY-ENTER-ESTOP`), `safety.test.js`, `settings.test.js` (restart preserves E-stop). |
| 10 | Each installed sensor displays the correct value, unit and timestamp | NOT TESTED | Simulated sensor schemas/units/timestamps pass `schema-contract.test.js` & `smoke.test.js`, but no physical sensors are installed yet. |
| 11 | Unavailable sensors are not shown as functioning devices | PASS | `smoke.test.js` (`missing updated_at_ms never makes a dead sensor look fresh`), `schema-contract.test.js`, `devices.test.js` (`Not confirmed` defaults), `task-4552` `SEC8-BROKEN-SENSOR-VISIBLE`. |
| 12 | Stale, invalid and disconnected data are visually distinct | PASS | `smoke.test.js` (`2000 ms` floor / 3-missed-update cadence) + `task-4552` `SEC8-BROKEN-SENSOR-VISIBLE` (`["Fault","Invalid","Disconnected","Invalid","fault","Invalid"]`). |
| 13 | Battery/current/RPM values are only displayed when corresponding measurement hardware exists | NOT TESTED | Gating rules pass on simulated data (`schema-contract.test.js`, `smoke.test.js`), but no real battery monitor, current sensor, or encoders are installed yet. |
| 14 | Camera status and stream errors are visible | PASS | `server/test/camera.test.js` (`task-4541`) + `task-4552` `SEC8-CAMERA-DOWN-VISIBLE` (`["Offline","Error","offline","offline","Unavailable","Unavailable"]`). |
| 15 | Video does not block or destabilize control communication | PASS | `server/test/camera.test.js` (driving while streaming + camera crash isolation) + `estop-verify.mjs` running alongside `pretend-camera` (`6/6 PASS`). |
| 16 | AI detections show source, timestamp and confidence when provided | PASS | `server/test/ai.test.js` (`task-4541`), `ai/test_ai.py` (`8/8 PASS`), `web/test/smoke.test.js`. *(Real rover camera & accuracy remain `Not measured`.)* |
| 17 | AI output cannot directly trigger hazardous movement | PASS | `server/test/ai.test.js`: `AI_INGEST_TOKEN` rejected everywhere except `POST /api/ai/ingest`; forbidden control keys rejected. |
| 18 | Roles and permissions are tested with separate accounts/sessions | PASS | `safety.test.js`, `rbac-root.test.js`, `settings.test.js`, `security-sessions.test.js` (`task-4541`) + `task-4552` (`Admin`/`Operator`/`Viewer` UI checks). |
| 19 | Only one active movement controller is allowed | PASS | `server/test/safety.test.js` (two-tab lock + second driver refused) + `drive-diag.mjs` (`DRV-TABCLOSE` unlocks Tab 2 only after Tab 1 closes). |
| 20 | Important commands, mode changes, alerts and faults are logged | PASS | `safety.test.js`, `security-sessions.test.js`, `missions.test.js`, `schema-contract.test.js` (`task-4541`). |
| 21 | CSV export contains accurate timestamps and units | PASS | `task-4552` `SEC8-CSV-EXPORT-LOGS` (`200 OK`, `timestamp_utc`, password-free); `server/src/analytics.js` exports `_v`, `_a`, `_cm`, `_c`, `_pct`, `_ms`, `_s`; `server/src/missions.js` exports `_v`, `_pct`, `_a`, `_rpm`, `_cm`, `_c`, `_dbm` + `timestamp_utc` (`missions.test.js`, `analytics.test.js`). |

---

## 3. All Automated Test Suites, Builds & Edge Sweeps

| Check | Result | Proof |
| --- | --- | --- |
| `pretend-camera` test suite (`2/2`) | PASS | `task-4541` (`1979 ms`, 0 fail). |
| `pretend-rover` test suite (`3/3`) | PASS | `task-4541` (`6567 ms`, 0 fail). |
| `server` test suite (`15/15`, 10 files) | PASS | `task-4541` (`18310 ms`, 0 fail after `b3341e6` `/health` polling fix). *Minor note: `settings.test.js:15` test label still says `100-500ms` though assertions enforce `250–500 ms`.* |
| `web` test suite (`24/24`) | PASS | `task-4541` (`379 ms`, 0 fail) & `task-4463`. |
| Python `ai/test_ai.py` (`8/8`) | PASS | `pytest` on Python `3.14.10` (`8 passed in 0.46s`). |
| Web production builds (`VITE_DEMO_MODE=true` & default) | PASS | `task-4463`: both builds exited `0` (`index 93.62 kB / 26.44 kB gzip` default; `demoRuntime` tree-shaken to `1.46 kB`). |
| Emergency Stop & reload (`estop-verify.mjs`, `6/6`) | PASS | `task-4471`: Control & Overview stop → `0/0`, latched after reload, deliberate reset → `standby`. |
| Multi-touch `pointerdown` & keyboard stop (`multitouch-verify.mjs`, `6/6`) | PASS | `task-4471`: `TOUCH-FWD-ESTOP`, `TOUCH-FWD-STOP`, `TOUCH-JOY-ESTOP`, `TOUCH-JOY-STOP`, `KEY-SPACE-STOP`, `KEY-ENTER-ESTOP`. |
| Solo 5 s drive holds, hidden tab, blur & tab close (`drive-diag.mjs`, `9/9`) | PASS | `task-4471`: `0` drops / `120` samples, remaining lease `191–298 ms`, post-release `0/0`. |
| All 19 pages × 3 roles (`Admin`, `Operator`, `Viewer`) × 2 viewports (`1366×768`, `360×740`) = `114` views | PASS | `task-4552` (`verify-all19-roles.mjs`): **`16/16 PASS, 0 FAIL`** (`0` issues across `114` views, `0` external CDN requests, `0` console errors; `Operator` & `Viewer` blocked from Active Sessions with `hasBlocked=true, hasSessionRows=false`). Spot-check screenshots: `admin-overview-1366x768.png`, `admin-control-1366x768.png`, `admin-overview-360x740.png`. |
| Physical iOS / Android phone touch & safe-area testing | NOT TESTED | Tested only in Edge device emulation (`360–915 px`). |
| Real ESP32 firmware & hardware-in-the-loop safety testing | NOT TESTED | `firmware/` not built yet; no physical rover hardware connected. |
| HTTPS / WSS encrypted local deployment | NOT TESTED | Local runs use unencrypted HTTP/WS (`COOKIE_SECURE=false`). |
| AI detection accuracy (`mAP` / precision / recall) | NOT TESTED | Marked `Not measured` — no labelled project evaluation dataset yet. |

---

## 4. Honesty Check

### `"Not built"` Items on About Page (`4`)

| About Page Item | Brief Requirement? | Notes |
| --- | --- | --- |
| `ESP32 firmware (firmware/)` | **Yes — required for real-hardware prototype** (Brief §2 p. 4, §6.1 p. 17, §7 p. 18, §10 p. 20) | Starts once final hardware models are confirmed in [parts-list.md](parts-list.md). |
| `Autonomous navigation & route planning` | **No — explicitly future scope** (Brief §1.4 p. 3, §4 p. 10) | Must not be treated as available in the first prototype; turned off in UI and rejected by server. |
| `Video recording` | **No — optional / conditional** (Brief §4 p. 7) | Only if chosen stream and storage support it; waits on final camera choice. |
| `Remote firmware flashing` | **No — explicitly excluded from first prototype** (Brief §4 p. 12) | Must not be exposed without a safe update mechanism; manual update notes only. |

### `"Not tested yet"` Items on About Page (`5`)

| About Page Item | Brief Requirement? | Notes |
| --- | --- | --- |
| `Physical emergency stop & real rover driving` | **Yes — required** (Brief §6.1 p. 17, §8 p. 19, §10 p. 20) | Needs assembled rover and hardwired cutoff switch. |
| `Real ESP32 sensors, encoders, power & GPS` | **Sensors & battery voltage: Yes when installed; encoders, current, GPS: Conditional** (Brief §1.4 p. 3, §4 pp. 8 & 10, §9 p. 20) | All models remain `Not confirmed` / `TBD`. |
| `Real rover camera & AI detection accuracy` | **Conditional on hardware** (Brief §1.4 p. 3, §4 pp. 6–7) | Laptop webcam tested locally; rover camera pending; accuracy `Not measured`. |
| `Physical phone touch testing` | **Yes — responsive mobile browser support required** (Brief §1 p. 2, §3 p. 5, §8 p. 19) | Verified in Edge mobile emulation (`360–915 px`); real iOS/Android hardware still needed. |
| `HTTPS / WSS encrypted local deployment` | **Recommended / deployment-dependent** (Brief §4 p. 14, §6.3 p. 17) | Local prototype stays on unencrypted LAN HTTP/WS (must not be exposed to public internet). |

### Three Old `FAIL` Rows in `docs/VERIFY_REPORT.md` (Unchanged)

1. **First Check — Pre-Git commit history:** No per-phase commit history existed before baseline commit `fc2e17f`; fake or backdated commits were intentionally never created.
2. **Phase 2 — `docs/PROTOCOL.md` missing:** Intentionally not created because the project owner chose to keep [messages.md](messages.md) as the single protocol document.
3. **Phase 2 — `docs/PARTS.md` missing:** Intentionally not created because the project owner chose to keep [parts-list.md](parts-list.md) as the single parts list.

---

## 5. Summary Totals

Counted strictly from table rows in Sections 1–3 of `docs/FINAL_TEST.md` (verified programmatically):

- **PASS:** 33
- **FAIL:** 0 *(after fixes `b3341e6` and `a7ff56b`)*
- **NOT TESTED:** 7 *(3 hardware-dependent Section 8 items + 4 physical/deployment/AI-accuracy rows)*
- **Total checks:** 40

*(Historical [VERIFY_REPORT.md](VERIFY_REPORT.md) totals remain **`115 PASS` / `3 FAIL` / `65 NOT TESTED`** = `183` total; the 3 old non-code `FAIL` rows were left untouched.)*
