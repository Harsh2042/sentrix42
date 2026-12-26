**Status:** Planned

# Hardware Specification

> **No physical rover hardware has been selected, wired, or tested yet.** The canonical bill of materials is [docs/parts-list.md](../parts-list.md). Do not invent models, GPIO pins, voltages, or current ratings.

## Core Hardware Categories (All `TBD`)

| Category | Model / Spec | Interface |
| --- | --- | --- |
| ESP32 board | `TBD` | Wi-Fi, PWM/LEDC/MCPWM, PCNT, I2C, UART, SPI, GPIO (`3.3 V` logic) |
| Motor driver | `TBD` | PWM+DIR / UART / CAN (`TBD`); rated ≥ 1.5–2× motor stall current |
| Motors (2WD or 4WD) | `TBD` | Voltage, stall current, RPM, torque, linear `m/s` map (`TBD`) |
| Physical emergency stop | `TBD` | Hardwired NC latching mushroom button cutting motor bus + aux GPIO feedback |
| Sensors (ultrasonic/ToF/LiDAR, IR, IMU, env) | `TBD` | I2C / SPI / UART / GPIO (`TBD`) |
| Battery pack + BMS + main fuse | `TBD` | Chemistry, cell count, `V`, `Ah`, `C`-rating, low/critical cutoffs (`TBD`) |
| Voltage & current sensors | `TBD` | I2C / ADC (`TBD`); shunt/Hall rating & calibration (`TBD`) |
| Wheel encoders | `TBD` | Quadrature A/B → PCNT/GPIO (`TBD`); PPR/CPR (`TBD`) |
| Camera | `TBD` | CSI / USB / IP (`TBD`) → AI computer (never ESP32 JSON) |
| AI computer | `TBD` | UART / USB / Ethernet to ESP32; local network to server (`TBD`) |
| GPS | `TBD` | UART / I2C / USB (`TBD`) |

## GPIO Pin Map & Wiring

- **ESP32 GPIO pin map:** `TBD`
- **Power distribution / DC-DC rail diagram:** `TBD` (must isolate logic/AI rails from motor power sag)
- **Chassis dimensions, mass, payload, IP rating:** `TBD`

## Software Rules Tied to Hardware

- If a sensor/encoder/current monitor/fuel gauge/GPS/AI computer is **not** fitted, the rover must send `null` / `unavailable`, and the UI must show `Unavailable` (never `0` or guessed values).
- Physical E-stop cuts motor power directly; `control.estop_reset` must be rejected with `PHYSICAL_ESTOP_ENGAGED` while pressed.
