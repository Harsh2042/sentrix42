# SENTRIX 2 — Strict Audit Report

- **Date:** 2026-12-27
- **Audited commit:** `647fe86` (`Keep desktop sidebar and top bar static while main content scrolls`)
- **Live deployment audited:** `https://sentrix42.vercel.app`
- **Method:** Isolated temporary data directories and ports (`4401–4411`, `3401–3411`, `5473–5483`, soak on `4501/4502/3501`). Real `server/data/` was not touched. No app code was modified during this audit.
- **Evidence note:** Earlier reports were not trusted. Every `PASS`/`FAIL` below comes from fresh test runs, real API/WebSocket calls, live Microsoft Edge CDP checks, or a fresh 10-minute soak test. Items needing physical hardware (or not directly exercised) are marked `NOT TESTED`.
- **Screenshots:** Saved outside the repo in `<appDataDir>/brain/4aa2547e-d4ee-4b26-8b56-d52a27b5aa4f/scratch/strict-audit/shots/`.

---

## Totals Summary

| Category | PASS | FAIL | NOT TESTED | Total |
| --- | ---: | ---: | ---: | ---: |
| 1. Safety | 29 | 3 | 0 | 32 |
| 2. Security | 11 | 4 | 1 | 16 |
| 3. High (Tests, Build, Demo Mode, Modal Wipe) | 5 | 8 | 0 | 13 |
| 4. Medium (UI/UX, Roles, Viewports, Keyboard) | 14 | 8 | 0 | 22 |
| 5. Low (Polish & Minor Gaps) | 0 | 6 | 0 | 6 |
| 6. Hardware & Unrun Checks | 0 | 0 | 13 | 13 |
| **TOTAL** | **59** | **29** | **14** | **102** |

> **Top 3 critical findings found live in Edge during this audit:**
> 1. **SAFETY — `ResetEmergencyModal` wipes itself every 250 ms (`P0-MODAL-RESET-WIPE`, `SAFE-ESTOP-RESET`, `SAFE-ESTOP-ADMIN`):** `App.jsx:223` passes an inline `onClose` arrow function while `RoverConnectionContext.jsx:73` ticks `nowMs` every 250 ms. `ResetEmergencyModal.jsx:12-28` re-runs its reset `useEffect` on every tick, unchecking the confirmation checkbox, clearing the reason, and disabling `"Confirm Reset to Standby"`.
> 2. **HIGH — `ChangePasswordModal` wipes itself every 250 ms (`P0-MODAL-CP-WIPE`):** Exact same inline `onClose` cause at `App.jsx:218` + `ChangePasswordModal.jsx:16-33`. Typed passwords vanish within 600 ms.
> 3. **SECURITY — `Viewer` can mutate live pretend rover faults via UI & unauthenticated `/sim/*` (`SEC-07`, `P0-VWR-SIM-UI`):** `pretend-rover/src/index.js:929-1155` has zero auth/role checks and allows the app origin via CORS. In Edge, `audit_viewer (Viewer)` clicked `Camera Lost: OFF` on Alerts and flipped the rover's live `faults.cameraLost` from `false` to `true`.

---

## 1. Safety

