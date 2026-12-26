# SENTRIX (sentrix 2)

Web control, telemetry, safety, and diagnostics console for the SENTRIX rover, built with React/Vite/Tailwind (`web/`), a Node.js backend (`server/`), and a local simulator (`pretend-rover/`).

> **Simulation notice:** No physical rover hardware is connected yet. Readings from `pretend-rover/` are explicitly marked **Simulated** throughout the interface.

## Prerequisites

- **Node.js 22.5+** (the server uses the built-in `node:sqlite` module and Node's built-in test runner `node --test`).
- **npm** (included with Node.js).

## Project Layout

- `web/` — React 18, Vite 6, and Tailwind CSS v4 frontend (port `5173`).
- `server/` — Node.js HTTP + WebSocket bridge, authentication/RBAC, safety locks, alerts, and SQLite logger (port `3001`).
- `pretend-rover/` — Simulated rover speaking the WebSocket protocol plus HTTP fault-injection endpoints (port `4001`).
- `docs/` — Canonical project documents:
  - [`docs/messages.md`](docs/messages.md) — Web app / server / rover message agreement (commands, telemetry, error codes, safety rules).
  - [`docs/parts-list.md`](docs/parts-list.md) — Rover hardware parts list.
  - [`docs/SENTRIX_Software_Project_Brief.pdf`](docs/SENTRIX_Software_Project_Brief.pdf) — Software project brief.
  - [`docs/VERIFY_REPORT.md`](docs/VERIFY_REPORT.md) — Verification report for Phases 1–16.

*(Folders for `ai/` and `firmware/` are intentionally omitted until those phases begin.)*

## 1. Install Dependencies

Install packages in each sub-project:

```bash
npm --prefix pretend-rover install
npm --prefix server install
npm --prefix web install
```

Optional environment templates are provided in `server/.env.example` and `web/.env.example`. Never commit real `.env` files or `server/data/`.

## 2. Create the First Admin User

There is **no default password**. Before signing in for the first time, create an Admin account with the interactive setup command:

```bash
cd server
npm run setup-admin
```

- Passwords are stored as `scrypt` hashes inside `server/data/users.json`.
- `server/data/` holds runtime state (`users.json`, `emergency-state.json`, `mode-history.json`, `settings.json`, `alerts.json`, `audit.jsonl`, and `sentrix-logs.sqlite`) and is excluded from Git via `.gitignore`.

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

Open `http://localhost:5173` in your browser and sign in with the Admin user you created. Vite proxies `/api` and `/ws/client` to `http://127.0.0.1:3001` so `HttpOnly; SameSite=Strict` session cookies work on the same origin.

### Switching to a Real ESP32 Later

The rover WebSocket endpoint is controlled by one environment setting on the server:

```env
ROVER_URL=ws://<esp32-ip>:<port>/ws/rover
```

When using real hardware, set `VITE_SIMULATED=false` and leave `VITE_SIM_CONTROL_URL` blank in `web/.env.local`.

## 4. Build the Frontend

```bash
npm --prefix web run build
```

## 5. Run Automated Tests

From the repository root:

```bash
npm test
```

This runs three suites sequentially:

1. `pretend-rover/test/rover.test.js` — standby start, monitoring mode block, speed limit enforcement (limit `40` rejects `60`), `300 ms` motion lease auto-stop, and emergency stop latch/reset.
2. `server/test/safety.test.js` — full end-to-end safety check using an isolated temporary `DATA_DIR` and ephemeral ports (RBAC/Viewer cannot drive, second driver refused, standby/monitoring blocks, speed limit enforcement, `300 ms` stop, no command replay after reconnect, persistent emergency latch, alert bell unread count sync, and password-free SQLite/CSV logs).
3. `web/test/smoke.test.js` — offline font/CDN check, `2000 ms` stale threshold, singleton WebSocket export, and no auto-replay of `control.move` on reconnect.
