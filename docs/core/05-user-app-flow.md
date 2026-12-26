**Status:** Built

# 05 — User & App Flow

## 1. Startup & Login Flow

```mermaid
flowchart TD
    A["Open web app"] --> B["GET /api/auth/status & /api/auth/me"]
    B -->|No Admin exists| C["LoginView warns: run npm run setup-admin"]
    B -->|Not signed in| D["LoginView form"]
    D -->|Wrong password| E["401 error shown, stays on LoginView"]
    D -->|Valid login| F["HttpOnly SameSite=Strict cookie set"]
    B -->|Valid session cookie| F
    F --> G["Mount RoverConnectionProvider (1 shared WS)"]
    G --> H["Hydrate /api/emergency/status & /api/alerts"]
    H --> I["Open Overview (home page)"]
```

## 2. Normal Driving Flow (One Tab Only)

1. Rover starts in `Standby` (`standby`). Driving buttons, joystick, and slider are disabled.
2. Operator/Admin opens **Robot Control** in Tab 1 and clicks **Take Control** (`POST /api/control/take` with `X-Sentrix-Tab-Id`).
3. If Tab 2 (same or different user) opens Robot Control, Tab 2 sees `LOCKED`, disabled `Take Control`, disabled drive controls, and still has an enabled **Emergency Stop** button.
4. Tab 1 switches mode to `Manual` (`mode.set`).
5. Tab 1 holds a directional button, drags the virtual joystick, or holds an arrow key.
   - Web app sends `control.move` (`lease_ms: 300`) every `100 ms` while held.
6. Any of these immediately stops motion (`control.stop` or `300 ms` lease expiry):
   - Releasing button/joystick/key
   - Pressing Stop / `Space`
   - Hiding the tab (`visibilitychange`)
   - Blurring the window (`blur`)
   - Closing the driving tab (also releases control lock so Tab 2 can take over)
   - Losing WebSocket or rover connection

## 3. Emergency Stop & Reset Flow

```mermaid
flowchart TD
    A["Any logged-in user/tab clicks EMERGENCY STOP"] --> B["Banner shows 'Stop sent'"]
    B --> C["Server latches emergency-state.json & sends control.estop"]
    C -->|Rover confirms| D["Banner shows 'Stopped', mode=Emergency"]
    C -->|No rover / timeout| E["Banner shows 'Not confirmed. Use the physical stop.'"]
    D --> F["All movement & mode changes rejected (ESTOP_ACTIVE)"]
    E --> F
    F -->|Reload F5| F
    F -->|Admin/Operator opens Reset modal + checks confirm| G["control.estop_reset confirm:true"]
    G --> H["Returns to Standby (standby); nothing moves"]
```

## 4. Navigation & Placeholder Flow

- Sidebar uses hash URLs (`#/<page-id>`). Default is `#/overview`.
- Unbuilt pages render `PlaceholderPage` with `EMPTY / Not built yet`.
- Opening `Logs & History`, `Battery & Power` settings, or `Motor Management` settings as `Viewer` displays a restricted message backed by server `403`.
