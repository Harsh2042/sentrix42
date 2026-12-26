**Status:** Partly built

# 03 — User Stories

Simple user stories grouped by role, showing current build status.

## Admin

- As an **Admin**, I want to create the first Admin account with a setup command so there is no default password. — *Built (`server/src/setup-admin.js`).*
- As an **Admin**, I want to create users with roles (`Admin`, `Operator`, `Viewer`) and inspect audit events. — *Built (`SecurityPage.jsx`).*
- As an **Admin**, I want to configure battery warning limits, motor max speed limit, calibration factor, and log retention days (`1–365`). — *Built.*
- As an **Admin**, I want to manage registered devices and firmware updates later. — *Planned (`TBD`).*

## Operator

- As an **Operator**, I want to see whether the rover is online, connecting, reconnecting, or offline, and when each reading was last updated. — *Built.*
- As an **Operator**, I want to take control in one browser tab so nobody else (and no other tab on my login) can drive at the same time. — *Built (`7d9e1e4`).*
- As an **Operator**, I want to switch between `Standby`, `Manual`, `Monitoring`, and `Assisted`, starting in `Standby`. — *Built.*
- As an **Operator**, I want to hold buttons, joystick, or arrow keys to move, and have the rover stop immediately when I release, hide the tab, blur the window, close the tab, or lose connection. — *Built (`0ff9495`).*
- As an **Operator**, I want to press Emergency Stop and reset it only after deliberate confirmation. — *Built.*
- As an **Operator**, I want to acknowledge and resolve alerts while keeping safety history and unread counts accurate after reload. — *Built.*
- As an **Operator**, I want to search, filter, and export UTC logs to CSV. — *Built.*
- As an **Operator**, I want to run safe restart only when the rover is online and confirmed stopped. — *Built.*
- As an **Operator**, I want to view live camera video and AI detections. — *Planned (hardware `TBD`).*

## Viewer

- As a **Viewer**, I want to watch Overview, Network, Sensors, Battery, Motors, System Health, Alerts, and Operating Modes without being able to drive or change settings. — *Built.*
- As a **Viewer**, I want to still press Emergency Stop if I see a hazard, while being blocked from resetting it or reading server logs. — *Built.*

## Any Logged-In User

- As a **user**, I want to change my own password and log out cleanly. — *Built.*
- As a **user**, I want missing or simulated data clearly marked (`Unknown`, `Unavailable`, `Simulated`) so I never mistake pretend data or gaps for real `0` readings. — *Built.*
