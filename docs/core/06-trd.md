**Status:** Partly built

# 06 — Technical Requirements Document (TRD)

## Real Technology Stack (Verified from `package.json`)

| Layer | Technology | Notes |
| --- | --- | --- |
| Frontend (`web/`) | React `^18.3.1`, Vite `^6.0.0`, Tailwind CSS `^4.0.0` (`@tailwindcss/vite`), `lucide-react` `^0.469.0` | JavaScript/JSX (no TypeScript) |
| Backend (`server/`) | Node.js `v26.13.0` (ES Modules, `node:sqlite`, `node:crypto`, `node:http`), `ws` `^8.18.0` | Requires Node.js 22.5+ |
| Simulator (`pretend-rover/`) | Node.js (ES Modules), `ws` `^8.18.0` | Replaces real ESP32 during development |
| Testing | Node built-in test runner (`node --test`) | `npm test` at root runs all 3 suites |
| Version control | Git (`.git` initialized at `fc2e17f`) | `.gitignore` blocks secrets, `server/data/`, `node_modules/`, `dist/` |
| Rover firmware (`firmware/`) | Planned (ESP32 Arduino / ESP-IDF `TBD`) | Folder not created yet |
| AI processor (`ai/`) | Planned (`TBD`, brief suggests Python + OpenCV) | Folder not created yet |

## Technical Requirements & Current Status

- **Single shared WebSocket:** One `wsManager` singleton in `web/src/lib/wsManager.js`. — *Built.*
- **Message contract:** Envelope version `"1.0"`, max `4096` bytes, strict `seq` order, UTC `timestamp`, `request_id` on commands, zero passwords in messages. — *Built (server + pretend-rover + web).*
- **Freshness threshold:** Telemetry marked `Stale` after `2000 ms` (`STALE_AFTER_MS = 2000`). — *Built.*
- **Dead-man motion lease:** Default `300 ms` (hard max `500 ms`), renewed every `100 ms` while held. — *Built.*
- **Single-tab ownership:** In-memory per-tab `tabId` + session `tokenHash`. — *Built (`7d9e1e4`).*
- **Single rover address setting:** `ROVER_URL` env var on `server/` so real ESP32 replaces `pretend-rover/` with no code changes. — *Built.*
- **Offline operation:** Zero external font/CDN URLs. Local Wi-Fi prototype works without public internet. — *Built.*
- **Same-origin proxy:** Vite proxies `/api` and `/ws/client` to `http://127.0.0.1:3001` so `HttpOnly; SameSite=Strict` cookies work seamlessly. — *Built.*
- **TLS / HTTPS / WSS:** Not enabled locally (`COOKIE_SECURE=false` default). Required before real multi-user network deployment: `TBD`.
- **Performance targets (CPU, RAM, max concurrent clients, video bitrate):** `TBD`.
