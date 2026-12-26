# SENTRIX (Sentrix 2) — Strict Verification Report (Phases 1–16)

> **Updated:** 2026-12-26 (after Fixes 1–8, `360 px` TopBar fix `3f601e8`, per-tab control lock fix `7d9e1e4`, `/sim/status` outputs `15dcaef`, held-movement fix `0ff9495`, and strict Microsoft Edge pass `16/16`)  
> **Previous baseline:** 30 PASS / 14 FAIL / 31 NOT TESTED (75 checks) at commit `fc2e17f`  
> **Hardware:** None connected (**all 9 real-hardware checks remain `NOT TESTED`, never `PASS`**).  
> **Browser testing:** Executed in **Microsoft Edge (`Edg/159.0.4402.78`)** via native Chrome DevTools Protocol (`http://127.0.0.1:9222`) against isolated temporary stacks (disposable `DATA_DIR`, now deleted; zero settings files changed; zero patches/extensions installed). Every assertion in the strict pass (`strict-verify.mjs`) read real numbers from `pretend-rover`'s `/sim/status` or scoped card elements — no always-present page text could pass a check.  
> **Honesty rule:** Any UI sub-item or state that was not actually exercised in Edge is broken out as its own **`NOT TESTED`** row below rather than bundled into a `PASS`.

---

## Required Documents & Phase List Notes

| Document / Item | Status | Proof |
| --- | --- | --- |
| `docs/SENTRIX_Software_Project_Brief.pdf` | **PRESENT** | Copied per user approval (`73549 bytes`) from `..\sentrix42\sentrix\docs\SENTRIX_Software_Project_Brief.pdf`. |
| `docs/messages.md` | **PRESENT (canonical)** | Kept per user instruction (no duplicate `docs/PROTOCOL.md`). |
| `docs/parts-list.md` | **PRESENT (canonical)** | Kept per user instruction (no duplicate `docs/PARTS.md`). |
| `README.md` | **PRESENT** | Added in `80eb398`. |
| `.gitignore` / `.git` | **PRESENT** | Initialized at `fc2e17f`; excludes `node_modules/`, `dist/`, `.env*` (`!.env.example`), `secrets.h`, `server/data/`, `*.db`, `*.sqlite*`. |
| `ai/` and `firmware/` directories | **OMITTED (intentional)** | Not added per user instruction until those phases begin. |

---

## First Check

| Check | Result | Proof |
| --- | --- | --- |
| Build and syntax checks pass with no errors | PASS | `web` `npm run build` exited `0` (`dist/assets/index-WA0kfK5A.js 417.46 kB`); `node --check server/src/index.js` and `node --check pretend-rover/src/index.js` exited `0`. |
| Automated test suite (`npm test`) exists and runs | PASS | `npm test` passed 5/5: `pretend-rover/test/rover.test.js` (1/1), `server/test/safety.test.js` (2/2 including two-tab same-login test), `web/test/smoke.test.js` (2/2). |
| `git log --oneline` shows one commit per phase | FAIL | Historical only: no `.git` existed before baseline commit `fc2e17f`, and no fake/backdated commits were created. Every fix from `fc2e17f` onward has its own commit. |
| No passwords, keys, or `.env` files inside Git | PASS | `.gitignore` protects `server/data/`, `.env`, `*.sqlite*`, `secrets.h`. `git ls-files` scan returned 0 matching files; `server/data/users.json` uses `scrypt$` hashes only. |
| Missing data shows `"Unknown"` / `"Unavailable"`, never `0` or made up | PASS | Fixed in `07c78fe`: removed `?? 0` fallbacks in `OverviewPage.jsx`, `RobotControlPage.jsx`, `wsManager.js`, `SystemHealthPage.jsx`, and `server/src/index.js` (`POST /api/system/restart` rejects missing/stale telemetry with `409`). Aligned `Unknown` vs `Unavailable` per Brief §6.4. Real `0` (stopped rover) stays `0%`. |
| Live `topConfidence: null` rendered in Overview UI | NOT TESTED | Guarded in code (`07c78fe`), but no `topConfidence: null` payload was injected during Edge verification. |
| Pretend data is clearly marked `"Simulated"` | PASS | Fixed in `891fc26` and confirmed in Edge (`02-overview-desktop.png`: 15 badges; `clean-10-system-health.png`: all 5 simulated hardware cards badged, real `Server` unlabeled; `16-logs.png`: header + 82/137 simulated rover rows). |

---

## Phase 1 — Setup

