**Status:** Not needed

# Disaster Recovery (DR) Plan

A formal cloud disaster recovery plan (multi-region failover, RTO/RPO SLAs, replicated DB clusters) is **not needed** for the current local demo.

## Why

- This is a single-machine local prototype with simulated rover data (`pretend-rover/`).
- No customer data, billing records, or mission-critical cloud services are hosted.
- If `server/data/` is lost on a demo laptop, restarting the server recreates empty stores and `npm run setup-admin` creates a new Admin account in seconds.

## Simple Local Safety Habit

- Before a big event demo (e.g., `TECHEXPO 2027`), manually copy `server/data/` to a safe offline backup (never commit `server/data/` to Git).
- Full field backup schedule and recovery targets (RTO/RPO): `TBD`.
