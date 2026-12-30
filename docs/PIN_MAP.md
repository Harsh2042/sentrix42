# SENTRIX — ESP32 Pin Map & Hardware Settings

> **Status:** Not decided yet. **Every GPIO pin, board variant, and electrical rating is `TBD`** until the hardware team confirms parts in [parts-list.md](parts-list.md). Do not wire hardware or hardcode pin numbers from guesswork.

## 1. Controller & Power Settings

| Setting | Value | Notes |
| --- | --- | --- |
| ESP32 board model | `TBD` | Check Wi-Fi antenna range if mounted inside a metal body. |
| Logic voltage | `3.3 V` | All ESP32 GPIOs are **3.3 V max** — use level shifters or dividers for 5 V parts. |
| Logic power rail | `TBD` | Use a separate regulated DC-DC converter (do not share raw motor bus). |
| Motor power rail | `TBD` | Battery pack + BMS + main fuse (`TBD` V / `TBD` A). |
| Brownout detector | Enabled (target) | Report resets in `telemetry.system` (`BROWNOUT_DETECTED`). |
| Hardware watchdog | Enabled (target) | Stop motors immediately on watchdog trip. |
| Firmware location | `firmware/` (`v0.1.0-esp32-led`, LED-only) | Motor/sensor pins remain `TBD`; compilation & board tests `NOT TESTED`. |
| Built-in status LED | `GPIO 2` (`STATUS_LED_PIN`) | Proxy for v0.1 no-motor testing (OFF stopped, ON moving, blink E-stop). |

## 2. Planned Pin Assignments (All `TBD`)

| Subsystem | Signal Name | Direction | ESP32 Pin (GPIO) | Interface / Notes | Status |
| --- | --- | --- | --- | --- | --- |
| Safety | Physical E-stop motor power cut | Hardware NC | *Direct relay / bus* | **Must cut motor power without ESP32** | `TBD` |
| Safety | Physical E-stop aux sense | Input | `TBD` | Feeds `physical_estop_engaged` (`true` when pressed) | `TBD` |
| Left Motor | PWM / Speed | Output | `TBD` | LEDC or MCPWM (`TBD` kHz) | `TBD` |
| Left Motor | Direction / In1 / In2 | Output | `TBD` | Depends on motor driver model | `TBD` |
| Left Motor | Driver Enable (`nEN` / `EN`) | Output | `TBD` | Default **disabled** at boot; interlocked with E-stop | `TBD` |
| Left Motor | Driver Fault (`nFAULT`) | Input | `TBD` | Optional if driver exposes it | `TBD` |
| Right Motor | PWM / Speed | Output | `TBD` | LEDC or MCPWM (`TBD` kHz) | `TBD` |
| Right Motor | Direction / In1 / In2 | Output | `TBD` | Depends on motor driver model | `TBD` |
| Right Motor | Driver Enable (`nEN` / `EN`) | Output | `TBD` | Default **disabled** at boot; interlocked with E-stop | `TBD` |
| Right Motor | Driver Fault (`nFAULT`) | Input | `TBD` | Optional if driver exposes it | `TBD` |
| Encoders (optional) | Left Channel A / B | Input | `TBD` / `TBD` | PCNT or interrupt pins; 3.3 V shifted | `TBD` |
| Encoders (optional) | Right Channel A / B | Input | `TBD` / `TBD` | PCNT or interrupt pins; 3.3 V shifted | `TBD` |
| Ultrasonic sensor | Trigger / Echo | Out / In | `TBD` / `TBD` | Voltage-divide Echo if sensor outputs 5 V | `TBD` |
| IR obstacle sensor | Digital Out | Input | `TBD` | Active-low or active-high `TBD` | `TBD` |
| Temperature sensor | Data / Bus | In/Out | `TBD` | I2C / 1-Wire / ADC `TBD` | `TBD` |
| Battery monitor | Voltage & Current (`SDA` / `SCL` or ADC) | Input | `TBD` | Prefer external I2C monitor (`TBD`); ADC1 if analog | `TBD` |
| IMU (optional) | `SDA` / `SCL` or SPI | In/Out | `TBD` | Mount away from motor magnets and heavy current wires | `TBD` |
| GPS (optional) | `TX` / `RX` | UART | `TBD` / `TBD` | Match baud rate (`TBD`) and clear sky antenna spot | `TBD` |
| Status indicator | LED / Buzzer | Output | `TBD` | Optional local state for E-stop / Standby / Manual | `TBD` |
| Companion link | UART / USB / Network | Bi-dir | `TBD` | Only if AI computer talks directly to ESP32 | `TBD` |

## 3. ESP32 Wiring Rules Before Locking Pins

- Avoid strapping pins (`GPIO0`, `GPIO2`, `GPIO12`, `GPIO15` on classic ESP32 — verify for your exact chip variant) for motor enable/PWM so motors never twitch during boot.
- Keep `ADC2` pins free when Wi-Fi is active (on classic ESP32, `ADC2` cannot be read reliably while Wi-Fi is running).
- Pull motor driver `EN` / PWM lines **safely low (off)** with external pull-down/pull-up resistors so the rover stays still before firmware starts.
- Never store Wi-Fi passwords inside telemetry messages or commit `secrets.h` to Git (`.gitignore` already excludes `secrets.h`).

## 4. Network & Protocol Defaults (Software Side)

These match `server/src/config.js` and [messages.md](messages.md):

| Setting | Default | Notes |
| --- | --- | --- |
| Server rover address setting | `ROVER_URL=ws://<esp32-ip>:<port>/ws/rover` | Single setting in `server/.env` |
| Rover handshake token | `ROVER_AUTH_TOKEN=<random-token>` | Sent as `Authorization: Bearer` on WS upgrade; **never** in JSON or Git |
| Real hardware flag | `ROVER_SIMULATED=false` | Single source of truth for SQLite, `/api/sim/*`, and UI `Simulated` badges |
| Message format | JSON `version: "1.0"` | Max `4096 B` per message |
| Drive command renewal | `100 ms` | Sent while control is held |
| Stop timeout (`lease_ms`) | `250–500 ms` (default `300 ms`) | Must stop motors if no valid move command arrives |
| Safe speed ceiling | `ROVER_MAX_SPEED_PCT` (default `80%`) | Firmware must reject `speed_pct` above its saved safe limit |

## Related Files

- [parts-list.md](parts-list.md) · [ESP32_GUIDE.md](ESP32_GUIDE.md) · [messages.md](messages.md) · [HANDOVER.md](HANDOVER.md)
