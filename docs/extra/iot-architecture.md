**Status:** Planned

# IoT Architecture

> **No physical ESP32 or IoT hardware is connected yet.** Today `pretend-rover/` simulates the rover side over `ws://127.0.0.1:4001/ws/rover`.

## Planned Rover-to-Platform Topology

```mermaid
flowchart LR
    HW["Motors, Driver, Physical E-Stop, Sensors, Battery, Encoders, GPS (all TBD)"]
    ESP["ESP32 Controller (firmware/ - TBD)"]
    AI["Optional AI Computer + Camera (ai/ - TBD)"]
    SRV["Node.js Server (server/ :3001 - Built)"]
    WEB["Browser Console (web/ - Built)"]

    HW <-->|"PWM / DIR / GPIO / I2C / UART / PCNT (TBD)"| ESP
    ESP <-->|"WS /ws/rover (ROVER_URL, docs/messages.md)"| SRV
    AI -. "UART / USB / Ethernet (TBD)" .-> ESP
    AI -. "telemetry.ai + separate video stream (TBD)" .-> SRV
    SRV <-->|"HTTP /api/* + WS /ws/client"| WEB
```

## Key Design Rules

- **One rover address setting:** `ROVER_URL` on `server/` swaps `pretend-rover/` for the real ESP32 with no code changes.
- **Control stays real-time:** Video streaming and AI inference stay off the ESP32 motor-control loop and off the JSON control WebSocket.
- **Local fail-safe first:** The ESP32 enforces `300 ms` motion lease (`max 500 ms`), speed limits, mode checks, and software E-stop latch even if Wi-Fi drops.
- **Physical E-stop:** Cuts motor power independently of ESP32, server, Wi-Fi, and browser.
- **No secrets in telemetry:** Wi-Fi passwords and keys stay out-of-band on the device (never in JSON or logs).

## Open IoT Decisions (`TBD`)

- ESP32 Wi-Fi mode: Access Point (`ap`), local router (`sta`), or both (`TBD`).
- Exact TLS/device auth between `server/` and ESP32 (`TBD`).
- Time sync method (NTP vs GPS vs server-assisted `clock_synced`) (`TBD`).
- Watchdog timeout & brownout recovery parameters (`TBD`).
- OTA / firmware update method (brief warns against unsafe remote flashing in prototype): `TBD`.
