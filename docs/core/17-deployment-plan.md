**Status:** Partly built

# 17 — Deployment Plan

## Today: Local Development / Demo Setup (Built)

The project runs locally on one Windows laptop (or PC) with three Node.js processes — no cloud server or container is required.

1. **Prerequisites:** Node.js `22.5+` (current machine: `v26.13.0`).
2. **Install dependencies:**
   - `npm --prefix pretend-rover install`
   - `npm --prefix server install`
   - `npm --prefix web install`
3. **Create first Admin (first run only; no default password):**
   - `cd server && npm run setup-admin`
4. **Start 3 services:**
   - Terminal 1: `npm --prefix pretend-rover start` (`ws://127.0.0.1:4001/ws/rover`)
   - Terminal 2: `npm --prefix server start` (`http://127.0.0.1:3001`)
   - Terminal 3: `npm --prefix web run dev` (`http://localhost:5173`)
5. **Open:** `http://localhost:5173`

## Switching to Real ESP32 Later (`Planned` / `TBD`)

1. Flash ESP32 firmware implementing [docs/messages.md](../messages.md) (firmware `TBD`).
2. Set `ROVER_URL=ws://<esp32-ip>:<port>/ws/rover` on `server/`.
3. In `web/.env.local`, set `VITE_SIMULATED=false` and leave `VITE_SIM_CONTROL_URL` blank.
4. Build static frontend (`npm --prefix web run build`) and serve behind the local server or reverse proxy (`TBD`).

## Event / Field Demo Deployment (`TBD`)

- Host machine (laptop vs companion computer on rover): `TBD`.
- Local Wi-Fi router vs ESP32 AP mode: `TBD`.
- HTTPS/WSS certificates + `COOKIE_SECURE=true`: `TBD`.
- Do **not** expose `server/` or the ESP32 control port to the public internet.
