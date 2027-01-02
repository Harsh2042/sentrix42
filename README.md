# SENTRIX (sentrix 2)

Web control, telemetry, safety, and diagnostics console for the SENTRIX rover, built with React/Vite/Tailwind (`web/`), a Node.js backend (`server/`), and a local simulator (`pretend-rover/`).

> **Simulation notice:** No physical rover hardware is connected yet. Readings from `pretend-rover/` are explicitly marked **Simulated** throughout the interface.
>
> **Security notice:** Local HTTP/WebSocket traffic (`http://localhost:5173` / `http://127.0.0.1:3001`) is **not encrypted**. Do not expose the local server directly to the public internet or untrusted shared Wi-Fi without HTTPS/WSS (`COOKIE_SECURE=true`).

## Prerequisites

- **Node.js 22.5+** (the server uses the built-in `node:sqlite` module and Node's built-in test runner `node --test`).
- **npm** (included with Node.js).

## Project Layout

- `web/` — React 18, Vite 6, and Tailwind CSS v4 frontend (port `5173`).
- `server/` — Node.js HTTP + WebSocket bridge, authentication/RBAC, safety locks, alerts, and SQLite logger (port `3001`).
- `pretend-rover/` — Simulated rover speaking the WebSocket protocol plus HTTP fault-injection endpoints (port `4001`).
- `pretend-camera/` — Simulated MJPEG camera server running completely separately from rover control (port `4002`; zero external dependencies).
- `ai/` — Separate Python AI service (Phase 18): laptop webcam MJPEG server (`webcam_server.py`, port `4003`), one-time offline model downloader (`download_model.py`), and object detector (`detector.py`, `yolo26n.pt` / AGPL-3.0, observations only).
- `docs/` — Canonical project documents:
  - [`docs/messages.md`](docs/messages.md) — Web app / server / rover message agreement (commands, telemetry, error codes, safety rules).
  - [`docs/parts-list.md`](docs/parts-list.md) — Rover hardware parts list.
  - [`docs/SENTRIX_Software_Project_Brief.pdf`](docs/SENTRIX_Software_Project_Brief.pdf) — Software project brief.
  - [`docs/VERIFY_REPORT.md`](docs/VERIFY_REPORT.md) — Verification report covering Phases 1–22, Settings, Security & Users, and About.
  - [`docs/FINAL_TEST.md`](docs/FINAL_TEST.md) — Final acceptance test report against the brief PDF Section 8 checklist.
  - [`docs/HANDOVER.md`](docs/HANDOVER.md) — Master handover index linking every guide and reference file.

*(The `firmware/` folder now holds the v0.1 LED-only Arduino/PlatformIO scaffold — no motors wired yet, not compiled or board-tested.)*

## 1. Install Dependencies

Install packages in each sub-project:

```bash
npm --prefix pretend-rover install
npm --prefix server install
npm --prefix web install
```

Optional environment templates are provided in `server/.env.example` and `web/.env.example`. Never commit real `.env` files or `server/data/`.

To enable live **Google Maps** on **Map & Navigation** (`#/map-navigation`), copy `web/.env.example` to `web/.env` and set `VITE_GOOGLE_MAPS_API_KEY=<your-restricted-key>` (restrict it by HTTP referrer in Google Cloud Console and limit it to the Maps JavaScript API). If unset, offline, or rejected, the page falls back automatically to the interactive plain coordinate grid without saving map tiles offline.

## 2. Create the First Admin User

There is **no default password**. Before signing in for the first time, create an Admin account with the interactive setup command:

```bash
cd server
npm run setup-admin
```

- Passwords are stored as `scrypt` hashes inside `server/data/users.json`.
- Root privileges are decided strictly by the local `isRoot: true` flag — never by a fixed username and never writable through the website or API. To add additional accounts locally (hidden password entry), run `cd server && npm run add-user`. To assign or transfer the single root Admin account locally without touching any password, run `cd server && npm run set-root`.
- `server/data/` holds runtime state (`users.json`, `emergency-state.json`, `mode-history.json`, `settings.json`, `alerts.json`, `audit.jsonl`, `sentrix-logs.sqlite` for logs/missions/analytics/devices, and `ai-snapshots/`) and is excluded from Git via `.gitignore`. Set `DATA_DIR=<path>` to isolate temporary test data.

## 3. Run the Application

Start the three services in separate terminals from the repository root:

**Terminal 1 — Pretend Rover (`ws://127.0.0.1:4001/ws/rover`)**

```bash
npm --prefix pretend-rover start
```

**Terminal 2 — Backend Server (`http://127.0.0.1:3001`)**

```bash
npm --prefix server start
```

**Terminal 3 — Web App (`http://localhost:5173`)**

```bash
npm --prefix web run dev
```

**Terminal 4 (optional) — Pretend Camera (`http://127.0.0.1:4002`)**

```bash
npm --prefix pretend-camera start
```

Set `CAMERA_URL=http://127.0.0.1:4002` when starting `server/` (PowerShell: `$env:CAMERA_URL="http://127.0.0.1:4002"; npm --prefix server start`; bash: `CAMERA_URL=http://127.0.0.1:4002 npm --prefix server start`), or enter it in **Live Surveillance → Admin Camera Settings**. Camera address is never hardcoded in code.

**Video Clips & Compression (`#/video-clips`):** Install FFmpeg (`winget install --id Gyan.FFmpeg -e`) on the server laptop to enable clip recording. Continuous video is never saved — only 10 s clips triggered by AI object detection or the manual **Record 10 s Clip** button, compressed to H.264 MP4 (`640×480`, `10 FPS`). Clips are stored locally under gitignored `server/data/recordings/` (default **2 GB** / `2048 MB` storage limit and **7-day** auto-delete, both editable by Admin) and require signed-in allowed roles to play or download. Recording and AI failures never affect driving or Emergency Stop.

Open `http://localhost:5173` in your browser and sign in with the Admin user you created. Vite proxies `/api` and `/ws/client` to `http://127.0.0.1:3001` so `HttpOnly; SameSite=Strict` session cookies work on the same origin.

### Switching to a Real ESP32 Later

The rover WebSocket endpoint is controlled by one environment setting on the server:

```env
ROVER_URL=ws://<esp32-ip>:<port>/ws/rover
ROVER_AUTH_TOKEN=<same-random-token-as-firmware-secrets.h>
ROVER_SIMULATED=false
```

`ROVER_SIMULATED` on the server is the **single setting** controlling SQLite `is_simulated`, `/api/sim/*` fault buttons (automatically disabled when `false`), and every **`Simulated`** badge in the web UI. *(There is no separate `VITE_SIMULATED` override.)*

## 4. Build the Frontend

```bash
npm --prefix web run build
```

## 5. Run Automated Tests

From the repository root:

```bash
npm test
```

This runs four suites sequentially:

1. `pretend-camera/test/camera.test.js` — valid baseline MJPEG frames, frame motion, snapshot, `freeze`, and `stop`/`start`.
2. `pretend-rover/test/rover.test.js` — standby start, monitoring mode block, speed limit enforcement (limit `40` rejects `60`), `250–500 ms` motion lease (`300 ms` default) auto-stop, telemetry cadences, `/sim/*` browser-origin refusal, and emergency stop latch/reset.
3. `server/test/` (10 files: `safety.test.js`, `camera.test.js`, `ai.test.js`, `missions.test.js`, `analytics.test.js`, `schema-contract.test.js`, `devices.test.js`, `rbac-root.test.js`, `settings.test.js`, and `security-sessions.test.js`) — end-to-end safety (RBAC/Viewer cannot drive, single-tab driver lock, 6-mode matrix, speed limit, `300 ms` default stop, no command replay after reconnect, persistent E-stop latch, Admin-only `/api/sim/*`, `ROVER_SIMULATED=false` bypass, alert bell count sync, SQLite/CSV logs), camera proxy isolation, AI token isolation & offline safety, Mission Sessions, Analytics & Reports, canonical `docs/messages.md` schema contract, Device Management, flag-based `isRoot` vs teammate Admin RBAC, Settings (`250–500 ms` stop timeout, movement lock, backup/restore, safe restart preserving E-stop), and Security & Users (active sessions, root-only Admin sign-out, idle sign-out stopping rover, drive-hold protection, password-free access history).
4. `web/test/smoke.test.js` — offline font/CDN check, `2000 ms` stale floor & 3-missed-update cadence rules, missing `updated_at_ms` handling, singleton WebSocket export, legacy `idle` → `Standby` display, no auto-replay of `control.move` on reconnect, stable modals/effects, `pointerdown` E-stop/Stop, mobile safety rules, Demo Mode guards, and checks for `AiIntelligencePage`, `MissionSessionsPage`, `AnalyticsReportsPage`, `DeviceManagementPage`, `MapNavigationPage`, `SettingsPage`, `SecurityPage`, and `AboutPage`.

## 6. Run AI Object Detection (Optional — Phase 18)

The AI detector runs separately in Python so it can never block or command the rover.

### Prerequisites

- **Python 3.10+** (verified on Python `3.14.10`).
- **Node server configured with `AI_INGEST_TOKEN`** (random secret in `server/.env` and `ai/.env`; no default secret). That token can **only** call `POST /api/ai/ingest`.

### One-Time Setup & Offline Model Download

```powershell
python -m venv --system-site-packages ai/.venv
ai\.venv\Scripts\python.exe -m pip install -r ai/requirements.txt
ai\.venv\Scripts\python.exe ai/download_model.py
```

`download_model.py` downloads `yolo26n.pt` (~5.3 MB) once into `ai/models/` (excluded from Git). Runtime inference sets `YOLO_OFFLINE=true` and works without internet.

- **Model licence:** `yolo26n.pt` (Ultralytics `8.4.262`) is licensed under **AGPL-3.0** (academic, educational, personal, or AGPL-3.0 open-source use; closed-source commercial use requires an Ultralytics Enterprise License).
- **Accuracy:** **Not measured** (no project evaluation dataset yet).
- **Privacy:** No face recognition. Snapshots stay local under `server/data/ai-snapshots/` and are excluded from Git.

### Start Webcam Stream & Detector

**Terminal A — Laptop Webcam MJPEG Server (`http://127.0.0.1:4003`)**

```powershell
ai\.venv\Scripts\python.exe ai/webcam_server.py
```

*(To switch to a real ESP32-CAM or IP camera later, stop `webcam_server.py` and change only `CAMERA_URL`.)*

**Terminal B — Object Detector**

```powershell
$env:CAMERA_URL="http://127.0.0.1:4003"
$env:SERVER_URL="http://127.0.0.1:3001"
$env:AI_INGEST_TOKEN="<same-random-token-as-server>"
ai\.venv\Scripts\python.exe ai/detector.py
```

### Run Python AI Tests

```powershell
ai\.venv\Scripts\python.exe -m pytest ai/test_ai.py -v
```

## 7. Troubleshooting

### Wrong folder
- Run `npm --prefix pretend-rover start`, `npm --prefix server start`, `npm --prefix web run dev`, and `npm test` from the **repository root** (`sentrix 2/`).
- If you run `cd server` first, use `npm run setup-admin`, `npm run add-user`, `npm run set-root`, or `npm start` without `--prefix server`.
- **Error `Cannot find module 'src/setup-admin.js'`:** you ran a server command from the wrong folder; change into `server/` or use `npm --prefix server`.

### Port already in use (`EADDRINUSE`)
Check which process is using a SENTRIX port (`3001` server, `4001` pretend rover, `4002` pretend camera, `4003` webcam, `5173` web app) and stop it:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3001,4001,4002,4003,5173 -ErrorAction SilentlyContinue |
  Select-Object LocalPort, OwningProcess
Stop-Process -Id <PID> -Force
```

*(Stop old copies before starting a fresh one. Never run two copies of `server/` against the same `server/data/` folder.)*

### Webcam errors (`ai/webcam_server.py`)
- **`cap_msmf ... Error: -1072875772` or no frames:** Close other apps using the webcam (Teams, Zoom, Camera app). `webcam_server.py` automatically falls back from `MSMF` to `cv2.CAP_DSHOW` on Windows and prints one short warning per outage instead of spamming logs.
- **Grey / flat static picture on the AI page:** Check if the laptop's **physical privacy shutter** or camera-off function key is closed, and verify **Windows Settings → Privacy & security → Camera** allows desktop apps.
- **`Another copy is already running`:** Stop the old `webcam_server.py` process first (only one copy can own the webcam).
- **`HTTP 403` when opening `http://127.0.0.1:4003` in a browser:** Expected by design. `webcam_server.py` blocks direct browser access so video only flows through the logged-in server at `http://localhost:5173`.
- **Camera offline for > 2 s:** Open **Live Surveillance** or **AI Intelligence** — status shows `Offline`/`Stale`. Rover driving and Emergency Stop keep working normally.

### Forgotten password
- There is **no default password**, and passwords are stored only as `scrypt` hashes inside `server/data/users.json` (they cannot be read back).
- **If another Admin can sign in:** Open **Security & Users** to reset the password (only the single root Admin account can reset another Admin's password).
- **If you are locked out of the root Admin account:** Stop the server, back up or delete `server/data/users.json`, and run `cd server` then `npm run setup-admin` to create a new root Admin account. *(Delete only `users.json` — keep `sentrix-logs.sqlite`, `settings.json`, and other data files.)*
- To move the root Admin flag to an existing local Admin account without changing any password, run `cd server` then `npm run set-root`.
