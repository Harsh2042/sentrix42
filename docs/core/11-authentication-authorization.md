**Status:** Built

# 11 — Authentication & Authorization

## Password Storage & First User Setup

- **No default password or seeded account exists.**
- Run `cd server && npm run setup-admin` to create the first `Admin` account.
- Username rule (`USERNAME_RE`): `3–32` characters from `[a-zA-Z0-9._@-]`.
- Password rule: `8–128` characters, cannot match the username.
- Hashing: Node `crypto.scryptSync` (`N=16384`, `r=8`, `p=1`, `keylen=64`, random salt), stored as `scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>`.
- Verification: `crypto.timingSafeEqual`; unknown usernames run against a `DUMMY_HASH` to reduce timing leaks.

## Session Handling

- Session token is generated randomly; **only its SHA-256 hash** is kept in memory (`sessions` map in `server/src/auth.js`), along with a separate public `sessionId` (`ses-...`) and parsed browser label (never raw tokens or hashes in API responses).
- Sent as cookie `sentrix_session` with `Path=/; HttpOnly; SameSite=Strict` (plus `Secure` when `COOKIE_SECURE=true`).
- Default idle timeout: `15 minutes` (`SESSION_IDLE_TIMEOUT_MS = 900000`).
- Default max session age: `8 hours` (`SESSION_MAX_AGE_MS = 28800000`).
- Polling endpoints (`/api/control/status`, `/api/alerts`, `/api/sessions`, background `system.ping`) pass `touch: false` so background polling does not keep an idle session alive forever.
- **Active drive-hold protection:** Idle sign-out and session sweeps **never** sign out a session while an accepted `control.move` hold is active. Once movement stops, normal idle expiry signs the user out, releases control ownership, and sends `control.stop` to the rover.
- **Active session management (`Admin`):** `GET /api/sessions` lists active sessions (user, browser, last activity, control status). `DELETE /api/sessions/:sessionId` signs one out immediately, releases control, and stops the rover. Only the root Admin account (`isRoot: true` in local `users.json`, set solely via `npm run set-root` on the host laptop — never via HTTP/API or fixed username) can sign out another `Admin` session (`403` for teammate Admins).
- Changing password revokes other active sessions and releases control if owned.
- Restarting `server/` clears all in-memory sessions (users must log in again).

> **Local HTTP is NOT encrypted:** On local development (`http://127.0.0.1` / `http://localhost` / plain LAN Wi-Fi), passwords, cookies, commands, and telemetry travel over unencrypted HTTP/WS. Do **not** expose this server directly to the public internet or untrusted shared Wi-Fi without placing it behind HTTPS/WSS (`COOKIE_SECURE=true`).

## Brute-Force Protection

- Login rate limit: max `5` failed attempts per `60 seconds` per `IP + username` pair (`LOGIN_MAX_FAILURES = 5`, `LOGIN_WINDOW_MS = 60000`).

## Server-Enforced Authorization

Roles are enforced on **both** HTTP endpoints and WebSocket messages — never only by hiding buttons in React. See [rbac.md](../extra/rbac.md) for the full permission matrix.

- **Single-tab ownership:** In addition to role, `control.move`, `control.stop`, `mode.set`, and `control.estop_reset` (when claimed) require matching `tokenHash` **and** per-tab `tabId` (`X-Sentrix-Tab-Id` / `?tabId=`).
- **Safety override:** `control.estop` is allowed for **all 3 roles** (`Admin`, `Operator`, `Viewer`) and even from a locked second tab.
- **Audit:** Failed logins and rejected HTTP/WS actions are written to `audit.jsonl` and mirrored to SQLite `logs`.

## Future Auth Improvements (`TBD`)

- HTTPS/WSS deployment with `COOKIE_SECURE=true` (local HTTP is **not** encrypted).
- Persistent session store (only if multi-process server is ever needed).
