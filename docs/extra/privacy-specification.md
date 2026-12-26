**Status:** Partly built

# Privacy Specification

## Data Collected Today

Only the minimum operational data needed to run the local console:

- **User accounts (`server/data/users.json`):** `id`, `username`, `role`, `scrypt` `passwordHash`, `createdAt`, `passwordChangedAt`, `disabled`. No email, phone number, home address, or real name is required.
- **Sessions (in-memory only):** SHA-256 hash of cookie token, `userId`, `username`, `role`, timestamps.
- **Audit & Logs (`audit.jsonl`, `sentrix-logs.sqlite`):** Timestamp (UTC), event/category, part, role/username, action, reason, client IP (local `127.0.0.1` in dev).
- **Rover telemetry:** Simulated device metrics only today (`pretend-rover/`).

## Built Protections

- No passwords, Wi-Fi PSKs, API keys, or session tokens stored in plain text, returned in APIs, or written into logs/CSV.
- Automatic secret redaction (`SECRET_RE`) in `server/src/logsDb.js` and `FORBIDDEN_FIELD` rejection in `protocol.js`.
- Configurable log retention (`1–365` days, default `30` days) with automatic pruning (`pruneOldLogs()`).
- Local-only storage (`server/data/`); zero third-party analytics, trackers, or external CDNs/fonts.
- `Viewer` cannot read or export logs (`403`).

## Future Hardware Privacy (`Planned` / `TBD`)

- **Camera / video recordings:** Not built yet. Decide before demos whether video is live-only or recorded, where files are stored, and who may view/delete them (`TBD`).
- **AI snapshots / bystander faces:** Not built yet. AI outputs must not claim identity. Retention & signage for public demos (`TECHEXPO 2027`): `TBD`.
- **GPS coordinates:** Not fitted yet (`TBD`). Avoid logging or publishing live location publicly.
- **Legal / campus privacy compliance:** `TBD`.
