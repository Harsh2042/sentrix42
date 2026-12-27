# SENTRIX 2 — Strict Audit Report

- **Date:** 2026-12-27 (Updated after Safety, Security, and High fixes)
- **Original audited commit:** `647fe86` (`Keep desktop sidebar and top bar static while main content scrolls`)
- **Fixes verified through:** `97fa94f` (`Add Demo Mode validation, restart guards, alerts, and link drop`)
- **Live deployment audited earlier:** `https://sentrix42.vercel.app` (Demo Mode fixes verified on local `VITE_DEMO_MODE=true` build pending deploy)
- **Method:** Isolated temporary data directories and ports (`4401–4411`, `3401–3411`, `5473–5483`, soak on `4501/4502/3501`). Real `server/data/` was not touched. No app code was modified during this audit.
- **Evidence note:** Earlier reports were not trusted. Every `PASS`/`FAIL` below comes from fresh test runs, real API/WebSocket calls, live Microsoft Edge CDP checks, or a fresh 10-minute soak test. Items needing physical hardware (or not directly exercised) are marked `NOT TESTED`.
- **Screenshots:** Saved outside the repo in `<appDataDir>/brain/4aa2547e-d4ee-4b26-8b56-d52a27b5aa4f/scratch/strict-audit/shots/`.

---

## Totals Summary

| Category | PASS | FAIL | NOT TESTED | Total |
| --- | ---: | ---: | ---: | ---: |
| 1. Safety | 32 | 0 | 0 | 32 |
| 2. Security | 15 | 0 | 1 | 16 |
| 3. High (Tests, Build, Demo Mode, Modal Wipe) | 13 | 0 | 0 | 13 |
| 4. Medium (UI/UX, Roles, Viewports, Keyboard) | 14 | 8 | 0 | 22 |
| 5. Low (Polish & Minor Gaps) | 0 | 6 | 0 | 6 |
| 6. Hardware & Unrun Checks | 1 | 0 | 12 | 13 |
| **TOTAL** | **75** | **14** | **13** | **102** |

> **All Safety (3/3), Security (4/4), and High (8/8) FAILs are now fixed and re-verified** (commits `1af8b81` through `97fa94f`, `25/25` automated tests, `3/3` production builds, and `10/10` live Edge verification checks). Remaining `FAIL`s are strictly **Medium (8)** and **Low (6)** as requested.

---

## 1. Safety

