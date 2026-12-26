**Status:** Not needed

# CI/CD Plan

A CI/CD pipeline is **not needed** for the current local demo.

## Why

- The project runs locally on one development laptop (`pretend-rover`, `server`, `web`) with no cloud deployment, staging server, or container registry.
- There is no remote release target to auto-deploy to.
- Automated safety checks are run directly with `npm test` (5/5 tests) and `npm --prefix web run build` before committing.

## If Needed Later (`TBD`)

If the repo moves to a shared team remote (e.g., GitHub) or automated firmware builds, a basic CI workflow could run `npm test` and `npm --prefix web run build` on pull requests. Platform, secrets, and hardware-test runners: `TBD`.
