# SENTRIX — Routes, Files & Role Access

All pages open inside the same web app at `http://localhost:5173/#/<page-id>` (or on Demo Mode at `https://sentrix42.vercel.app/#/<page-id>`).

## Global Views (Not in the Sidebar)

| View | Main Files | Who Can Use It | Notes |
| --- | --- | --- | --- |
| Sign-In screen | `web/src/components/LoginView.jsx`, `server/src/auth.js` | Anyone (unauthenticated) | Blocks all 19 pages until signed in. Calls `POST /api/auth/login`. |
| Top Bar & Sidebar | `web/src/components/TopBar.jsx`, `web/src/components/Sidebar.jsx`, `web/src/data/pages.js` | All signed-in roles | Shows robot name, connection, mode, battery, user, alert count, commit SHA. |
| Emergency Stop button | `web/src/components/TopBar.jsx`, `web/src/components/EmergencyBanner.jsx`, `web/src/components/ResetEmergencyModal.jsx`, `server/src/emergency.js` | **Admin, Operator, Viewer** can press; **Admin & Operator** can reset | Visible on every signed-in page. Fires `control.estop` on `pointerdown`; reset requires confirmation dialog. |
| Change Password popup | `web/src/components/ChangePasswordModal.jsx`, `server/src/auth.js` | All signed-in roles (own password only) | Calls `POST /api/auth/change-password`. |

## All 20 Application Pages

*(Access column reflects server-enforced rules — not just hidden buttons.)*

