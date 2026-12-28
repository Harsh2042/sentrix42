# SENTRIX Design System (`docs/DESIGN.md`)

Applies immediately to the **menu (`Sidebar`)**, **top bar (`TopBar`)**, **Overview**, and **Robot Control**, and defines the shared tokens in `web/src/index.css`.

## Page & Surfaces

- **Background:** `#FBF8F1` (warm cream)
- **Primary text:** `#171310`
- **White panels / cards:** `#FFFFFF`, `1px solid #E9E3D6`, corners `16px`, very soft shadow (`0 2px 10px rgb(23 19 16 / 0.04)`)
- **Small section labels:** capitals (`uppercase`), spaced letters (`0.08em`), grey `#6B665E`, `12px`

## Typography & Spacing

- **Headings:** `Archivo` bold (stored locally via `@fontsource/archivo`)
- **Other text:** `IBM Plex Sans` (stored locally via `@fontsource/ibm-plex-sans`)
- **Type sizes:** `40px`, `28px`, `22px`, `15px`, `12px`
- **Spacing scale:** `4px`, `8px`, `16px`, `24px`, `32px`

## Buttons

All buttons are fully round (`border-radius: 9999px`), default padding `12px 24px`, `15px` semibold (compact icon/toolbar buttons on narrow headers may use tighter horizontal padding to prevent clipping while staying `>= 44px` tall on `360px` mobile).

- **Main:** `#5E4FA3`, white `#FFFFFF` text. Hover `#4D4189`, pressed `#3F3672`, disabled `#E8E2F1` with grey `#6B665E` text.
- **Second:** `#F9E4EA`, dark `#171310` text. Hover `#F3D4DC`, pressed `#EFBBC8`.
- **Strong:** `#171310`, white `#FFFFFF` text.
- **Links:** purple `#5E4FA3` text with an arrow (`→`).
- **Emergency Stop:** stays red `#B3261E`, white `#FFFFFF` text (acts immediately on `pointerdown` for two-finger touch safety).

## Cards & Controls

- **Mission and mode cards:** soft purple `#E5E0F7` (dark `#171310` text, `16px` corners).
- **Choice cards:** soft pink `#F8E5E9` (dark `#171310` text, `16px` corners).
- **Charts:** white card (`#FFFFFF`, `1px solid #E9E3D6`, `16px` corners) with purple `#5E4FA3` lines or bars (amber `#9A5800` when stale).
- **Inputs:** white `#FFFFFF`, corners `12px`, purple glow on focus (`0 0 0 3px rgb(94 79 163 / 0.25)` + `#5E4FA3` border).
- **Switches, checkboxes, sliders:** `#5E4FA3`.
- **Menu (Sidebar):** cream `#FBF8F1` (`1px solid #E9E3D6` right border), active item `#E5E0F7` with purple `#5E4FA3` text.
- **Round badges with words:**
  - **Live:** green (`#E3F3E8` fill, `#175B2D` text, `#9FD4AE` border)
  - **Stale:** amber (`#FDF3DC` fill, `#6B3D00` text, `#E6B85C` border)
  - **Simulated:** lavender (`#E5E0F7` fill, `#3F3672` text, `#C6BBE9` border)
  - **Offline:** dark (`#171310` fill, `#FFFFFF` text)

## Safety & Honesty Rules

- Emergency Stop stays red `#B3261E` and acts on `pointerdown` (keyboard `Enter`/`Space` kept).
- Reset Emergency still requires a deliberate confirmation checkbox and submit.
- All honesty labels (`Simulated`, `Stale`, `Unavailable`, `Last updated`) remain visible.
