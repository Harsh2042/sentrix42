# SENTRIX — Known Limits & Honest Status

This file lists what is **not built**, **not tested yet**, and **simulated** today. Nothing below should be presented as finished hardware capability during a demo.

## 1. Not Built Yet (`3` Items)

| Item | Why It Is Not Built | Brief Required? |
| --- | --- | --- |
| **ESP32 motor/sensor firmware** | First LED-only version (`firmware/`, `v0.1.0-esp32-led`, no motors) compiles cleanly with pinned PlatformIO dependencies (`espressif32 @ 6.10.0`, `ArduinoJson @ 7.2.1`, `WebSockets @ 2.6.1`), but is **NOT TESTED on a physical board**. Motor/sensor code waits for confirmed parts in [parts-list.md](parts-list.md) and [PIN_MAP.md](PIN_MAP.md). | **Yes** — required for real-hardware prototype. |
| **Autonomous navigation & route planning** | Explicitly future scope; turned off in the UI and rejected by the server (`MODE_TRANSITION_DENIED`). | **No** — future scope only. |
| **Remote firmware flashing (OTA upload)** | Excluded on purpose for safety; Device Management only records manual update notes. | **No** — excluded from first prototype. |

## 2. Not Tested Yet (`5` Items)

| Item | What Has Been Checked Instead | Brief Required? |
| --- | --- | --- |
| **Physical emergency stop & real rover driving** | Software E-stop latch, `pointerdown` two-finger stop, reload latch, and `250–500 ms` timeout were tested with `pretend-rover`. | **Yes** — physical cutoff is mandatory on real hardware. |
| **Real ESP32 sensors, encoders, current sensor & GPS** | Data schemas, stale rules (`>= 2 s` / 3 missed updates), missing `updated_at_ms`, and `Not confirmed` labels were tested with simulated readings. | **Yes** for installed sensors; **Conditional** for encoders, current sensor, and GPS. |
| **Real rover camera & AI detection accuracy** | Local webcam server (`ai/webcam_server.py`) and offline `yolo26n.pt` detector ran on laptop only. No accuracy dataset exists yet, so AI accuracy is **`Not measured`**. | **Conditional** on hardware. |
| **Physical iOS / Android phone touch testing** | Tested in Microsoft Edge device emulation at `360–915 px` (portrait & landscape). Real Safari/Chrome phone touch, notch, and keyboard behavior still need a physical phone check. | **Yes** — responsive laptop & mobile support required. |
| **HTTPS / WSS encrypted local deployment** | Local runs use unencrypted HTTP/WebSocket on `127.0.0.1` (`COOKIE_SECURE=false`). Do not expose the local server to the public internet or untrusted shared Wi-Fi without HTTPS/WSS. | **Recommended / deployment-dependent**. |

## 3. Currently Simulated

- **Rover motion, battery, motors, encoders, sensors, GPS & fault switches:** Produced by `pretend-rover/` (`ws://127.0.0.1:4001/ws/rover`) and marked **`Simulated`** throughout the UI.
- **Test video feed (when used):** `pretend-camera/` (`http://127.0.0.1:4002`) outputs moving colour bars stamped `SIMULATED` and the UTC time. *(Use `ai/webcam_server.py` for the real laptop webcam instead.)*
- **Online Vercel link (`https://sentrix42.vercel.app`):** Runs **Demo Mode** completely inside the browser with sample data marked **`DEMO MODE`** and **`Simulated`**. It never connects to a real rover, server, or laptop webcam, and AI frames there are marked example-only.
- **Device inventory details:** Hardware model names and firmware versions stay **`Not confirmed`** until real hardware is fitted.
- **Team credits on About page:** Team name and members currently display **`Not added yet`**.

## 4. Minor Known Software / Test Notes

- **Local HTTP is unencrypted:** Passwords and session cookies are safe only on `localhost` / trusted private LAN until HTTPS/WSS is placed in front of `server/`.
- **Google Maps API key optional (tiles never cached offline):** Map & Navigation (`#/map-navigation`) loads the Maps JavaScript API only when an Admin saves a key in **Device Management → GPS Sources & Google Maps** or `VITE_GOOGLE_MAPS_API_KEY` is set in `web/.env` (never committed, map tiles never cached offline). Because Maps JS keys are visible in the browser by design, restrict the key in Google Cloud Console (**HTTP referrers** + **Maps JavaScript API** only). Missing key, offline, timeout, and `gm_authFailure` all fall back automatically to the interactive plain coordinate grid (`PlainGridMap`). Live Google Maps tile rendering was verified locally (`24` HTTP `200` requests, `0` console errors); real GPS hardware and live external third-party GNSS APIs remain untested.
- **External GPS API tokens:** Stored server-side only in gitignored `server/data/gps-sources.json` (`0o600`), shown masked (`••••xxxx`), excluded from logs/audits/settings backups, and never sent to the browser. External URLs are polled server-side only with strict `http`/`https`, public-IP DNS verification, redirect blocking (`3xx`), and `64 KiB` response limits.
- **AI licence notice:** `yolo26n.pt` (Ultralytics) is **AGPL-3.0**. Check licensing before any closed-source or commercial use.
- **Legacy webcam privacy shutter:** If a laptop camera shutter or OS privacy toggle is closed, `webcam_server.py` may stream a valid static grey frame (`0` errors, `10 fps`) because the driver returns a placeholder image.
- **Compressed video clip recording (requires FFmpeg):** Only 10 s clips are recorded (on AI object detection or manual **Record 10 s Clip**), compressed on the laptop via FFmpeg to H.264 MP4 (`640×480`, `10 FPS`), stored locally under gitignored `server/data/recordings/` with default **2 GB** (`2048 MB`) limit and **7-day** auto-delete (both changeable by Admin). Recording runs separately from rover control and Emergency Stop. Continuous 24/7 recording is intentionally not performed, and static Vercel Demo Mode does not record clips.
- **Legacy `VERIFY_REPORT.md` `3` old FAIL rows:** Historical pre-Git history, `PROTOCOL.md` (kept `messages.md`), and `PARTS.md` (kept `parts-list.md`) remain unchanged and documented in [FINAL_TEST.md](FINAL_TEST.md).

## Related Files

- [FINAL_TEST.md](FINAL_TEST.md) · [VERIFY_REPORT.md](VERIFY_REPORT.md) · [parts-list.md](parts-list.md) · [HANDOVER.md](HANDOVER.md)
