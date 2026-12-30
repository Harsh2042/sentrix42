# SENTRIX — Demo Guide (5-Minute Runbook)

## 1. Before You Start (Check 2 Things)

1. Run commands from the **repository root** (`sentrix 2/`).
2. Make sure old copies are stopped first so ports `3001`, `4001`, `4002`, `4003`, and `5173` are free:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3001,4001,4002,4003,5173 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
```

## 2. How to Start Everything

### Fastest Way (Double-Click Scripts on Windows)

- **Start:** Double-click **`start-demo.bat`** in the project folder (`sentrix 2/`). It stops old copies, checks that packages, the AI model, and your Admin account exist, starts pretend rover, real laptop webcam, backend server, web app, and AI detector (never pretend camera), and opens `http://localhost:5173` automatically. *(Works with spaces in the folder name.)*
- **Stop:** Double-click **`stop-demo.bat`** when finished. It stops all services and releases the webcam and ports.

### Manual PowerShell Way (Optional)

#### Option A — Full Local Demo (Pretend Rover + Real Laptop Webcam + AI)

Open **5 separate PowerShell windows** in `sentrix 2/`:

- **Window 1 — Pretend Rover (`ws://127.0.0.1:4001/ws/rover`)**
  ```powershell
  npm --prefix pretend-rover start
  ```
- **Window 2 — Real Webcam Server (`http://127.0.0.1:4003`)** *(open camera privacy shutter first!)*
  ```powershell
  ai\.venv\Scripts\python.exe ai/webcam_server.py
  ```
- **Window 3 — Backend Server (`http://127.0.0.1:3001`)** *(replace placeholder with your own random token)*
  ```powershell
  $env:CAMERA_URL = "http://127.0.0.1:4003"
  $env:AI_INGEST_TOKEN = "<your-random-token>"
  npm --prefix server start
  ```
- **Window 4 — Web App (`http://localhost:5173`)**
  ```powershell
  npm --prefix web run dev
  ```
- **Window 5 — AI Object Detector** *(use the exact same token as Window 3)*
  ```powershell
  $env:CAMERA_URL = "http://127.0.0.1:4003"
  $env:SERVER_URL = "http://127.0.0.1:3001"
  $env:AI_INGEST_TOKEN = "<your-random-token>"
  ai\.venv\Scripts\python.exe ai/detector.py
  ```

### Option B — Simple Local Demo (No Webcam / No AI)

Start **Window 1** (`pretend-rover`), **Window 4** (`web`), plus:

- **Pretend Camera (`http://127.0.0.1:4002`)**
  ```powershell
  npm --prefix pretend-camera start
  ```
- **Server pointing to pretend camera**
  ```powershell
  $env:CAMERA_URL = "http://127.0.0.1:4002"
  npm --prefix server start
  ```

### Option C — No-Server Backup (Browser Demo Mode)

Open **`https://sentrix42.vercel.app`** on a laptop or phone. It uses simulated browser data marked **`DEMO MODE`** and needs no local server or rover.

Open **`http://localhost:5173`** (for Options A or B) and sign in with your local account.

---

## 3. Five-Minute Demo Order

| Time | Page | What to Show & Say |
| --- | --- | --- |
| **0:00–0:45** | **Overview** (`#/overview`) | Say clearly: *"This runs against a simulated rover today — every pretend reading is marked `Simulated`."* Point out `Standby` startup, connection status, battery/Wi-Fi/motor cards, quick links, and last-updated times. |
| **0:45–2:00** | **Robot Control** (`#/robot-control`) | Click **Take Control**, switch `Standby → Manual`, hold **Forward** briefly and release to show stop-on-release. Mention the `250–500 ms` lease (`300 ms` default), single-tab lock, and speed limit. |
| **2:00–2:45** | **Emergency Stop** (top bar) | Press the red **Emergency Stop** (works on any page, even with two fingers). Show it locks in `Emergency` and stays latched after refreshing the page. Use **Reset Emergency** with confirmation to return safely to `Standby`. |
| **2:45–3:45** | **Live Surveillance** & **AI Intelligence** | Show the camera feed (`Offline`/`Stale` if paused), then AI observations (`detected`, never `intruder`/`threat`, accuracy **`Not measured`**). Emphasize AI cannot move the rover. |
| **3:45–4:30** | **Monitoring & Records** | Briefly click **Sensor Monitoring**, **Alerts**, **Mission Sessions**, **Logs & History** (CSV export), and **Analytics & Reports**. Mention real hardware models are still **`Not confirmed`**. |
| **4:30–5:00** | **Security & Users** & **About** | Show role separation (`Admin`, `Operator`, `Viewer`), active sessions, local HTTP notice, and **About** (`TECHEXPO 2027`, honest `Tested with pretend rover` / `Not tested yet` / `Not built` labels). |

---

## 4. What to Do If Something Fails Live

| Failure | What Happens | Recovery Step |
| --- | --- | --- |
| **Camera crashes or freezes** | Driving & Emergency Stop **keep working**. Camera shows `Offline`/`Stale`. | Keep going with Robot Control! When ready, restart Window 2 (`webcam_server.py`) or switch to `pretend-camera` (`http://127.0.0.1:4002`). |
| **Grey static webcam image** | Laptop privacy shutter or OS Camera setting is blocking the sensor. | Open the shutter or check Windows Camera Privacy. If still stuck, explain the shutter and switch to Option B (`pretend-camera`). |
| **AI detector stops** | Driving, E-stop, and camera keep working. AI card shows `Offline`. | Restart Window 5 (`detector.py`) using the same `AI_INGEST_TOKEN` as Window 3. Confirm `ai/models/yolo26n.pt` exists (no internet needed at runtime). |
| **Backend server crashes** | Web app shows `Disconnected` / `Reconnecting`. Rover auto-stops on link loss. | Restart Window 3 (`server`). Refresh page once it reconnects — Emergency Stop state is saved in `server/data/` and old movement commands are never replayed. |
| **Laptop has a full outage** | Localhost unreachable. | Open **`https://sentrix42.vercel.app`** on any phone or backup laptop and clearly explain it is the offline-safe **Demo Mode** preview. |

## 5. Stop Everything After the Demo

Double-click **`stop-demo.bat`** in the project folder, or run this in PowerShell:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3001,4001,4002,4003,5173 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -match "detector\.py|webcam_server\.py" -and $_.Name -match "python" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
```

> **Config note (hardware switchover):** `ROVER_SIMULATED` on the server is now the single source of truth for SQLite `is_simulated`, `/api/sim/*` fault buttons, and all UI **`Simulated`** badges (no separate `VITE_SIMULATED` override). Set `ROVER_URL`, `ROVER_AUTH_TOKEN`, and `ROVER_SIMULATED=false` on `server/` when connecting a real ESP32.

## Related Files

- [HANDOVER.md](HANDOVER.md) · [KNOWN_LIMITS.md](KNOWN_LIMITS.md) · [ROUTES.md](ROUTES.md) · [README.md](../README.md)