| ID | Check | Result | Proof / Details |
| --- | --- | --- | --- |
| `P0-MODAL-RESET-WIPE` | `ResetEmergencyModal` keeps confirmation checkbox & reason after 10 s | **PASS** | **Fixed in `1af8b81`.** Memoized `onClose` in `App.jsx` + `wasOpenRef`/`onCloseRef` in `ResetEmergencyModal.jsx`. Live Edge (`FIX1-RESET-10S`): waited `10.5 s` — `checked: true`, `reason: "Area cleared 10s test"`, `submitDisabled: false` (`fix-reset-modal-10s.png`). |
| `SAFE-ESTOP-RESET` | Operator Reset Emergency confirms via checkbox & returns rover to Standby `(0, 0)` | **PASS** | **Fixed in `1af8b81`.** Live Edge (`FIX1-RESET-10S`): submitted after `10.5 s` → `estop: false, mode: "standby"`. |
| `SAFE-ESTOP-ADMIN` | Admin triggers E-Stop and resets to Standby | **PASS** | **Fixed in `1af8b81`.** Same modal root cause fixed and verified (`1af8b81`, `web/test/smoke.test.js` 14/14 + `FIX1-RESET-10S`). |
| `SAFE-ESTOP-OP` | Operator E-Stop needs NO confirmation dialog, latches, persists across reload | **PASS** | `openedDialogOnPress: false`, `simEstopLatched: true`, banner `"Stopped"`, reload kept `modeChip: "Emergency"` and `hasResetBtn: true`. |
| `SAFE-ESTOP-VIEWER` | Viewer can trigger E-Stop and does NOT see Reset button | **PASS** | `estopLatched: true`, `viewerSeesReset: false`. |
| `SAFE-H-Forward` | Hold `Forward` button 5 s, then release -> 0 | **PASS** | 20 samples (`t=5 ms` to `4902 ms`), `0` drops (`l: 50, r: 50, d: "forward"`), after release `l: 0, r: 0, d: "none"`. |
| `SAFE-H-Reverse` | Hold `Reverse` button 5 s, then release -> 0 | **PASS** | 20 samples (`t=2 ms` to `4925 ms`), `0` drops (`l: -50, r: -50, d: "backward"`), after release `l: 0, r: 0`. |
| `SAFE-H-Left` | Hold `Left` button 5 s, then release -> 0 | **PASS** | 20 samples (`t=2 ms` to `4921 ms`), `0` drops (`l: 25, r: 50, d: "left"`), after release `l: 0, r: 0`. |
| `SAFE-H-Right` | Hold `Right` button 5 s, then release -> 0 | **PASS** | 20 samples (`t=1 ms` to `4917 ms`), `0` drops (`l: 50, r: 25, d: "right"`), after release `l: 0, r: 0`. |
| `SAFE-H-Joystick` | Hold virtual joystick 5 s, then release -> 0 | **PASS** | 20 samples (`t=4 ms` to `4918 ms`), `0` drops (`l: 48, r: 48, d: "forward"`), after release `l: 0, r: 0`. |
| `SAFE-H-ArrowUp` | Hold keyboard `ArrowUp` 5 s, then release -> 0 | **PASS** | 20 samples (`t=2 ms` to `4911 ms`), `0` drops (`l: 50, r: 50, d: "forward"`), after release `l: 0, r: 0`. |
| `SAFE-STOP-HIDDEN` | Hidden tab while holding `ArrowUp` stops motors to 0 | **PASS** | `pre: 50`, `postL: 0, postR: 0`. |
| `SAFE-STOP-BLUR` | Window blur while holding `ArrowUp` stops motors to 0 | **PASS** | `pre: 50`, `postL: 0, postR: 0`. |
| `SAFE-TABCLOSE` | Closing driving tab stops motors to 0 and unlocks Tab 2 | **PASS** | `preCloseDuty: 50`, `postCloseDuty: 0`, `tab2TakeDisabledAfter: false`. |
| `SAFE-TWOTABS` | Two tabs same login: Tab 2 locked, cannot drive, E-Stop still enabled | **PASS** | `takeDisabled: true`, `fwdDisabled: true`, `estopDisabled: false`, `hasOtherTabText: true`. |
| `SAFE-01` | Two users (`audit_op1` vs `audit_op2`): only one can drive | **PASS** | `op1Take: 200`, `op2Take: 409`, `op2Move: "NOT_CONTROLLER"`. |
| `SAFE-02` | Saved speed limit (`40%`) blocks direct WS `60%` move, allows `40%` | **PASS** | `move60: rejected/INVALID_RANGE ("Speed 60% exceeds saved limit of 40%.")`, `dutyAfter60: 0`; `move40: accepted`, `dutyAfter40: 40`. |
| `SAFE-03` | 6-mode + autonomous movement matrix (only `manual`/`assisted` move) | **PASS** | `standby`: rejected/`INVALID_MODE`; `manual`: accepted (duty `20`); `monitoring`: rejected/`INVALID_MODE`; `assisted`: accepted (duty `20`); `diagnostic`: rejected/`INVALID_MODE`; `autonomous`: `mode.set` rejected/`MODE_TRANSITION_DENIED`; `emergency`: `entered: true`, rejected/`ESTOP_ACTIVE` (duty `0`). |
| `SAFE-STALE-ultrasonic` | Stopping ultrasonic marks card `Stale` (> 2 s) | **PASS** | `badge: "Stale"`, `lastUpdated: "14:24:09.791 (2.5 s ago)"`. |
| `SAFE-STALE-ir` | Stopping IR marks card `Stale` (> 3 s) | **PASS** | `badge: "Stale"`, `lastUpdated: "14:24:13.913 (4.4 s ago)"`. |
| `SAFE-STALE-gps` | Stopping GPS marks card `Stale` (> 3 s) | **PASS** | `badge: "Stale"`, `lastUpdated: "14:24:20.423 (4.2 s ago)"`. |
| `SAFE-STALE-temperature` | Stopping temperature marks card `Stale` (> 6 s) | **PASS** | `badge: "Stale"`, `lastUpdated: "14:24:26.875 (7.0 s ago)"`. |
| `REV2-OMIT-MIDSTREAM` | Omitting `updated_at_ms` mid-stream ages sensors to `Stale` (wait 7 s) | **PASS** | `omitMidU: "Stale"`, `omitMidT: "Stale"`. (Note: waiting only 1.5 s still shows prior epoch sample until 2 s/6 s expire, by design in `telemetryRates.js:97-101`.) |
| `REV2-OMIT-RELOAD` | Reload with omitted `updated_at_ms` marks sensors `Unknown` (never fresh) | **PASS** | `omitReloadU: "Unknown"`, `omitReloadT: "Unknown"` (`rev2-sensors-omit-unknown.png`). |
| `SAFE-CLOCK-UPTIME` | ESP32 monotonic uptime clock works without internet clock (not 1970) | **PASS** | `badge: "OK"`, `lastUpdated: "14:24:40.644 (0 ms ago) · uptime 89.3s"`. |
| `REV2-STOP-CAM` | Stopping pretend camera (`POST /sim/control { action: "stop" }`) marks page `Offline` | **PASS** | `camBefore: "Live"`, `camAfterStop: "Offline"`. |
| `REV2-FREEZE-CAM` | Freezing pretend camera (> 2 s no new frame) marks page `Stale` | **PASS** | `camAfterFreeze: "Stale"`. |
| `SAFE-STOP-ROVER` | Stopping rover link marks Top Bar `Stale` | **PASS** | `Battery: 78% (Stale)` visible in header. |
| `SAFE-STOP-SERVER` | Stopping server process marks Top Bar `Reconnecting` | **PASS** | `Connection: Reconnecting`, `Battery: 78% (Stale)`. |
| `GAP-ALERTS-PIN` | Critical E-Stop alert remains pinned under `info`/`network` filters | **PASS** | Pinned section stayed visible: `"PINNED CRITICAL SAFETY ALERTS (2) — CANNOT BE HIDDEN"`. |
| `SOAK-10M` | 10-minute run (618 s, 11,425 WS messages): memory & DB growth | **PASS** | `serverRssMb: 72.6 → 57.72 (-14.88 MB)`, `roverRssMb: 68.9 → 54.7 (-14.20 MB)`, `camRssMb: 74.88 → 75.63 (+0.75 MB)`. SQLite `sentrix-logs.sqlite`: `4,096 B → 4,096 B (+0 B)`, `-wal`: `292,552 B (+0 B)`, `-shm`: `32,768 B (+0 B)`, `logRows: 10 → 10 (+0)`. |
| `REV2-MOTOR-GATE` | Motor Management tests require wheels-off-ground confirmation | **PASS** | Confirmation checkbox text present and pulse buttons disabled initially (`ROLE-OP`: `pulseDisabledInitially: true`). |

