# SENTRIX ESP32 Firmware (`v0.1.0-esp32-led`)

First ESP32 DevKit firmware version using **Arduino + PlatformIO**.  
**NO motors wired yet:** uses the built-in LED (`GPIO 2` by default) to show drive/stop/emergency state. All motor, encoder, sensor, and physical E-stop pins remain `TBD` in [config.h](include/config.h) and [../docs/PIN_MAP.md](../docs/PIN_MAP.md).

> **Compile status:** **PASS** (`pio run` with PlatformIO `6.2.0`, `espressif32 @ 6.10.0`, `ArduinoJson @ 7.2.1`, `WebSockets @ 2.6.1`).  
> **Board status:** **NOT TESTED** (compile only — not uploaded to a physical ESP32 DevKit yet).

## Safety Rules Built In
- Starts stopped in `standby` with LED **OFF**.
- Requires a **secret `ROVER_AUTH_TOKEN`** on the WebSocket handshake (`X-Rover-Token` header, because `links2004/WebSockets` reserves `Authorization` for Basic auth; the server sends both `Authorization: Bearer` and `X-Rover-Token`), refusing placeholder/short tokens and any unauthenticated client.
- Allows **one active server connection at a time**; extra clients are disconnected without interrupting the active link or LED output.
- Stops immediately when `lease_ms` (`250–500 ms`, default `300 ms`) expires or when the link drops.
- Rejects `control.move` outside `manual`/`assisted`, above `MAX_SPEED_PCT` (`80%`), or with `FORBIDDEN_FIELD` / bad version / stale `seq`.
- **Emergency Stop** latches (`LED` blinks fast) until a deliberate `control.estop_reset` with `confirm: true` returns to `standby`.
- Never replays old commands (`seq` resets per connection).
- Emits **only real readings** (`uptime_s`, `restart_count`, `free_heap_bytes`, Wi-Fi `SSID`/`IP`/`RSSI`); battery, encoders/RPM, current, temperature, and sensors report `null` / `"unavailable"`.

## Setup (Once PlatformIO Is Installed)

1. Copy the template secrets file (never commit `secrets.h`):
   ```powershell
   Copy-Item firmware\include\secrets.example.h firmware\include\secrets.h
   ```
2. Edit `firmware/include/secrets.h` with your Wi-Fi name, Wi-Fi password, and a random `ROVER_AUTH_TOKEN` (16+ characters).
3. Build and upload:
   ```powershell
   cd firmware
   pio run
   pio run -t upload
   pio device monitor
   ```
4. Connect the laptop server using the **same** token (shown IP comes from Serial Monitor):
   ```powershell
   $env:ROVER_URL = "ws://<esp32-ip>:4001/ws/rover"
   $env:ROVER_AUTH_TOKEN = "<same-random-token>"
   $env:ROVER_SIMULATED = "false"
   npm --prefix server start
   ```