| Group | Page | Hash Address | Main Frontend File | Main Backend / Data Sources | Admin | Operator | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Drive | Overview | `#/overview` | `web/src/pages/OverviewPage.jsx` | Shared WS telemetry, `alerts.js`, `aiService.js` | View + quick links | View + quick links | View + quick links |
| Drive | Robot Control | `#/robot-control` | `web/src/pages/RobotControlPage.jsx` | WS commands, `/api/control/*`, `/api/camera/stream` | Drive (single-tab lock) | Drive (single-tab lock) | Read-only (drive rejected by server) |
| Drive | Operating Modes | `#/operating-modes` | `web/src/pages/OperatingModesPage.jsx` | WS `mode.set`, `/api/modes/history`, `modeHistory.js` | View + change mode (when controller) | View + change mode (when controller) | Read-only (mode change rejected) |
| Drive | Map & Navigation | `#/map-navigation` | `web/src/pages/MapNavigationPage.jsx`, `web/src/components/GoogleMapView.jsx`, `web/src/components/PlainGridMap.jsx`, `web/src/lib/googleMapsLoader.js` | WS `telemetry.sensors.gps`, `/api/map/gps`, `/api/map/config`, `/api/map/markers`, `/api/map/history`, `server/src/mapService.js`, `server/src/gpsSources.js`, `web/src/lib/geo.js` | View + add/delete markers & waypoints + Admin sim GPS tests | View + add/delete markers & waypoints | Read-only (`403` on writes) |
| Monitor | Sensor Monitoring | `#/sensor-monitoring` | `web/src/pages/SensorMonitoringPage.jsx` | WS `telemetry.sensors`, `/api/settings/sensors`, `/api/sim/*` | View + limits + Admin sim faults | View only | View only |
| Monitor | Battery & Power | `#/battery-power` | `web/src/pages/BatteryPowerPage.jsx` | WS `telemetry.battery`, `/api/settings/battery` | View + edit limits | View only | View only |
| Monitor | Motor Management | `#/motor-management` | `web/src/pages/MotorManagementPage.jsx` | WS `telemetry.motors`, `/api/settings/motors` | View + edit limits | View only | View only |
| Monitor | System Health | `#/system-health` | `web/src/pages/SystemHealthPage.jsx` | WS `telemetry.system`, `/api/system/restart`, `/api/sim/*` | View + safe restart + Admin sim faults | View only | View only |
| Monitor | Network | `#/network` | `web/src/pages/NetworkPage.jsx` | WS `telemetry.network`, WS `system.ping` | View + ping test | View + ping test | View + ping test |
| Camera & AI | Live Surveillance | `#/live-surveillance` | `web/src/pages/LiveSurveillancePage.jsx` | `/api/camera/stream`, `/snapshot`, `/status`, `/api/settings/camera`, `/api/clips/record`, `cameraProxy.js` | View + snapshot + record 10 s clip + camera settings | View + snapshot + record 10 s clip | View only if Admin enabled Viewer camera (no snapshot/record) |
| Camera & AI | Video Clips | `#/video-clips` | `web/src/pages/VideoClipsPage.jsx` | `/api/clips`, `/api/clips/status`, `/api/clips/record`, `/api/clips/:id/video`, `/download`, `DELETE`, `/api/settings/recording`, `recordingService.js` | View + play + download + record + delete + storage/retention limits | View + play + download + record | Play/download only if Admin enabled Viewer camera (`403` otherwise; no record/delete/settings) |
| Camera & AI | AI Intelligence | `#/ai-intelligence` | `web/src/pages/AiIntelligencePage.jsx` | `/api/ai/status`, `/events`, `/frame`, `/api/settings/ai`, `aiService.js` | View + history + edit AI settings | View + history | View + history |
| Records | Alerts | `#/alerts` | `web/src/pages/AlertsPage.jsx` | WS `telemetry.alerts`, `/api/alerts`, `alerts.js` | View + ack + resolve | View + ack + resolve | View only |
| Records | Mission Sessions | `#/mission-sessions` | `web/src/pages/MissionSessionsPage.jsx` | `/api/missions`, `/api/missions/start`, `missions.js` | Start, pause, resume, end, CSV export | Start, pause, resume, end, CSV export | Read-only (no start/export) |
| Records | Logs & History | `#/logs-history` | `web/src/pages/LogsHistoryPage.jsx` | `/api/logs`, `/api/logs/export.csv`, `/api/settings/logs`, `logsDb.js` | View + filter + CSV + retention | View + filter + CSV | View + filter (no CSV export) |
| Records | Analytics & Reports | `#/analytics-reports` | `web/src/pages/AnalyticsReportsPage.jsx` | `/api/analytics`, `/api/analytics/export.csv`, `analytics.js` | View + print/PDF + CSV | View + print/PDF + CSV | View + print (no CSV export) |
| System | Device Management | `#/device-management` | `web/src/pages/DeviceManagementPage.jsx`, `web/src/components/GpsSourcesSection.jsx` | `/api/devices`, `/api/devices/firmware-history`, `/api/gps/sources*`, `/api/gps/google-maps-key`, `devices.js`, `gpsSources.js` | View + add/edit/remove + firmware notes + GPS sources & Google Maps key | Read-only (`403` on `/api/gps/*`) | Read-only (`403` on `/api/gps/*`) |
| System | Settings | `#/settings` | `web/src/pages/SettingsPage.jsx` | `/api/settings*`, `/api/system/restart`, `settings.js` | View + edit + backup/restore + safe restart | Read-only (`403` on writes) | Read-only (`403` on writes) |
| System | Security & Users | `#/security-users` | `web/src/pages/SecurityPage.jsx` | `/api/users*`, `/api/sessions*`, `/api/audit`, `auth.js`, `audit.js` | Root (`isRoot`): all accounts & Admin sign-out. Teammate Admin: non-Admin accounts & non-Admin sign-out | Own password only (`Admin role required` for admin panels) | Own password only (`Admin role required` for admin panels) |
| System | About | `#/about` | `web/src/pages/AboutPage.jsx` | Build metadata from `web/vite.config.js` | View | View | View |

## Special Machine-Only Endpoint

- `POST /api/ai/ingest` (`server/src/aiService.js`) — Accepts detections **only** with `Authorization: Bearer <AI_INGEST_TOKEN>`. That token is rejected on every other route and cannot send movement commands.

## Related Files

- [HANDOVER.md](HANDOVER.md) · [messages.md](messages.md) · [ESP32_GUIDE.md](ESP32_GUIDE.md) · [KNOWN_LIMITS.md](KNOWN_LIMITS.md)
