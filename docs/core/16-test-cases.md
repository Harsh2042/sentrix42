**Status:** Partly built

# 16 — Test Cases & Latest Results

Results below reflect only tests **actually run** (from `npm test` and [VERIFY_REPORT.md](../VERIFY_REPORT.md), commit `2f81fa0`). Unrun checks are strictly marked **`NOT TESTED`**.

## Automated Safety Suite (`npm test` — 5/5 Passed)

| ID | Test Case | Expected | Result |
| --- | --- | --- | --- |
| AT-01 | Pretend rover standby, monitoring block, speed limit `40` rejects `60`, `300 ms` lease stop, E-stop latch & reset | All enforced directly by rover | PASS |
| AT-02 | `Viewer` cannot take control (`403`) or drive via direct WS (`UNAUTHORIZED`) | Blocked on server | PASS |
| AT-03 | Second operator refused (`409` / `NOT_CONTROLLER`) | Blocked on server | PASS |
| AT-04 | Two tabs sharing **one login**: Tab 2 sees `isOwner=false`, `409` on take, `NOT_CONTROLLER` on move, can E-stop; closing Tab 1 stops rover & releases lock | Only one tab drives | PASS |
| AT-05 | Saved speed limit `40` rejects `60` (`INVALID_RANGE`) and accepts `40`; `300 ms` lease auto-stops | Server & rover enforce | PASS |
| AT-06 | Replay/stale commands (`DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `STALE_COMMAND`) rejected; reconnect does not resend motion | Rejected; speed stays `0` | PASS |
| AT-07 | E-stop stays latched across reconnect; alert `unreadCount` decrements on ack; resolving active `ESTOP_ACTIVE` returns `409` | Latched & synced | PASS |
| AT-08 | CSV export contains UTC header and zero passwords | Password-free CSV | PASS |
| AT-09 | `web/index.html` has zero external font/CDN URLs; `STALE_AFTER_MS = 2000`; singleton WS; no `control.move` replay | All hold | PASS |
| AT-10 | `pretend-camera` valid MJPEG frames (`FF D8…FF D9`), moving diffs, `freeze`, `stop`/`start` | Valid animated MJPEG | PASS |
| AT-11 | Camera proxy `401` logged out, `Viewer` toggle & `403` snapshot, `stale > 2 s`, drive while streaming, camera crash `offline` + drive & E-stop still work | Isolated proxy & RBAC enforced | PASS |

## Strict Microsoft Edge Browser Pass (`16/16` Passed)

| ID | Test Case | Real Proof (`/sim/status` or Scoped DOM) | Result |
| --- | --- | --- | --- |
| BR-01 | Two tabs same login: Tab 1 owns, Tab 2 locked | Tab 1 `"You Have Control"`, Tab 2 `"Locked"` (`another tab`), `fwdDisabled=true`, `takeDisabled=true`, `estopDisabled=false` | PASS |
| BR-02 | Locked Tab 2 presses Emergency Stop | `sim.estopLatched=true`, Tab 1 banner `"Stopped"` | PASS |
| BR-03 | Forward button hold & release | `(0,0) → (50,50,forward) → (0,0)` | PASS |
| BR-04 | Reverse button hold & release | `(0,0) → (-50,-50,backward) → (0,0)` | PASS |
| BR-05 | Left button hold & release | `(0,0) → (25,50,left) → (0,0)` | PASS |
| BR-06 | Right button hold & release | `(0,0) → (50,25,right) → (0,0)` | PASS |
| BR-07 | Virtual joystick drag & release | `(48,48,forward) → (0,0)` | PASS |
| BR-08 | Keyboard `ArrowUp` hold & release | `(50,50,forward) → (0,0)` | PASS |
| BR-09 | Hidden tab (`visibilitychange`) while holding | `(50,50) → (0,0)` | PASS |
| BR-10 | `window.blur` while holding | `(50,50) → (0,0)` | PASS |
| BR-11 | Close driving tab while Tab 2 watches | `(50,50) → (0,0)` and Tab 2 becomes `"Unclaimed"`, `takeDisabled=false` | PASS |
| BR-12 | E-stop latched after reload **before** reset + move rejected | Banner `"Stopped"`, `Mode:Emergency`, `fwdLocked=true`, WS `ESTOP_ACTIVE`, `(0,0)` | PASS |
| BR-13 | Unconfirmed E-stop (rover dropped `12 s`) | Banner `"Not confirmed. Use the physical stop."` | PASS |
| BR-14 | Motor fault warning (`overcurrent`) | `MOTOR FAULT ALERT` + `Left Motor` `<section>` shows `overcurrent` | PASS |
| BR-15 | Low/critical battery warning | `10.37 V`, `ERROR | Critical Battery Voltage` banner | PASS |
| BR-16 | AI Computer card toggles to `Not Installed` & back | `aria-label`: `AI Computer: Healthy` → `AI Computer: Not Installed` → `AI Computer: Healthy` | PASS |

## Earlier Edge Browser Checks (Passed)

- Wrong password shows error & keeps app hidden (`01-login-wrongpw.png`); `Tab` visits `login-username → login-password → submit`.
- Overview `360 px` fits (`360/360`, `estopRight=344`); 19 sidebar links; `Live Surveillance` verified in Phase 17 (recording waits for final camera choice).
- Link drop marks cards `STALE` after `2 s` and reconnects (`05-stale-drop.png`); Network ping checks OK (`06-network.png`).
- Broken ultrasonic renders distinct `Invalid` box (`07-sensors-broken.png`).
- Alerts ack keeps `ACKNOWLEDGED (NOT FIXED)` and TopBar bell `4 → 3` persists across `F5` (`15-alerts.png`).
- Logs show `SIMULATED` on header + `82/137` rover rows (`16-logs.png`).
- `Viewer` blocked on Logs, disabled on Control, E-Stop enabled (`17-viewer.png`).

## Not Tested Yet (`NOT TESTED`)

- All **9 real-hardware checks** (ESP32 protocol, `ROVER_URL`, physical E-stop, real link-loss stop, real Wi-Fi, real sensors, real battery/current/charging, real motors/encoders, real ESP32 firmware/diagnostics).
- **13 browser UI sub-items:** live `topConfidence: null` on Overview; `360 px` `Robot Control` & drawer post-`3f601e8`; authenticated `Tab` sweep; `Viewer` on Motor/Battery pages; transient `"Stop sent"` banner; `ArrowDown`/`ArrowLeft`/`ArrowRight`/`Space` in Edge; mode history table & rejected transition UI; `Sim Weak Signal` UI; `disconnected`/`unavailable`/`stale` sensor cards & UI fault click; `Not fitted`/no-fuel-gauge battery UI; `Encoders: Not fitted` & pulse test button on Motors; Alerts `Resolve` / filter-pinning / sound & notice toggles; Logs filter/search/retention/CSV link click.
