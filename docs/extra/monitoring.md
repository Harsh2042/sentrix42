**Status:** Not needed

# External Monitoring & Alerting

External infrastructure monitoring (Prometheus, Grafana, Sentry, pager alerts, etc.) is **not needed** for the current local demo.

## Why

- All three services run on one local machine (`127.0.0.1`) during development and demos, where console output and browser DevTools are immediately visible.
- The app **already** includes built-in local monitoring for the rover: `System Health`, `Network`, `Alerts` (persisted in `alerts.json`), `Logs & History` (SQLite `sentrix-logs.sqlite`), and `/health`.
- Adding external cloud telemetry would break the offline-friendly local design.

## If Needed Later (`TBD`)

If the rover is later deployed on a remote field host or multi-rover fleet, decide uptime checks, disk-space alerts, and log shipping (`TBD`).
