**Status:** Built

# Role-Based Access Control (RBAC)

All permissions below are enforced on the **server** (`server/src/auth.js` and `server/src/index.js`), never only in React.

## Roles

- `Admin`: Full access to users, audit log, settings, retention, logs, control, emergency stop/reset, and monitoring.
- `Operator`: Can take control, drive, switch modes, trigger/reset emergency stop, acknowledge/resolve alerts, edit motor limits/calibration, trigger safe restart, view/export logs.
- `Viewer`: Read-only monitoring plus **Emergency Stop** trigger (`control.estop`) for safety.

## HTTP Permission Matrix

| Endpoint / Action | Admin | Operator | Viewer | Unauthenticated |
| --- | :---: | :---: | :---: | :---: |
| `GET /health`, `GET /api/auth/status`, `POST /api/auth/login` | Yes | Yes | Yes | Yes |
| `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/change-password` | Yes | Yes | Yes | `401` |
| `GET /api/users`, `POST /api/users`, `GET /api/audit` | Yes | `403` | `403` | `401` |
| `GET /api/control/status`, `GET /api/emergency/status`, `GET /api/modes/history` | Yes | Yes | Yes | `401` |
| `POST /api/control/take`, `POST /api/control/release` | Yes (1 tab) | Yes (1 tab) | `403` | `401` |
| `GET /api/alerts` | Yes | Yes | Yes | `401` |
| `POST /api/alerts/:id/ack`, `POST /api/alerts/:id/resolve` | Yes | Yes | `403` | `401` |
| `GET /api/settings/battery` | Yes | Yes | Yes | `401` |
| `POST /api/settings/battery` | Yes | `403` | `403` | `401` |
| `GET /api/settings/motors` | Yes | Yes | Yes | `401` |
| `POST /api/settings/motors` | Yes | Yes | `403` | `401` |
| `GET /api/logs`, `GET /api/logs/export.csv`, `GET /api/settings/logs` | Yes | Yes | `403` | `401` |
| `POST /api/settings/logs` (retention days) | Yes | `403` | `403` | `401` |
| `GET /api/settings/camera` | Yes (`cameraUrl` Admin only) | Yes (`cameraUrl: null`) | Yes (`cameraUrl: null`) | `401` |
| `POST /api/settings/camera` (URL + `viewerAllowed`) | Yes | `403` | `403` | `401` |
| `GET /api/camera/status`, `GET /api/camera/stream` | Yes | Yes | If `viewerAllowed: true` (default `403`) | `401` |
| `GET /api/camera/snapshot` | Yes | Yes | `403` (always) | `401` |
| `POST /api/system/restart` (stopped only) | Yes | Yes | `403` | `401` |

## WebSocket Command Matrix (`WS_ROLE_PERMISSIONS`)

| Command | Admin | Operator | Viewer | Lock Rule |
| --- | :---: | :---: | :---: | --- |
| `system.ping` | Yes | Yes | Yes | Any authenticated tab |
| `telemetry.request` | Yes | Yes | Yes | Any authenticated tab |
| `control.estop` | Yes | Yes | Yes | **Bypasses lock & mode** |
| `control.stop` | Yes | Yes | `UNAUTHORIZED` | Owning tab only (`tokenHash` + `tabId`) |
| `control.move` | Yes | Yes | `UNAUTHORIZED` | Owning tab only + `manual`/`assisted` mode |
| `mode.set` | Yes | Yes | `UNAUTHORIZED` | Owning tab only |
| `control.estop_reset` | Yes | Yes | `UNAUTHORIZED` | Owning tab (or unclaimed) + `confirm: true` |

## Note vs Brief PDF

The brief PDF (page 2) allows Viewers to read *"reports"*; in this project, `Viewer` is strictly blocked (`403`) from `GET /api/logs` and `GET /api/logs/export.csv`. `Viewer` can still press `control.estop` as a safety override.
