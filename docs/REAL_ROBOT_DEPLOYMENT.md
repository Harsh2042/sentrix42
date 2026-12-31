# Real Robot Mode — Vercel + Railway + Secure ESP32 Setup Guide

**Status:** Software ready and locally verified against a mock ESP32 WebSocket server. **Physical ESP32 hardware tests are NOT TESTED yet** (no USB COM port / wired motors verified).

## Architecture

```text
Browser (https://sentrix42.vercel.app)
   │  HTTPS REST (credentials: include) + WSS /ws/client
   │  HttpOnly; Secure; SameSite=None; Partitioned session cookie
   ▼
Persistent Node.js Backend on Railway (server/Dockerfile)
   │  Persistent Volume mounted at /data (SQLite logs, users, settings, audit, E-stop latch, snapshots)
   │  ROVER_SIMULATED=false (never reports simulated data as real)
   │  Private VPN / Authenticated Tunnel ONLY — NEVER expose ESP32 directly to the public internet
   ▼
Private Bridge (Tailscale subnet router OR Cloudflare Tunnel + Access Service Token)
   │  Local LAN only
   ▼
ESP32 DevKit (firmware/, ws://<esp32-lan-ip>:4001/ws/rover)
      X-Rover-Token required · single active link · 300 ms lease · E-stop latch
```

## 1. Deploy Backend on Railway (`server/`)

1. Create a new Railway project from your private GitHub repository `Harsh2042/sentrix42`.
2. Set **Root Directory** to `server`. Railway detects [Dockerfile](../server/Dockerfile) and [railway.json](../server/railway.json) (health check: `/health`).
3. **Add a persistent Volume:**
   - Mount path: `/data`
   - Contains: `sentrix-logs.sqlite` (+ WAL files), `users.json`, `settings.json`, `alerts.json`, `mode-history.json`, `audit.jsonl`, `emergency.json`, and `ai-snapshots/`.
4. **Set Railway Environment Variables** (Variables tab — never commit secrets to Git):
   - `HOST=0.0.0.0`
   - `DATA_DIR=/data`
   - `TRUST_PROXY=true`
   - `ROVER_SIMULATED=false`
   - `ROVER_AUTH_TOKEN=<exact-same-32+-char-random-token-as-firmware/include/secrets.h>`
   - `ROVER_URL=<private-tunnel-wss-or-tailscale-ws-url-to-ESP32>` (see Section 2)
   - `ROVER_MAX_SPEED_PCT=<your-tested-safe-limit>` (default `80`)
   - `COOKIE_SECURE=true`
   - `COOKIE_SAMESITE=none`
   - `COOKIE_PARTITIONED=true`
   - `ALLOWED_ORIGINS=https://sentrix42.vercel.app` (exact origin, comma-separated if you add a custom domain)
   - Optional camera (proxied through Railway, never direct from browser):
     `CAMERA_URL=<private-tunnel-https-or-tailscale-http-url-to-camera>`
   - Optional Cloudflare Access Service Token headers (only if using Cloudflare Tunnel + Access):
     `ROVER_TUNNEL_CLIENT_ID=<client-id>`
     `ROVER_TUNNEL_CLIENT_SECRET=<client-secret>`
   - Optional AI detector ingest secret:
     `AI_INGEST_TOKEN=<random-token>`
5. **Create the first Admin account** (no default password exists anywhere):
   - Open Railway service shell (or `railway run` linked to that service) and run:
     ```bash
     npm run setup-admin
     ```
   - Enter your chosen username and hidden password. It writes directly to `/data/users.json`.
   - Use `npm run add-user` for Operator/Viewer accounts and `npm run set-root` only from that terminal if you need to reassign root.

## 2. Connect the ESP32 Securely (Do NOT Port-Forward)

**Never expose port `4001` or the ESP32 directly to the public internet.** Choose one private tunnel option:

