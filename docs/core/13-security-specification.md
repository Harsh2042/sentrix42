**Status:** Partly built

# 13 — Security Specification

## Implemented Controls

- **Authentication:** `scrypt` hashed passwords (`N=16384`), constant-time compare, dummy-hash timing mitigation, no default password (`npm run setup-admin`), 5-attempts/60s login rate limit.
- **Sessions:** Opaque random token (only SHA-256 hash stored server-side), `HttpOnly; SameSite=Strict` cookie, idle (`15 min`) and max-age (`8 h`) timeouts, automatic revoke on password change.
- **Authorization:** Server enforces `Admin`/`Operator`/`Viewer` on every HTTP endpoint and WS message (`WS_ROLE_PERMISSIONS`), plus per-tab ownership (`tokenHash` + `tabId`).
- **CSRF / Origin check:** WebSocket upgrades verify `Origin` against `ALLOWED_ORIGINS`; cookies use `SameSite=Strict`.
- **Protocol hardening:** Max JSON size `4096 B`, version `"1.0"` check, strict `seq` replay protection (`DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`), command freshness checks (`STALE_COMMAND`, `FUTURE_TIMESTAMP`), `FORBIDDEN_FIELD` blocks credential keys in messages.
- **Secret handling & logging:** No Wi-Fi passwords/tokens displayed (`sanitizeDisplayUrl` in `NetworkPage.jsx`); SQLite logger redacts secret patterns (`SECRET_RE`); CSV export prefixes spreadsheet formulas (`= + - @ \t \r`) with `'`.
- **Repository safety:** `.gitignore` blocks `.env*`, `server/data/`, `*.sqlite*`, `*.db`, `secrets.h`, `node_modules/`, `dist/`. Tracked-file check confirmed 0 secrets in Git.
- **Audit trail:** Failed logins, rejected HTTP/WS actions, E-stop events, and control lock events recorded in `audit.jsonl` and mirrored to SQLite `logs`.

## Safety Boundaries (Not Covered by Software Alone)

- A website login **cannot** replace ESP32-side validation and a hardwired physical E-stop switch cutting motor power.

## Not Built Yet / Deployment Gaps (`TBD`)

- **TLS / HTTPS / WSS:** Local prototype uses plain HTTP/WS on `127.0.0.1` (`COOKIE_SECURE=false`). Must enable HTTPS/WSS before running over shared/untrusted Wi-Fi.
- **Network firewall / VLAN isolation:** `TBD` before TECHEXPO 2027 demo.
- **ESP32 authentication & secure boot:** `TBD` (no firmware yet).
- **Content Security Policy (CSP) & security headers:** `TBD`.
- **Penetration testing / dependency audit cadence:** `TBD`.
- **Full threat list:** See [threat-model.md](../extra/threat-model.md).