| Check | Result | Proof |
| --- | --- | --- |
| App starts (backend + pretend rover + Vite dev server) | PASS | Live daemons restarted on latest code (`pretend-rover` `4001`, `server` `3001`, `web` `5173`). |
| Fonts work without internet | PASS | Edge network capture recorded `EXTERNAL_REQUESTS: []`; `web/test/smoke.test.js` confirmed zero external font URLs in `web/index.html`. |
| Colours are in one file | PASS | Fixed in `437e022`: `HARDCODED_COLOUR_HITS=0` in `web/src/**/*.{js,jsx}`; tokens in `web/src/index.css`; Edge computed styles match (`estopBg=oklch(0.505 0.213 27.518)`, `sidebarBg=rgb(15, 23, 42)`). |
| `README.md` explains how to run | PASS | Added in `80eb398`. |
| Browser render of start page | PASS | Rendered cleanly in Edge (`01-login-wrongpw.png`, `02-overview-desktop.png`), `CONSOLE_ERRORS: []`, `PAGE_EXCEPTIONS: []`. |

---

## Phase 2 — Messages

| Check | Result | Proof |
| --- | --- | --- |
| `docs/PROTOCOL.md` exists | FAIL | Superseded per user instruction: project keeps canonical `docs/messages.md` without duplicates. |
| `docs/PARTS.md` exists | FAIL | Superseded per user instruction: project keeps canonical `docs/parts-list.md` without duplicates. |
| Code uses same message names and fields as `docs/messages.md` | PASS | All 7 commands and 8 telemetry types match `server/src/protocol.js` and `pretend-rover/src/protocol.js`; `docs/messages.md` documents `INVALID_RANGE` above saved speed limit (`61ed45c`). |
| Protocol matches real ESP32 hardware firmware | NOT TESTED | No real ESP32 or `firmware/` directory exists. |

---

## Phase 3 — Layout

| Check | Result | Proof |
| --- | --- | --- |
| Side menu with 19 links renders on desktop | PASS | Edge verified `nav=19` links inside `#sidebar-nav nav a`; `Live Surveillance` renders `"Not built yet"`. |
| Mobile drawer toggle opens/closes at `360 px` and `Robot Control` fits at `360 px` post-fix | NOT TESTED | `ov360` passed post-`3f601e8`, but `rc360` and opening the drawer were not re-run after `3f601e8`. |
| Status bar (robot name, connection, mode, battery, user) | PASS | Verified in Edge (`02-overview-desktop.png`). |
| Top bar alert count matches server persisted unread count | PASS | Fixed in `6cfd62a`; verified in Edge (`15-alerts.png`): `4 → 3` on Acknowledge, stayed `3` after `F5`. |
| Emergency stop button present on every authenticated page | PASS | Verified across working/placeholder/Viewer pages (`02-overview-desktop.png`, `14-estop.png`, `17-viewer.png`) and absent on `LoginView`. |
| Overview works at `360 px` mobile width | PASS | Fixed in `3f601e8`; Edge verified `ov360=360/360`, `estopRight=344` (`03-mobile-360-overview.png`). |
| Loading and error screens visible and readable | PASS | Verified `OFFLINE`/`STALE` (`05-stale-drop.png`), `EMPTY / Not built yet` (`14-estop.png`), `Invalid` sensor (`07-sensors-broken.png`). |
| Keyboard `Tab` reaches login form controls with visible focus | PASS | Edge real `Tab` verified `["login-username","login-password","submit"]` with visible outline (`01-login-wrongpw.png`). |
| Keyboard `Tab` sweep across authenticated shell (sidebar, TopBar, controls) | NOT TESTED | Not stepped through in Edge. |

---

## Phase 4 — Pretend Rover & Shared Connection