### Option A — Cloudflare Tunnel + Access Service Token (recommended for Railway)
1. Install `cloudflared` on a small laptop/Raspberry Pi on the **same Wi-Fi/LAN** as the ESP32.
2. Map a tunnel hostname (e.g. `rover-link.yourdomain.com`) to `http://<esp32-lan-ip>:4001`.
3. Protect that hostname with a **Cloudflare Access Policy** set to **Service Auth** only (no public access). Create a Service Token and copy its ID & Secret into Railway (`ROVER_TUNNEL_CLIENT_ID`, `ROVER_TUNNEL_CLIENT_SECRET`).
4. Set `ROVER_URL=wss://rover-link.yourdomain.com/ws/rover` on Railway.
5. Repeat with a separate hostname and Access policy (or Tailscale) for the camera stream and set `CAMERA_URL=https://rover-cam.yourdomain.com` on Railway.

### Option B — Tailscale Mesh VPN (requires VPN sidecar/router reachable by backend)
1. Run Tailscale on a LAN laptop/Raspberry Pi advertising the ESP32's `/32` route (or running a small authenticated WS proxy on the Tailscale IP).
2. Point the backend host to that private `100.x.y.z` / `*.ts.net` address via WireGuard/Tailscale, keeping all traffic encrypted off the public internet.

## 3. Configure Vercel Frontend (Real Robot Mode)

1. `vercel.json` and `web/vercel.json` no longer force `VITE_DEMO_MODE=true`. Production builds are now **Real Robot Mode**.
2. In **Vercel → Project Settings → Environment Variables** (for **Production**):
   - Add `VITE_API_BASE_URL=https://<your-railway-service>.up.railway.app` (no trailing slash).
   - Optionally add `VITE_SERVER_WS_URL=wss://<your-railway-service>.up.railway.app/ws/client` (auto-derived from `VITE_API_BASE_URL` if omitted).
   - Confirm **`VITE_DEMO_MODE` is NOT set** on Production. (If you want a separate Demo preview later, set `VITE_DEMO_MODE=true` only on a Preview branch.)
   - **NEVER** put `ROVER_AUTH_TOKEN`, `AI_INGEST_TOKEN`, `WIFI_PASSWORD`, tunnel secrets, or user passwords in any `VITE_*` variable — all `VITE_*` values are compiled into public JavaScript.
3. Trigger a redeploy on Vercel so Vite compiles `VITE_API_BASE_URL` into the bundle.

### Browser Third-Party Cookie Tip (Safari / Brave / Firefox ETP)
`https://sentrix42.vercel.app` and `https://<service>.up.railway.app` are different sites. Chrome/Edge support `SameSite=None; Secure; Partitioned`, but strict privacy modes in Safari/Brave may block third-party cookies. If you hit login loops on Safari/Brave, attach subdomains of one domain you own:
- Frontend: `app.yourdomain.com` → Vercel
- Backend: `api.yourdomain.com` → Railway (`COOKIE_SAMESITE=lax`, `ALLOWED_ORIGINS=https://app.yourdomain.com`)

## 4. Hardware Safety & Sign-Off Checklist (Run With Wheels Off Ground First!)

Until **every** row below is verified on the physical ESP32 rover, treat real-robot control as **NOT TESTED**:

1. Flash `firmware/` (`pio run -t upload` with your local gitignored `firmware/include/secrets.h`) and confirm Wi-Fi + `ROVER_AUTH_TOKEN` reject wrong tokens (`401`).
2. Confirm Railway logs show `Rover link state -> connected` and Overview displays **no** `Simulated` badges.
3. Confirm missing sensors (battery, ultrasonic, IR, GPS, encoders) show **`Unavailable`**, never fake `0`.
4. Hold Forward / Reverse / Left / Right for 5 s → LED/motor responds while held and cuts immediately to `0%` on release, tab blur, tab switch, and tab close.
5. Kill the tunnel / Wi-Fi mid-command → ESP32 stops within `300 ms` (`lease_ms`) and drops the dead socket (~4 s heartbeat); Railway automatically reconnects once tunnel returns.
6. Trigger Emergency Stop from the website (as Admin, Operator, and Viewer) → output drops to `0%`, status LED blinks (`GPIO 2`), state stays latched after page reload and reconnect, and only Operator/Admin Reset clears it.
7. Verify real camera feed through `/api/camera/stream` (login required; Viewer denied unless Admin enables it).
8. Record results in `docs/FINAL_TEST.md`.
