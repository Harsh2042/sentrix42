**Status:** Partly built

# 13 — Security Specification

## Implemented Controls

- **Authentication:** `scrypt` hashed passwords (`N=16384`), constant-time compare, dummy-hash timing mitigation, no default password (`npm run setup-admin`), 5-attempts/60s login rate limit.
- **Sessions:** Opaque random token (only SHA-256 hash stored server-side; public `sessionId` + browser summary for Admin view), `HttpOnly; SameSite=Strict` cookie, idle (`15 min`) and max-age (`8 h`) timeouts, automatic control release & rover stop on sign-out/expiry, drive-hold protection so active driving is never cut off mid-hold, root-only revocation of other Admin sessions, and automatic revoke on password change.
- **Authorization:** Server enforces `Admin`/`Operator`/`Viewer` on every HTTP endpoint and WS message (`WS_ROLE_PERMISSIONS`), plus per-tab ownership (`tokenHash` + `tabId`).
- **CSRF / Origin check:** WebSocket upgrades verify `Origin` against `ALLOWED_ORIGINS`; cookies use `SameSite=Strict`.
- **Protocol hardening:** Max JSON size `4096 B`, version `"1.0"` check, strict `seq` replay protection (`DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`), command freshness checks (`STALE_COMMAND`, `FUTURE_TIMESTAMP`), `FORBIDDEN_FIELD` blocks credential keys in messages.
- **Secret handling & logging:** No Wi-Fi passwords/tokens displayed (`sanitizeDisplayUrl` in `NetworkPage.jsx`); `audit.js` sanitizes sensitive key/value patterns (`[redacted]`); SQLite logger redacts secret patterns (`SECRET_RE`); CSV export prefixes spreadsheet formulas (`= + - @ \t \r`) with `'`.
- **Repository safety:** `.gitignore` blocks `.env*`, `server/data/`, `*.sqlite*`, `*.db`, `secrets.h`, `node_modules/`, `dist/`. Tracked-file check confirmed 0 secrets in Git.
- **Audit trail:** Failed logins, rejected HTTP/WS actions, E-stop events, and control lock events recorded in `audit.jsonl` and mirrored to SQLite `logs`.

## Safety Boundaries (Not Covered by Software Alone)

- A website login **cannot** replace ESP32-side validation and a hardwired physical E-stop switch cutting motor power.

## Not Built Yet / Deployment Gaps (`TBD`)

- **Local HTTP is NOT encrypted (TLS / HTTPS / WSS `TBD`):** Local prototype traffic uses plain HTTP/WS (`COOKIE_SECURE=false`). Passwords, session cookies, and rover commands are **not** encrypted on the wire. Only run on `127.0.0.1` or a trusted private demo network until HTTPS/WSS is configured.
- **Network firewall / VLAN isolation:** `TBD` before any project demo on a shared network.
- **ESP32 authentication & secure boot:** `TBD` (no firmware yet).
- **Content Security Policy (CSP) & security headers:** `TBD`.
- **Penetration testing / dependency audit cadence:** `TBD`.
- **Full threat list:** See [threat-model.md](../extra/threat-model.md).
