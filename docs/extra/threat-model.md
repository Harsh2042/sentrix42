**Status:** Partly built

# Threat Model

Simple threat review for the local `sentrix 2` rover platform.

| Threat | Impact | Current Mitigation | Status |
| --- | --- | --- | --- |
| Unauthorized user drives rover | Physical collision / injury | Server cookie auth (`HttpOnly`, `SameSite=Strict`), `WS_ROLE_PERMISSIONS`, no default password, `npm run setup-admin` | Built |
| Second user or second tab (same login) fights over steering | Erratic motion | Single-tab lock (`tokenHash` + in-memory `tabId`); other tab locked out (`409` / `NOT_CONTROLLER`) | Built (`7d9e1e4`) |
| Replayed or stale move command causes unexpected jump | Unwanted motion | Strictly increasing `seq`, `DUPLICATE_SEQ`, `OUT_OF_ORDER_SEQ`, `STALE_COMMAND`, `FUTURE_TIMESTAMP`, no reconnect replay | Built |
| Operator loses connection or closes tab while holding move | Runaway rover | `300 ms` lease timeout, `visibilitychange`, `blur`, tab-close `control.stop` + release, `link_loss` stop on rover | Built (`0ff9495`) |
| Software or browser hangs during emergency | Rover keeps moving | Software E-stop latches on server + rover; **independent physical hardware E-stop switch required** | Software built; physical switch `TBD` |
| Overspeed command bypasses UI slider | Hardware damage / crash | Server & pretend-rover both reject `speed_pct` above saved limit with `INVALID_RANGE` | Built (`61ed45c`) |
| Password brute force | Account takeover | `5` failed logins / `60 s` rate limit per IP+username, `scrypt` hashing, dummy-hash compare, audit log | Built |
| Secret/password leak into logs, messages, or Git | Credential exposure | `FORBIDDEN_FIELD` check, SQLite `SECRET_RE` redaction, no Wi-Fi passwords in UI, `.gitignore` blocks `server/data/` & `.env*` | Built |
| CSV formula injection on log export | Spreadsheet code execution | `csvCell()` prefixes `= + - @ \t \r` with `'` | Built |
| Cross-site WebSocket hijacking (CSWSH) | Unauthorized commands from another website | `Origin` allow-list on WS upgrade + `SameSite=Strict` cookie | Built |
| Eavesdropping / MITM on shared Wi-Fi | Session hijack / command injection | Plain HTTP/WS used for local `127.0.0.1` dev only (`COOKIE_SECURE=false`) | **Open (`TBD`)** — add HTTPS/WSS before shared Wi-Fi |
| Compromised or spoofed ESP32 endpoint | Fake telemetry / ignored stop | No mutual auth/TLS between server and rover yet | **Open (`TBD`)** — no firmware yet |
| Public internet exposure | Remote takeover | Must stay on local network only | Rule only; network firewall `TBD` |
| AI output triggers hazardous movement | Unsafe autonomy | Autonomous mode is disabled (`FUTURE · OFF`); AI is not built yet | Mitigated today; review when AI is built (`TBD`) |