| Check | Result | Proof |
| --- | --- | --- |
| One shared WebSocket manager singleton used across app | PASS | `web/src/lib/wsManager.js` (`web/test/smoke.test.js`). |
| All 7 periodic telemetry streams arrive in strict `seq` order | PASS | Verified in `server/test/safety.test.js` and live Edge (`02-overview-desktop.png`). |
| Old / replayed / stale commands are rejected and never executed again | PASS | Verified in `server/test/safety.test.js` (`DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `STALE_COMMAND`) and `web/test/smoke.test.js`. |
| UI displays `connecting`, `connected`, `disconnected`, `reconnecting` | PASS | Edge R1 drop/reconnect (`05-stale-drop.png`: `Connected` → `Server → Rover: Reconnecting` → `Connected`). |
| UI visually marks old data `Stale` after 2 seconds | PASS | Edge R1 (`05-stale-drop.png`: `Mode: Standby (Stale)`, `Battery: 78% (Stale)`, amber `STALE` cards `2.7 s` after drop). |
| Real ESP32 connection via `ROVER_URL` | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 5 — Login & Roles

| Check | Result | Proof |
| --- | --- | --- |
| HTTP endpoints and WS upgrade blocked without login (`401`) | PASS | Verified in `server/test/safety.test.js` and Edge (`hasSidebar=false`). |
| Wrong password fails (`401`) | PASS | Edge (`01-login-wrongpw.png`: `ERROR Sign-in failed / Invalid username or password.`). |
| Stored passwords are hashed (no plaintext) | PASS | `server/src/auth.js` (`scryptSync` + `timingSafeEqual`); `server/data/users.json` uses `scrypt$` only. |
| Cookies use `HttpOnly` and `SameSite=Strict` | PASS | `server/src/auth.js:445–446,457–458`. |
| Admin, Operator, Viewer have different server-enforced rights (HTTP) | PASS | Verified in `server/test/safety.test.js`. |
| Viewer cannot drive even by sending WS messages directly | PASS | `WS_ROLE_PERMISSIONS` checked on server (`server/test/safety.test.js`). |
| Login, logout, `Change Password` modal open/close, and Viewer RBAC on Logs/Control/E-Stop | PASS | Edge verified (`cpModal=true`, `17-viewer.png`: Logs blocked, Control disabled, E-Stop enabled, logout returns to Login). |
| Viewer opening Motor Management & Battery & Power settings pages in browser | NOT TESTED | Not opened as Viewer in Edge (server returns `403`, tested in `safety.test.js`). |

---

## Phase 6 — Emergency Stop

| Check | Result | Proof |
| --- | --- | --- |
| Any logged-in role (`Viewer`) or locked second tab can trigger `control.estop` | PASS | Verified in `server/test/safety.test.js` (Viewer + locked Tab 2) and strict Edge pass (`sim.estopLatched=true`, `tab1Banner="Stopped"`). |
| Stays locked after reload BEFORE reset; movement rejected (`ESTOP_ACTIVE`) | PASS | Strict Edge pass (`strict-estop-after-reload.png`): banner `[role="alert"] p === "Stopped"`, `Mode:Emergency`, `fwdLocked=true`, direct WS `control.move` rejected with `ESTOP_ACTIVE`, `/sim/status` `(L=0,R=0)`. |
| Nothing restarts/moves by itself after reset | PASS | Strict Edge pass + `server/test/safety.test.js`: reset returns `Standby` (`standby`); motion stays `(0, 0)`. |
| `"Not confirmed. Use the physical stop."` appears when rover does not answer | PASS | Strict Edge pass (`strict-estop-unconfirmed.png`): dropped rover `12 s`, clicked E-Stop, `[role="alert"] p === "Not confirmed. Use the physical stop."`. |
| Transient `"Stop sent"` text captured before confirmation | NOT TESTED | Rover confirmed faster than screenshot interval. |
| Physical hardware emergency stop switch cuts motor power | NOT TESTED | No real hardware available. |

---

## Phase 7 — Robot Control

| Check | Result | Proof |
| --- | --- | --- |
| Two operators (`admin_v` vs `op_v`) cannot both drive | PASS | Verified in `server/test/safety.test.js` (`409` + `NOT_CONTROLLER`) and Edge (`12-control-two-windows-opv.png`). |
| Two tabs with the **same login**: only one tab may drive; other tab watches & can press E-Stop | PASS | Fixed in `7d9e1e4` (in-memory per-tab `tabId`). Verified in `server/test/safety.test.js` (failed before fix, passes after) and strict Edge pass (`strict-two-tabs-same-login.png`: Tab 1 `"You Have Control"`, Tab 2 `"Locked"`, `"another tab"`, `fwdDisabled=true`, `takeDisabled=true`, `estopDisabled=false`, Tab 2 E-Stop latched rover). |
| Driving controls disabled in `Standby`; speed slider & `Fast` preset capped at saved limit `40` | PASS | Edge (`clean-13-control.png`: `sliderMax=40`, `fastVal=40`, `fwdDisabledStandby=true`). |
| `Forward`, `Reverse`, `Left`, `Right` buttons move while held & return `0` on release (real `/sim/status`) | PASS | Fixed held-stop bug in `0ff9495`. Strict Edge pass: Forward `(0,0) → (50,50,forward) → (0,0)`, Reverse `(0,0) → (-50,-50,backward) → (0,0)`, Left `(0,0) → (25,50,left) → (0,0)`, Right `(0,0) → (50,25,right) → (0,0)`. |
| Virtual joystick drag moves while held & returns `0` on release (real `/sim/status`) | PASS | Strict Edge pass: `(48,48,forward) → (0,0)`. |
| Keyboard `ArrowUp` hold/release moves & returns `0` (real `/sim/status`) | PASS | Strict Edge pass: `(50,50,forward) → (0,0)`. |
| Keyboard `ArrowDown`, `ArrowLeft`, `ArrowRight`, and `Space` stop in browser | NOT TESTED | Only `ArrowUp` was dispatched in the strict Edge pass. |
| Stops while holding on hidden tab (`visibilitychange`), `window.blur`, and driving tab close (real `/sim/status`) | PASS | Strict Edge pass: hidden tab `(50,50) → (0,0)`; `window.blur` `(50,50) → (0,0)`; driving tab close `(50,50) → (0,0)` AND unlocked Tab 2 (`"Unclaimed"`, `takeDisabled=false`). |
| Pretend rover stops if no `control.move` arrives within `300 ms` | PASS | `pretend-rover/test/rover.test.js` and `server/test/safety.test.js`. |
| Pretend rover stops on WebSocket close / lost connection | PASS | `pretend-rover/src/index.js` (`stopMotion('link_loss')`) + `task-861` SQLite log (`2 ms`). |
| Real rover motor stop on hardware link loss | NOT TESTED | No real hardware available. |

---

## Phase 8 — Operating Modes

| Check | Result | Proof |
| --- | --- | --- |
| Starts in Standby (`standby`) | PASS | `rover.test.js`, `safety.test.js`, and Edge initial login. |
| Moves only in `manual` (and `assisted`), blocked in `monitoring` and `autonomous` | PASS | `rover.test.js` and `safety.test.js`. |
| `Operating Modes` UI switches to `Monitoring` and marks `Autonomous` `FUTURE · OFF` (disabled) | PASS | Edge (`clean-11-modes.png`: `monBtn=true`, `Mode: Monitoring (Sim)`, `autoDisabled=true`). |
| Mode change history table & rejected mode-change reason UI | NOT TESTED | API exists (`server/src/modeHistory.js`), but UI history table & rejection banner were not exercised in Edge. |

---

## Phase 9 — Overview

| Check | Result | Proof |
| --- | --- | --- |
| Connection, mode, uptime, summary cards, quick links, charts in browser | PASS | Edge (`02-overview-desktop.png`: `ONLINE`, 5 quick links, 15 `SIMULATED` badges, 3 SVG charts). |
| Missing `topConfidence` does not fall back to `0` (code fix) | PASS | Fixed in `07c78fe` (`OverviewPage.jsx` prints `(confidence Unknown)`). |

---

## Phase 10 — Network

| Check | Result | Proof |
| --- | --- | --- |
| No Wi-Fi passwords/tokens shown; Network view + `Test Connection` ping results | PASS | Edge (`06-network.png`: `Wi-Fi Mode: Unavailable`, `IP Address: Unavailable`, 3 `OK` ping checks `14/11/11 ms`, reconnect steps, no password). |
| `Sim Weak Signal` warning UI state | NOT TESTED | Button visible (`06-network.png`), not toggled in Edge. |
| Real ESP32 Wi-Fi AP/router mode, IP, and RSSI | NOT TESTED | No real ESP32 hardware available. |

---

## Phase 11 — Sensor Monitoring

| Check | Result | Proof |
| --- | --- | --- |
| Healthy OK cards, IR event list, charts, and distinct broken `Invalid` sensor card | PASS | Edge (`07-sensors-broken.png`: red `Invalid` Ultrasonic beside `OK (Clear)` IR sensor, 3 charts). |
| `disconnected`, `unavailable`, and `stale` sensor card styles & UI fault toggle click | NOT TESTED | Fault injected via `/sim/faults` API; only `OK` and `Invalid` states verified visually. |
| Real ultrasonic, IR, temperature, IMU, and GPS sensors | NOT TESTED | No real hardware available. |

---

## Phase 12 — Battery & Power

| Check | Result | Proof |
| --- | --- | --- |
| Default voltage/SoC/current/power, `Not reported by hardware`, 3 charts, never-guessed notes | PASS | Edge (`clean-08-battery.png`: `12.57 V`, `78%`, `0.85 A / 10.68 W`, 3 charts). |
| Low/critical battery warning appears with real low voltage | PASS | Strict Edge pass (`strict-low-battery.png`): `10.37–10.41 V`, TopBar `Battery: 12% · 10.48V Low`, red `ERROR Critical Battery Voltage` banner. |
| `Not fitted` (no current sensor) and `Unavailable` (no fuel gauge) UI states | NOT TESTED | Not toggled in Edge. |
| Real battery voltage, current sensor, fuel gauge, and charging hardware | NOT TESTED | No real hardware available. |

---

## Phase 13 — Motor Management

| Check | Result | Proof |
| --- | --- | --- |
| Saved motor speed limit (`40`) enforced on server & rover (`INVALID_RANGE` on `60`) and caps slider | PASS | `61ed45c`, `rover.test.js`, `safety.test.js`, and Edge (`clean-13-control.png`: `max=40`). |
| Left/right `Output Percent`, driver state, RPM only with encoders, PWM never called speed/RPM | PASS | Edge (`clean-09-motors.png`). |
| Motor fault warning appears (`overcurrent`) | PASS | Strict Edge pass (`strict-motor-fault.png`): `MOTOR FAULT ALERT: Channel left reported fault: overcurrent.` + red `ERROR Left Motor` section with `Fault Signal: overcurrent`. |
| `Encoders: Not fitted` (hidden RPM) and wheels-off-the-ground pulse test button | NOT TESTED | Not toggled in Edge. |
| Real motors, motor driver, faults, 6-motor hardware, and encoders | NOT TESTED | No real hardware available. |

---

## Phase 14 — System Health

| Check | Result | Proof |
| --- | --- | --- |
| Safe restart endpoint works only when stopped (blocked for `Viewer` / missing telemetry) | PASS | `07c78fe`, `safety.test.js`, and Edge (`Restart Count: 1` in `clean-10-system-health.png`). |
| Per-part status, firmware, uptime, restarts, and diagnostics table with timestamps | PASS | Edge (`clean-10-system-health.png`: `diagRows=7`). |
| Individual simulated part cards labeled `Simulated` (`Server` unlabeled) | PASS | `891fc26` + Edge (`clean-10-system-health.png`). |
| AI Computer card itself changes to `"Not Installed"` and back | PASS | Strict Edge pass (`strict-ai-not-installed.png`): `aria-label` changed `AI Computer: Healthy` → `AI Computer: Not Installed` (`NOT INSTALLED` badge, `HARDWARE_UNAVAILABLE`) → `AI Computer: Healthy`. |
| Real ESP32 firmware, uptime, restarts, temperature, and diagnostics | NOT TESTED | No real hardware available. |

---

## Phase 15 — Alerts & Notifications

| Check | Result | Proof |
| --- | --- | --- |
| Acknowledge keeps alert distinct (`acknowledged`, not fixed); TopBar bell syncs & persists on `F5` | PASS | `safety.test.js` + Edge (`15-alerts.png`: `ACKNOWLEDGED (NOT FIXED)`, bell `4 → 3` persisting after `F5`). |
| Cannot resolve active `ESTOP_ACTIVE` while Emergency is latched (`409`) | PASS | `safety.test.js`. |
| Clicking `Resolve`, verifying filters cannot hide critical alerts, and sound/browser notice toggles | NOT TESTED | Not exercised in Edge UI. |

---

## Phase 16 — Logs & History

| Check | Result | Proof |
| --- | --- | --- |
| SQLite records all categories in ISO-8601 UTC with formula-safe, password-free CSV export | PASS | `safety.test.js` + Edge CSV `fetch` (`200`, `timestamp_utc`, `hasPw=false`). |
| Simulated log rows labeled `Simulated` in UI | PASS | `891fc26` + Edge (`16-logs.png`: header + `82/137` simulated rover rows). |
| Using filter dropdowns, search box, retention form, and clicking `Export CSV` link in browser | NOT TESTED | CSV verified via `fetch()` in Edge; filter/search/retention controls not clicked in Edge. |

---

## Summary Totals

Totals are counted strictly from every table row in **First Check** and **Phases 1–16** (verified programmatically via regex; excludes *Required Documents*):

- **PASS:** 63
- **FAIL:** 3 *(0 safety/code bugs — historical Git + superseded doc names)*
- **NOT TESTED:** 22 *(9 real-hardware checks + 13 specific browser UI sub-items not exercised)*
- **Total checks:** 88

### Remaining 3 FAIL Rows

1. **GIT (Historical) — First Check:** No per-phase commit history existed before baseline commit `fc2e17f`. No fake or backdated commits were created.
2. **DOCS (Superseded) — Phase 2:** `docs/PROTOCOL.md` intentionally not created — user instructed keeping `docs/messages.md` with no duplicates.
3. **DOCS (Superseded) — Phase 2:** `docs/PARTS.md` intentionally not created — user instructed keeping `docs/parts-list.md` with no duplicates.