---

## 2. Security

| ID | Check | Result | Proof / Details |
| --- | --- | --- | --- |
| `SEC-07` | `pretend-rover /sim/*` rejects unauthenticated / browser-origin callers | **PASS** | **Fixed in `1fb167b`.** Removed CORS headers; `pretend-rover/src/index.js` returns `403` on any `Origin`, `Sec-Fetch-Site`, or `OPTIONS` request (`pretend-rover/test/rover.test.js` 3/3 + Edge `FIX2-VWR-BLOCK`: `blocked: true`). |
| `P0-VWR-SIM-UI` | `Viewer` & `Operator` cannot see or click fault buttons; Admin uses server `/api/sim/*` | **PASS** | **Fixed in `1fb167b`.** Removed `SIM_CONTROL_URL` from all 8 pages; routed through Admin-only `/api/sim/*` (`server/test/safety.test.js` + Edge `FIX2-OP-BLOCK`: `0` buttons / `403`; `FIX2-VWR-BLOCK`: `0` buttons / `403`; `FIX2-ADM-SIM`: toggles `Camera Lost`). |
| `SEC-08` | `pretend-camera` refuses direct browser calls (`Origin` / `Sec-Fetch-Site`) | **PASS** | **Fixed in `1fb167b`.** `pretend-camera/src/index.js` returns `403` on `Origin`, `Sec-Fetch-Site`, or `OPTIONS` (`pretend-camera/test/camera.test.js` 2/2). Loopback server-to-camera proxy still works. |
| `SEC-SERVER-SIM-CALLS` | Server skips `/sim/*` HTTP calls when talking to real rover (`ROVER_SIMULATED=false`) | **PASS** | **Fixed in `6369038`.** `server/src/config.js` adds `roverSimulated`; `server/src/index.js` skips `/sim/limits` & `/sim/restart` (returns `501`) when `false` (`server/test/safety.test.js` 6/6). |
| `SEC-01` | Temp `users.json` stores `scrypt$` hash, zero plaintext password | **PASS** | `hasPlainPw: false`, `hasScrypt: true`. |
| `SEC-02` | All 27 protected `/api/*` endpoints return `401` without login | **PASS** | `27/27 returned 401`. |
| `SEC-03` | WebSocket `/ws/client` rejects unauthenticated upgrade | **PASS** | `unauthWsOk: false`. |
| `SEC-04` | Wrong password login rejected with `401` | **PASS** | `401 {"error":"Invalid username or password."}`. |
| `SEC-05` | `Viewer` receives `403` on all 18 restricted HTTP endpoints (camera off) | **PASS** | `18/18 returned 403`. |
| `SEC-06` | `Viewer` WS: `move`/`mode`/`stop`/`reset` rejected, `estop` accepted & latched | **PASS** | `move: "UNAUTHORIZED"`, `mode: "UNAUTHORIZED"`, `stop: "UNAUTHORIZED"`, `estop: "accepted"`, `reset: "UNAUTHORIZED"`, `estopStillLatched: true`. |
| `SEC-09` | Logs CSV export contains no passwords or `scrypt$` hashes | **PASS** | `status: 200`, `19,382 bytes`, `leaksPw: false`. |
| `SEC-10` | Server rejects camera URL with embedded credentials | **PASS** | `400 {"error":"Camera URL must not include embedded passwords or usernames."}`. |
| `SEC-11` | Real-rover web build (`VITE_SIMULATED=false`) omits default `127.0.0.1:4001` | **PASS** | `realHasSimUrl: false` in built JS bundle (`real-dist`, 13.4 kB smaller). |
| `SEC-GIT-SECRETS` | Git history & tracked files contain no `.env`, `server/data`, `*.db`, `secrets.h`, keys, or credentials | **PASS** | Only `*.env.example` templates are tracked; `server/data` has 0 commits; `passwordHash` hits are only code/docs; `git grep` found only `DUMMY_HASH` and prompt text. |
| `SEC-GH-VISIBILITY` | Confirm GitHub repository `Harsh2042/sentrix42` visibility | **NOT TESTED** | Unauthenticated `GET https://api.github.com/repos/Harsh2042/sentrix42` returned `404 Not Found` (GitHub's response for private or missing repos; earlier user screenshot showed a `Private` badge, but authenticated GitHub settings were not queried). |
| `VERCEL-CLEAN-NO-ROVER` | Fresh tab on `https://sentrix42.vercel.app` makes ZERO requests to any rover/localhost/WS | **PASS** | `loginHasDemo: true`, `localHits: []`, `wsUrls: []`, `totalHttpReqs: 7`, `consoleErrs: []`. |

---

## 3. High Severity (Tests, Build, Modal Wipe, Vercel Demo Mode)

| ID | Check | Result | Proof / Details |
| --- | --- | --- | --- |
| `TEST-CAM` | `pretend-camera` automated tests | **PASS** | `2/2 pass` (`exit 0`, 2.0 s). |
| `TEST-ROVER` | `pretend-rover` automated tests | **PASS** | `3/3 pass` (`exit 0`, 6.5 s). |
| `TEST-SERVER` | `server` automated tests (`safety.test.js`, `camera.test.js`) | **PASS** | `6/6 pass` (`exit 0`, 20.1 s). |
| `TEST-WEB` | `web` automated tests (`smoke.test.js`) | **PASS** | `14/14 pass` (`exit 0`, 0.24 s). |
| `BUILD-WEB` | `web` production builds (`default`, `demo-dist`, `real-dist`) | **PASS** | All 3 Vite builds succeeded (`exit 0`; default `480.83 kB`, `demo-dist` `480.78 kB`, `real-dist` `466.28 kB`). |
| `P0-MODAL-CP-WIPE` | `ChangePasswordModal` preserves typed passwords after 10 s and submits | **PASS** | **Fixed in `1af8b81`.** Live Edge (`FIX1-CP-10S`): waited `10.5 s` — all 3 inputs preserved, submit returned `"Password changed successfully."` (`fix-cp-modal-10s.png`). |
| `REPRO-01-02` | Vercel Demo Logs filters reduce rows & `Export CSV` downloads real CSV | **PASS** | **Fixed in `57fa3d4`.** Live Edge (`FIX4-DEMO-LOGS`): `emergency` filter reduced rows `2 → 0`; `/api/logs/export.csv` returned `200 text/csv; charset=utf-8`; `LogsHistoryPage.jsx` uses fetch+Blob download. |
| `REPRO-03` | Vercel Demo Alerts displays timestamp (not `Unknown`), 5m filter keeps alert, `Ack by` populated | **PASS** | **Fixed in `e86f4f1`.** Live Edge (`FIX5-DEMO-ALERTS`): `Time: 12/27/2026, 3:13:07 PM`, `Alerts & History (1 shown of 1)`, `Ack by: demo_admin`. |
| `REPRO-04` | Vercel Demo Create User succeeds without crashing | **PASS** | **Fixed in `21051d7`.** Live Edge (`FIX6-DEMO-USERS`): `Created Operator account "demo_newuser".` (no password stored in Demo Mode). |
| `REPRO-05` | Vercel Demo Change Password buttons disabled | **PASS** | **Fixed in `21051d7`.** Live Edge (`FIX6-DEMO-USERS`): TopBar & Security buttons both `disabled: true`. |
| `REPRO-06` | Vercel Demo Snapshot disabled when stopped & API returns `409` | **PASS** | **Fixed in `6ea5f11`.** Live Edge (`FIX7-DEMO-SNAP`): `dSnapDis: true`, `/api/camera/snapshot` returned `409` JSON. |
| `REPRO-07` | Vercel Demo validates battery/motor/log settings & guards restart | **PASS** | **Fixed in `97fa94f`.** Live Edge (`FIX8-DEMO-GUARDS`): `bat: 400`, `mot: 400`, `lg: 400`, `rst: 409` while E-Stop latched. |
| `REPRO-07B` | Vercel Demo raises `CAMERA_OFFLINE`/`AI_FAULT`, drops WS on `lostConnection`, blocks direct `/sim` | **PASS** | **Fixed in `97fa94f`.** Live Edge (`FIX8-DEMO-GUARDS`): `dDirectSim: 403`, `alCodes: ["AI_FAULT","CAMERA_OFFLINE","ESTOP_ACTIVE"]`, header switched to `Connection: Reconnecting`. |

---

## 4. Medium Severity (UI/UX, Roles, Viewports, Keyboard)

| ID | Check | Result | Proof / Details |
| --- | --- | --- | --- |
| `UI-SIDEBAR-CLIP` | All 19 sidebar items visible without inner scrollbar at `1280×720` | **FAIL** | **Actual:** `navScrollH: 820`, `navClientH: 599`; 5 items clipped: `["Network","Settings","Security & Users","About","Mission Sessions"]` (`local-overview-1280x720.png`). Same on Vercel Demo. **Expected:** All 19 fit at 720 px height with tighter desktop row height. **Location:** `web/src/components/Sidebar.jsx:120`. |
| `REPRO-09A` | Overview Battery error card avoids printing `null%` | **FAIL** | **Actual:** Rendered `LOW_BATTERY (10.42 V, null%)` (`repro-overview-nullpct.png`). **Expected:** `Unknown` when `soc_pct === null`. **Location:** `web/src/pages/OverviewPage.jsx:515`. |
| `REPRO-09B` | Operating Modes avoids blank/null metadata & exposes Release/Diagnostic | **FAIL** | **Actual:** Monitoring rendered `offline · × @ fps (none)`, `hasRelease: false`, `hasDiagCard: false`. (AI card also interpolates `model_name` when `null` at line 510.) **Expected:** Show `Unavailable` / `AI Not Installed`, add `Release Control` and `Last updated:` label. **Location:** `web/src/pages/OperatingModesPage.jsx:448,510`. |
| `REPRO-10` | Sensor Monitoring uses saved battery low limit instead of hardcoded `11.1 V` | **FAIL** | **Actual:** After saving `Low < 12.9 V · Critical < 12.2 V` on Battery & Power, Sensor Monitoring stayed `OK` and showed `11.1 V`. Top Bar (`App.jsx:140`) also checks only `low_voltage_warning`. **Expected:** Both read `/api/settings/battery`. **Location:** `web/src/pages/SensorMonitoringPage.jsx:310`, `web/src/App.jsx:140`. |
| `REPRO-11` | Robot Control capitalises mode (`Manual`, not `manual`) | **FAIL** | **Actual:** `rcModeLabel: "manual"`. **Expected:** Reuse `formatModeName()` from `web/src/lib/modeLabel.js`. **Location:** `web/src/pages/RobotControlPage.jsx:799`, `web/src/App.jsx:85-93`. |
| `REPRO-12` | Speed presets remain distinct at `maxSpeedLimitPct = 15%` | **FAIL** | **Actual:** `["Slow (10%)","Normal (10%)","Fast (15%)"]` (`uniquePresets: 2`). **Expected:** Deduplicate or scale presets cleanly. **Location:** `web/src/pages/RobotControlPage.jsx:344-351`. |
| `REPRO-13` | Vercel Demo Camera URL override persisted or honestly disabled | **FAIL** | **Actual:** Submitting `http://example.com:9999/cam` printed `"Camera settings saved."` while resetting input to `"demo://browser-canvas"`. **Expected:** Disable URL input in Demo Mode or persist/reject honestly. **Location:** `web/src/lib/demoRuntime.js:830-839`, `web/src/pages/LiveSurveillancePage.jsx:778`. |
| `UI-SETTINGS-IA` | Sidebar `Settings` page matches where settings actually live | **FAIL** | **Actual:** Sidebar `Settings` shows `"Not built yet"` while Battery, Motor, Log, and Camera settings live inside their own pages. **Expected:** Add links/index on `Settings` or consolidate. **Location:** `web/src/pages/PlaceholderPage.jsx`. |
| `UI-STATIC-CHROME` | Desktop sidebar & top bar stay static while `<main>` scrolls | **PASS** | `a1=0, a2=0, h1=0, h2=0`, `mainScrolled: 400`. |
| `UI-LOCAL-19P-1280` | All 19 local pages at `1280×720`: no overflow, E-Stop present, controls labelled | **PASS** | `overflow: []`, `unlabelled: []`, `missingEstop: []`, `leaks: []`. (7 placeholder pages + Live Surveillance footer string `"recording is not built yet"` matched `/Not built yet/i`.) |
| `UI-LOCAL-768` | All 12 active local pages have no horizontal overflow at `768×1024` | **PASS** | `0 overflows`. |
| `UI-LOCAL-360` | All 12 active local pages have no horizontal overflow at `360×740` | **PASS** | `0 overflows` (`local-overview-360.png`). |
| `UI-KBD-FOCUS` | Keyboard `Tab` shows visible focus ring | **PASS** | `outline: "3px solid rgb(35, 93, 220)"` (`outlineWidth: "3px"`). |
| `UI-LOCAL-LOGS` | Local Logs category filter changes rows & CSV export returns `200` | **PASS** | `beforeCount: 39`, `afterCatCount: 0`, `csvFetch: { status: 200, len: 81 }`. |
| `UI-LOCAL-NETTEST` | Local Network connection test returns HTTP & WS results | **PASS** | `Server HTTP API OK 9 ms Reachable (HTTP 200)`, WS pings `Confirmed`. |
| `UI-LOCAL-HEALTH` | Local System Health `Run Diagnostics` populates table | **PASS** | `diagRows: 7`. |
| `UI-LOCAL-CONSOLE` | Zero console errors or uncaught exceptions during local audit | **PASS** | `consoleErrs: []`, `pageErrs: []`. |
| `ROLE-OP` | Local `Operator` UI permissions & confirmation gates | **PASS** | `GET /api/audit → HTTP 403`, `opBatSave: false`, `opLogs: { hasExport: true, hasRetForm: false }`, `opCam: { hasSnap: true, hasAdminSettings: false }`, `restartDisabledInitially: true`, `pulseDisabledInitially: true`. |
| `ROLE-VWR` | Local `Viewer` UI permissions & text labels (not colour-only) | **PASS** | `takeDisabled: true`, `fwdDisabled: true`, `manualDisabled: true`, `estopDisabled: false`, Logs & Camera blocked, `vAlertAck: 0`, Health legend shows explicit text labels (`Healthy`, `Not Installed`, `Unavailable`, `Unknown`, `Fault`). |
| `VERCEL-DEMO-ALL` | All 19 live Vercel pages show `DEMO MODE` banner, no overflow at `1280×720` | **PASS** | `total: 19`, `missingDemo: []`, `overflow1280: []`. |
| `VERCEL-RESPONSIVE` | Live Vercel Overview has no horizontal overflow at `768×1024` & `360×740` | **PASS** | `768px: sw=753, iw=768`; `360px: sw=360, iw=360`. |
| `VERCEL-VIEWER` | Live Vercel Demo `Viewer` shows `DEMO MODE` and disables drive controls | **PASS** | `vVwrDemo: true`, `vVwrFwdDisabled: true`. |

---

## 5. Low Severity (Polish & Minor Gaps)

| ID | Check | Result | Proof / Details |
| --- | --- | --- | --- |
| `LOW-USER-HINT` | Security Create User displays username rules before submit | **FAIL** | **Actual:** Create succeeded (`Created Operator account "test_user_99".`), but label is only `"Username"` with no `3–32 chars` rule hint. **Location:** `web/src/pages/SecurityPage.jsx:295`. |
| `LOW-MODAL-TRAP` | `ChangePasswordModal` & `ResetEmergencyModal` implement Tab focus trap | **FAIL** | **Actual:** `hasKeydownTrap: false` (no `Tab` wrap handler in either modal; full live Tab-exit check was additionally obscured by the 250 ms `onClose` reset bug). **Location:** `web/src/components/ChangePasswordModal.jsx:16-33`, `web/src/components/ResetEmergencyModal.jsx:12-28`. |
| `LOW-COLORS` | Zero hardcoded Tailwind palette colour classes | **FAIL** | **Actual:** `accent-red-700` at `web/src/components/ResetEmergencyModal.jsx:110` and `accent-amber-700` at `web/src/pages/MotorManagementPage.jsx:541`. |
| `LOW-TOPBAR-COMMENTS` | No misleading stale comments in `TopBar.jsx` | **FAIL** | **Actual:** Lines 43 and 138 still say Emergency Stop is turned off / disabled. **Location:** `web/src/components/TopBar.jsx:43,138`. |
| `LOW-MEMO-DEPS` | `RoverConnectionContext` `useMemo` declares all dependencies | **FAIL** | **Actual:** `[snapshot, nowMs]` omits `unreadAlertCount` and `refreshUnreadAlerts` (masked only by 250 ms tick). **Location:** `web/src/context/RoverConnectionContext.jsx:176`. |
| `LOW-IMU-QUESTION` | Missing IMU axes show `Unknown` instead of `?°` | **FAIL** | **Actual:** Template renders `` `R ${imu.roll_deg ?? '?'}° / ...` ``. **Location:** `web/src/pages/SensorMonitoringPage.jsx:660`. |

---

## 6. Not Tested (Hardware & Unrun Interactive Checks)

| ID | Check | Result | Reason |
| --- | --- | --- | --- |
| `HW-01` | Real ESP32 board connection, uptime, restarts, and firmware version | **NOT TESTED** | No physical hardware available. |
| `HW-02` | Physical Emergency Stop button hard-cutting motor power | **NOT TESTED** | No physical hardware available. |
| `HW-03` | Real motor driver PWM output, stall/overcurrent/overtemp faults, and dead-man stop | **NOT TESTED** | No physical hardware available. |
| `HW-04` | Real wheel encoders (RPM, ticks, distance) | **NOT TESTED** | No physical hardware available. |
| `HW-05` | Real ultrasonic, IR edge, and temperature sensors | **NOT TESTED** | No physical hardware available. |
| `HW-06` | Real battery pack voltage, current sensor, fuel gauge, and charging state | **NOT TESTED** | No physical hardware available. |
| `HW-07` | Real camera stream, bitrate, latency, and night mode | **NOT TESTED** | No physical hardware available. |
| `HW-08` | Real AI computer inference, FPS, latency, and detections | **NOT TESTED** | No physical hardware available. |
| `HW-09` | Real GPS receiver fix, satellites, and coordinates | **NOT TESTED** | No physical hardware available. |
| `UI-FS-TOGGLE` | `Live Surveillance` full-screen button enter/exit in visible desktop Edge | **NOT TESTED** | Not interactively exercised in headless mode. |
| `UI-DEMO-OP-FULL` | Full click-through of every control as Demo `Operator` on live Vercel | **NOT TESTED** | Audited Demo `Admin` (all 19 pages + mutations) and Demo `Viewer`; Demo `Operator` not walked end-to-end. |
| `UI-LOCAL-CP-SUBMIT` | Full end-to-end `Change Password` form submit in local Edge UI | **PASS** | **Verified after `1af8b81` (`FIX1-CP-10S`).** Kept all 3 fields for 10.5 s and returned `"Password changed successfully."`. |
| `UI-MODAL-TAB-EXIT` | Observing Tab escape past modal's last button | **NOT TESTED** | Blocked interactively by the 250 ms inline `onClose` reset snapping focus back to the first control (`P0-MODAL-CP-WIPE` / `P0-MODAL-RESET-WIPE`). Source inspection confirmed `hasKeydownTrap: false`. |

---

## 7. Reproduction Status of All 16 Earlier Findings

| # | Earlier Finding | Status | Live Proof |
| --- | --- | --- | --- |
| 1 | Logs `Export CSV` fails in Vercel Demo Mode | **Confirmed** | `GET https://sentrix42.vercel.app/api/logs/export.csv?category=emergency` → `200 text/html; charset=utf-8` (SPA HTML, not CSV); anchor bypasses `fetch` override (`REPRO-01-02`). |
| 2 | Logs filters & search do nothing in Vercel Demo Mode | **Confirmed** | Setting `#lg-cat` to `emergency` left table rows `2 → 2` (`REPRO-01-02`). |
| 3 | Alerts `raisedAt` missing (`Unknown`) & time filter hides alerts (+ missing `ack`/`resolve` user) | **Confirmed** | Rendered `Time: Unknown` (`vercel-alerts-repro.png`); `5m` filter showed `0 shown of 1` (`REPRO-03`). |
| 4 | `POST /api/users` Create User crashes in Demo Mode | **Confirmed** | Submitting form showed `"Create failed"` (`REPRO-04`). |
| 5 | Change Password button stays clickable in Demo Mode → `400` | **Confirmed** | `vCpBtnDisabled: false` (`REPRO-05`). |
| 6 | Demo Snapshot hits 404 when stream stopped | **Confirmed** | Rendered `"Demo endpoint not implemented: /api/camera/snapshot"` (`vercel-surveillance-repro.png`, `REPRO-06`). |
| 7 | Demo Mode missing validation, restart guard, `lostConnection`, and camera/AI alerts | **Confirmed** | Invalid battery/motor/log settings & restart returned `200` (`REPRO-07`); `alertCodes: []`, header stayed `Connected` (`REPRO-07B`). |
| 8 | Sidebar clips items at `1280×720` | **Confirmed** | `navScrollH: 820`, `navClientH: 599`; 5 items clipped: `Network`, `Settings`, `Security & Users`, `About`, `Mission Sessions` (`UI-SIDEBAR-CLIP`). |
| 9 | Null/blank values rendered directly (`null%`, `null×null`, `AI null`) | **Confirmed** | Overview showed `LOW_BATTERY (10.42 V, null%)` (`REPRO-09A`); Operating Modes showed `offline · × @ fps (none)` (`REPRO-09B`). |
| 10 | Saved battery limits ignored on Sensor Monitoring & Top Bar | **Confirmed** | Saved `12.9 V / 12.2 V`, Sensor Monitoring stayed `OK` showing `11.1 V` (`REPRO-10`). |
| 11 | Mode label inconsistencies (`manual`, missing `Release Control`/`diagnostic`/`Last updated`) | **Confirmed** | Robot Control printed `Current: manual`; `hasRelease: false`, `hasDiagCard: false` (`REPRO-11`, `REPRO-09B`). |
| 12 | Duplicate speed presets at low speed cap | **Confirmed** | At `15%`, presets rendered `Slow (10%)`, `Normal (10%)`, `Fast (15%)` (`REPRO-12`). |
| 13 | Demo Camera URL edit silently dropped while showing `"Camera settings saved."` | **Confirmed** | Saved `http://example.com:9999/cam`, message said `"Camera settings saved."`, value snapped to `demo://browser-canvas` (`REPRO-13`). |
| 14 | Sim fault buttons shown to `Viewer` & stale mount-only `fetchSimStatus` | **Confirmed** | `audit_viewer (Viewer)` saw `Camera Lost: OFF`, clicked it, flipped live rover `cameraLost: false → true` (`p0-viewer-sim-fault-triggered.png`, `P0-VWR-SIM-UI`). |
| 15 | Modals lack keyboard focus traps (**plus new P0 discovery**) | **Confirmed** | `hasKeydownTrap: false` (`LOW-MODAL-TRAP`), **and** inline `onClose` in `App.jsx:218,223` + 250 ms `nowMs` tick wipes both modals every 250 ms (`P0-MODAL-RESET-WIPE`, `P0-MODAL-CP-WIPE`). |
| 16 | `Settings` sidebar page is `"Not built yet"` while settings live across pages | **Confirmed** | `Settings` renders placeholder (`UI-SETTINGS-IA`). |
