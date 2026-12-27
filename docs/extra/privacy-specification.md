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

- **Local AI detection snapshots (`server/data/ai-snapshots/`, Phase 18):** One JPEG per new detection event (not every frame), stored strictly on this local machine, excluded from Git via `.gitignore`, served only to authenticated users (`/api/ai/events/:id/snapshot`), and pruned when `pruneOldLogs()` deletes expired `ai_events` rows. **No face recognition** is performed, and wording is strictly neutral (`"detected"`, never `"intruder"` or `"threat"`).

## Future Hardware Privacy (`Planned` / `TBD`)

- **Camera / video recordings:** Not built yet. Decide before demos whether video is live-only or recorded, where files are stored, and who may view/delete them (`TBD`).
- **Public demo signage / consent (`TECHEXPO 2027`):** `TBD`.
- **GPS coordinates:** Not fitted yet (`TBD`). Avoid logging or publishing live location publicly.
- **Legal / campus privacy compliance:** `TBD`.
