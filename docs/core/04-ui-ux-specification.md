**Status:** Partly built

# 04 — UI/UX Specification

## Visual Theme & Fonts

All colours and fonts live in **one file**: [web/src/index.css](../../web/src/index.css) (Tailwind CSS v4 `@theme` tokens). Zero hardcoded palette classes or hex colours remain in `web/src/**/*.{js,jsx}`.

- **Fonts (offline-safe, no CDN):**
  - Sans: `"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`
  - Mono: `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **Key colour tokens:**
  - Canvas `#f1f5f9`, surface `#ffffff`, ink `#0f172a`, muted ink `#475569`, accent `#1d4ed8`
  - Sidebar `#0f172a` with `#f1f5f9` text and `#1d4ed8` active item
  - Danger/Emergency tokens (`--color-danger-*`), Warning/Stale (`--color-warning-*`, `--color-stale-*`), Info (`--color-info-*`), Chart series (`--color-chart-1` to `--color-chart-5`)
- **Contrast note:** Chosen for readable contrast (`>= 4.5:1` target in `index.css` comment). Formal automated contrast audit across every page: `TBD`.

## Global Layout

- **Unauthenticated:** Centered `LoginView` only (no sidebar, no telemetry, no TopBar).
- **Authenticated shell (`App.jsx`):**
  - **Sidebar (`Sidebar.jsx`):** Dark navigation list of all 19 pages using `<a>` links; collapses on desktop and opens as a slide-out drawer on mobile with `Escape` support.
  - **Top bar (`TopBar.jsx`):** Robot name, `SIMULATED` badge, robot ID (`Unknown` until reported), Connection chip, Mode chip (turns red in Emergency), Battery chip, Operator chip, Alert bell with persisted unread count, Change Password button, Log out button, and large red `EMERGENCY STOP` button. Wraps cleanly at `360 px` on Overview (`360/360`).
  - **Emergency Banner (`EmergencyBanner.jsx`):** Sticky banner showing `"Stop sent"`, `"Stopped"`, or `"Not confirmed. Use the physical stop."`, plus `Reset Emergency` for Admin/Operator.

## Shared State Boxes (`StateBox.jsx`)

Every live panel uses explicit icon + text label (colour is never the only signal):

- `Loading`: waiting for data (spinning icon)
- `Empty`: no data yet / `"Not built yet"`
- `Unavailable`: hardware/feature not installed or not supported (dashed border)
- `Stale`: previously received reading older than `2000 ms` (amber border, shows last update time)
- `Error`: failed request or fault (`role="alert"`)

## Status Vocabulary (Brief Section 6.4)

| Label | Meaning |
| --- | --- |
| `Online` | Connected and reporting fresh data |
| `Offline` | Connection unavailable |
| `Connecting` / `Reconnecting` | Link being established |
| `Stale` | Older than `2000 ms` |
| `Unavailable` | Feature/sensor not fitted or not supported |
| `Unknown` | No reliable status/reading available yet |
| `Warning` | Threshold reached or non-critical fault |
| `Critical` | Immediate attention needed |
| `Simulated` | Data comes from `pretend-rover/`, not real hardware |

## Accessibility Rules

- Skip link (`.skip-link`) jumps to main content.
- Visible `3 px` keyboard focus outline (`:focus-visible`).
- Labels on form controls and `aria-label` on icon buttons.
- `min-h-10` to `min-h-16` touch targets on driving/emergency buttons.
- Full authenticated keyboard `Tab` sweep and screen-reader audit: `TBD`.