| ID | Check | Result | Proof / Details |
| --- | --- | --- | --- |
| `P0-MODAL-RESET-WIPE` | `ResetEmergencyModal` keeps confirmation checkbox & reason after 600 ms | **FAIL** | **Steps:** Press E-Stop as Admin, click `Reset Emergency`, type `"Area clear verified"`, tick checkbox, wait 600 ms. **Actual:** `checked: false`, `reason: ""`, `submitDisabled: true` (`p0-reset-modal-wiped.png`). **Expected:** Checkbox and reason stay until submit/close. **Location:** `web/src/App.jsx:223`, `web/src/components/ResetEmergencyModal.jsx:12-28`, triggered by 250 ms tick in `web/src/context/RoverConnectionContext.jsx:73`. |
| `SAFE-ESTOP-RESET` | Operator Reset Emergency confirms via checkbox & returns rover to Standby `(0, 0)` | **FAIL** | **Steps:** E-Stop as `audit_op`, open modal, tick checkbox, wait 200 ms, submit. **Actual:** `submitDisabledAfter: true`, `simAfterReset: { estop: true, mode: "manual", l: 0 }`. **Expected:** Submit stays enabled and resets to `standby`. **Location:** Same root cause (`App.jsx:223`, `ResetEmergencyModal.jsx:12-28`). |
| `SAFE-ESTOP-ADMIN` | Admin triggers E-Stop and resets to Standby | **FAIL** | **Steps:** Trigger E-Stop as `audit_admin`, open Reset modal, tick checkbox, wait 150 ms, submit. **Actual:** `latched: true`, `after: "manual"` (reset blocked by 250 ms wipe). **Expected:** Returns to `standby`. **Location:** Same root cause (`App.jsx:223`, `ResetEmergencyModal.jsx:12-28`). |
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
| `SEC-07` | `pretend-rover /sim/*` rejects unauthenticated / Viewer-origin callers | **FAIL** | **Steps:** Call `GET /sim/status`, `POST /sim/faults`, `POST /sim/limits` on `127.0.0.1:4401` with `Origin: http://127.0.0.1:5473` and NO cookie. **Actual:** All returned HTTP `200` with `Access-Control-Allow-Origin: http://127.0.0.1:5473`. **Expected:** Require auth/role or block browser CORS mutating calls. **Location:** `pretend-rover/src/index.js:900-1155`. |
| `P0-VWR-SIM-UI` | `Viewer` cannot see or click fault buttons on Alerts to mutate rover | **FAIL** | **Steps:** Log in as `audit_viewer (Viewer)` against stack with matching `VITE_SIM_CONTROL_URL=http://127.0.0.1:4401`, open Alerts, click `Camera Lost: OFF`. **Actual:** Button rendered and clicked; live rover `faults.cameraLost` changed `false → true` (`p0-viewer-sim-fault-triggered.png`). **Expected:** Fault buttons hidden for `Viewer` and gated behind authenticated simulator/Admin API. **Location:** `web/src/pages/AlertsPage.jsx` (and same pattern on Overview/Battery/Motors/Network/Sensors/RobotControl/SystemHealth) + `pretend-rover/src/index.js:929-1155`. |
| `SEC-08` | `pretend-camera` direct port `/snapshot` requires auth | **FAIL** | **Steps:** `GET http://127.0.0.1:4402/snapshot` with no cookie. **Actual:** HTTP `200` (`11,226 bytes image/jpeg`). Bound to loopback `127.0.0.1`, but any local user/process bypasses the server's `viewerAllowed` check. **Expected:** Note/protect or keep loopback-only inside container/firewall for production. **Location:** `pretend-camera/src/index.js:116-135`. |
| `SEC-SERVER-SIM-CALLS` | Server skips `/sim/*` HTTP calls when talking to real rover | **FAIL** | **Actual:** `server/src/index.js:143` (`/sim/limits`) and `server/src/index.js:1727` (`/sim/restart`) always derive HTTP URLs from `ROVER_URL` and send unauthenticated POSTs to `/sim/*` (caught on error). **Expected:** Guard behind explicit simulator flag or separate config when deploying with real ESP32 hardware. **Location:** `server/src/index.js:139-154`, `server/src/index.js:1723-1750`. |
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
| `TEST-CAM` | `pretend-camera` automated tests | **PASS** | `1/1 pass` (`exit 0`, 1.5 s). |
| `TEST-ROVER` | `pretend-rover` automated tests | **PASS** | `2/2 pass` (`exit 0`, 6.2 s). |
| `TEST-SERVER` | `server` automated tests (`safety.test.js`, `camera.test.js`) | **PASS** | `4/4 pass` (`exit 0`, 15.0 s). |
| `TEST-WEB` | `web` automated tests (`smoke.test.js`) | **PASS** | `7/7 pass` (`exit 0`, 0.24 s). |
| `BUILD-WEB` | `web` production build (`npm --prefix web run build`) | **PASS** | `vite build` succeeded (`exit 0`, `dist/assets/index-Cp8pjNPy.js 473.22 kB`, 7.06 s). |
| `P0-MODAL-CP-WIPE` | `ChangePasswordModal` preserves typed password after 600 ms | **FAIL** | **Steps:** Click key icon, type `"TestSecretValue!"` in `#cp-current`, wait 600 ms. **Actual:** `cpValImmediately: "TestSecretValue!"`, `cpValAfter600ms: ""`. **Expected:** Value preserved. **Location:** `web/src/App.jsx:218`, `web/src/components/ChangePasswordModal.jsx:16-33`. |
| `REPRO-01-02` | Vercel Demo Logs filters reduce rows & `Export CSV` downloads real CSV | **FAIL** | **Steps:** On `https://sentrix42.vercel.app/#/logs-history`, filter category = `emergency`; fetch `/api/logs/export.csv?category=emergency`. **Actual:** Rows stayed `2 → 2`; server returned `200 text/html; charset=utf-8` (SPA HTML, not CSV) because `<a href>` bypasses `window.fetch` override. **Expected:** Filtered rows + CSV Blob download. **Location:** `web/src/pages/LogsHistoryPage.jsx:222`, `web/src/lib/demoRuntime.js:867-875`. |
| `REPRO-03` | Vercel Demo Alerts displays timestamp (not `Unknown`) & 5m filter keeps alert | **FAIL** | **Steps:** Trigger E-Stop on Vercel Demo, open Alerts, select `Last 5 min`. **Actual:** Rendered `Time: Unknown` (`vercel-alerts-repro.png`) and `Alerts & History (0 shown of 1)`. Also omits `acknowledgedBy`/`resolvedBy`. **Expected:** Real timestamp (`raisedAt`) and alert retained in 5m window. **Location:** `web/src/lib/demoRuntime.js:256`, `web/src/pages/AlertsPage.jsx:265,342-347`. |
| `REPRO-04` | Vercel Demo Create User succeeds without crashing | **FAIL** | **Steps:** As Demo Admin on Security & Users, submit Create User. **Actual:** `"Create failed"` (`demoRuntime.js` returns `{ users: [...] }` on `POST /api/users`, causing `TypeError` reading `data.user.role`). **Expected:** Create demo user or return explicit disabled message. **Location:** `web/src/lib/demoRuntime.js:777`, `web/src/pages/SecurityPage.jsx:108`. |
| `REPRO-05` | Vercel Demo Change Password button disabled or works | **FAIL** | **Steps:** As Demo Admin, inspect/click Change Password button. **Actual:** `vCpBtnDisabled: false` (clickable even though `/api/auth/change-password` always returns HTTP `400`). **Expected:** Disabled with note in Demo Mode. **Location:** `web/src/lib/demoRuntime.js:776`, `web/src/components/TopBar.jsx:153`, `web/src/pages/SecurityPage.jsx:178`. |
| `REPRO-06` | Vercel Demo Snapshot when stream stopped avoids 404 | **FAIL** | **Steps:** On Live Surveillance (Vercel Demo), click `Stop`, then `Snapshot`. **Actual:** Renders `"Demo endpoint not implemented: /api/camera/snapshot"` (`vercel-surveillance-repro.png`). **Expected:** Snapshot disabled when stopped or handled in demoRuntime. **Location:** `web/src/pages/LiveSurveillancePage.jsx:263-285,615`, `web/src/lib/demoRuntime.js`. |
| `REPRO-07` | Vercel Demo validates battery/motor/log settings & restart guard | **FAIL** | **Steps:** POST `{ lowVoltageV: 9, criticalVoltageV: 12 }` to `/api/settings/battery`, `{ maxSpeedLimitPct: 150, calibrationFactor: -1 }` to `/api/settings/motors`, `{ retentionDays: -5 }` to `/api/settings/logs`, and POST `/api/system/restart` on Vercel Demo. **Actual:** All four returned HTTP `200` and saved invalid values. **Expected:** HTTP `400` validation errors and stopped-only restart guard. **Location:** `web/src/lib/demoRuntime.js:805-829,877`. |
| `REPRO-07B` | Vercel Demo raises `CAMERA_OFFLINE`/`AI_FAULT` & shows Disconnected on `lostConnection` | **FAIL** | **Steps:** POST `cameraLost: true, aiFailed: true`, then `lostConnection: true` to Demo `/sim/faults`, wait 2.6 s. **Actual:** `alertCodes: []`; header stayed `Connection: Connected`. **Expected:** Alerts raised and WS transitions to Disconnected/Reconnecting. **Location:** `web/src/lib/demoRuntime.js:538-540`. |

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
| `UI-LOCAL-CP-SUBMIT` | Full end-to-end `Change Password` form submit in local Edge UI | **NOT TESTED** | Blocked interactively by `P0-MODAL-CP-WIPE` (inputs cleared every 250 ms). |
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
