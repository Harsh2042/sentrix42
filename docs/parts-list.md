# Sentrix 2 — Hardware Parts List (Phase 1)

> **Scope:** Phase 1 hardware inventory and selection requirements (no app code, no purchases finalized).
>
> Unknown models, part numbers, ratings, quantities (where chassis-dependent), and costs are intentionally marked **`TBD`**.

---

## 1. Master Bill of Materials (Core 11 Categories)

| # | Category | Model / Part No. | Qty | Key Target Interface | Voltage / Rating | Cost | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ESP32 board | `TBD` | 1 | Wi-Fi / UART / I2C / SPI / PWM / PCNT / GPIO | 3.3 V logic (input `TBD`) | `TBD` | `TBD` |
| 2 | Motor driver | `TBD` | `TBD` | PWM+DIR or UART/CAN (`TBD`) | `TBD` (must exceed motor stall rating) | `TBD` | `TBD` |
| 3 | Motors | `TBD` | `TBD` (2WD or 4WD) | Driven via motor driver | `TBD` V / `TBD` A stall | `TBD` | `TBD` |
| 4 | Physical emergency stop | `TBD` | 1 | Hardwired NC safety path + optional GPIO aux sense | Rated for DC motor bus (`TBD`) | `TBD` | `TBD` |
| 5 | Sensors (range, IMU, env) | `TBD` | `TBD` | I2C / UART / SPI / GPIO (`TBD`) | `TBD` (3.3 V compatible or shifted) | `TBD` | `TBD` |
| 6 | Battery | `TBD` | 1 pack (`TBD`) | Main power bus w/ BMS + fuse | Chemistry / `V` / `Ah` / `C` = `TBD` | `TBD` | `TBD` |
| 7 | Voltage and current sensors | `TBD` | `TBD` (1 main + opt. per-motor) | I2C / ADC (`TBD`) | Rated above peak bus `V` & `A` (`TBD`) | `TBD` | `TBD` |
| 8 | Wheel encoders | `TBD` | `TBD` (match driven wheels) | Quadrature A/B → ESP32 PCNT/GPIO | `TBD` (3.3 V logic or shifted) | `TBD` | `TBD` |
| 9 | Camera | `TBD` | 1 (`TBD`) | CSI / USB / IP (`TBD`, to AI computer) | `TBD` | `TBD` | `TBD` |
| 10 | AI computer | `TBD` | 1 | UART/USB-serial/Ethernet to ESP32; network to server | `TBD` V / `TBD` W peak | `TBD` | `TBD` |
| 11 | GPS | `TBD` | 1 | UART / I2C / USB (`TBD`) | `TBD` (3.3 V or 5 V `TBD`) | `TBD` | `TBD` |

---

## 2. Detailed Category Specifications & Selection Notes

### 2.1 ESP32 Board
- **Model:** `TBD`
- **Manufacturer / Supplier:** `TBD`
- **Role:** Real-time low-level controller (motor PWM, `control.move` lease enforcement, software E-stop latch, encoder counting, power/sensor reading, hardware watchdog).
- **Requirements / Selection Criteria:**
  - Exact ESP32 family/module: `TBD`
  - Flash / PSRAM: `TBD`
  - Hardware timers / MCPWM / LEDC for motor control + PCNT (pulse counter) or interrupt-capable pins for quadrature encoders
  - Hardware watchdog timer & brownout detector enabled
  - 3.3 V logic only (level shifting required for any 5 V peripherals)
  - External antenna option if enclosed in metal chassis (`TBD`)

### 2.2 Motor Driver
- **Model:** `TBD`
- **Quantity:** `TBD` (depends on 2WD vs 4WD and dual-channel vs single-channel driver)
- **Role:** Executes commanded speed/direction from ESP32 and supports safe disable/brake.
- **Requirements / Selection Criteria:**
  - Control interface: `TBD` (PWM + DIR, UART, or CAN)
  - Continuous current & peak/stall current ratings: `TBD` (recommended headroom ≥ 1.5–2× motor stall current)
  - Supply voltage range matched to fully charged battery pack (`TBD`)
  - Hardware enable/disable line interlocked with physical E-stop
  - Built-in overcurrent, overtemperature, and undervoltage protection (feeds `telemetry.motors.channels[].fault`)
  - Regenerative braking / back-EMF clamping compatibility with battery/BMS (`TBD`)

### 2.3 Motors
- **Model:** `TBD`
- **Quantity:** `TBD` (2 or 4 driven wheels; chassis drive type `TBD` — determines `pivot_left`/`pivot_right` support in [messages.md](./messages.md))
- **Type:** `TBD` (brushed DC geared, BLDC geared, or hub motor)
- **Requirements / Selection Criteria:**
  - Nominal voltage, no-load RPM, rated torque, rated current, stall current: `TBD`
  - Target rover mass, wheel diameter, slope grade, and max safe linear speed (`m/s` mapping for `speed_pct`): `TBD`
  - Mechanical coupling/shaft fit for wheel encoders (`TBD`)

### 2.4 Physical Emergency Stop
- **Model:** `TBD`
- **Quantity:** 1 (accessible from exterior top/rear of rover)
- **Role:** Hardware-level safety cutoff independent of ESP32, AI computer, server, and Wi-Fi.
- **Requirements / Selection Criteria:**
  - Latching red mushroom push-button on yellow collar, twist- or key-to-release (`TBD`)
  - Contact type: Normally Closed (NC) wired to cut **motor power bus** directly or via DC-rated safety relay/contactor (`TBD` — DC arcing rating must match battery voltage and peak current)
  - Auxiliary feedback contact (NO/NC) wired to ESP32 GPIO so `physical_estop_engaged` in `telemetry.system` reflects actual button state
  - Enclosure / IP rating: `TBD`
  - **Safety rule:** Software `control.estop_reset` cannot override or energize motors while the physical E-stop is engaged.

### 2.5 Sensors (Range / Obstacle, IMU, Environment)
*(Power sensors, wheel encoders, and GPS are listed separately in Sections 2.7, 2.8, and 2.11.)*

| Sub-type | Model | Qty | Interface | Notes |
| --- | --- | --- | --- | --- |
| Range / Obstacle sensors (ultrasonic, ToF, or 1D/2D LiDAR) | `TBD` | `TBD` | `TBD` | Placement (front/rear/side), min/max range (`m`), and weather resistance `TBD` |
| IMU (accelerometer + gyroscope; optional magnetometer) | `TBD` | 1 (`TBD`) | I2C / SPI (`TBD`) | Feeds `telemetry.sensors.imu` (`roll`, `pitch`, `yaw`, `accel`, `gyro`); keep away from motor magnets/high-current traces |
| Environment sensor (temp / humidity) | `TBD` | `TBD` | I2C / 1-Wire (`TBD`) | Optional enclosure/ambient monitoring feeding `telemetry.sensors.environment` |

### 2.6 Battery
- **Model / Pack:** `TBD`
- **Chemistry:** `TBD` (e.g., LiFePO4, Li-ion, LiPo, SLA)
- **Configuration & Nominal Voltage:** `TBD` (cell count `TBD`)
- **Capacity:** `TBD` (`Ah` / `Wh` — size for target runtime across motors + AI computer + ESP32 + sensors)
- **Discharge Rating:** `TBD` (continuous & peak amps covering stall current + AI computer peak)
- **BMS & Safety:** Integrated BMS with over-voltage, under-voltage, over-current, short-circuit, and thermal protection (`TBD`); dedicated matched charger (`TBD`); inline main fuse/breaker (`TBD`)
- **Thresholds (for `telemetry.battery`):** Low warning voltage `TBD` V; critical cutoff voltage `TBD` V; max safe temperature `TBD` °C
- **Isolation note:** Use separate regulated DC-DC rails for logic/ESP32/AI computer vs motor bus to prevent motor-induced brownouts.

### 2.7 Voltage and Current Sensors

| Sub-type | Model | Qty | Interface | Notes |
| --- | --- | --- | --- | --- |
| Main battery voltage & current monitor | `TBD` | 1 | I2C / ADC (`TBD`) | Shunt or Hall-effect (`TBD`); must cover peak pack voltage & surge current; feeds `telemetry.battery` |
| Per-motor / per-driver current sensor (optional) | `TBD` | `TBD` | I2C / ADC (`TBD`) | Detects stall/overcurrent per channel; feeds `telemetry.motors.channels[].current_a` |

- **Requirements:** Known shunt resistance/calibration factor (`TBD`), safe ADC input scaling for ESP32 (max 3.3 V on pins unless external ADC used), thermal derating for shunt resistor.

### 2.8 Wheel Encoders
- **Model:** `TBD`
- **Quantity:** `TBD` (match driven wheels)
- **Type:** `TBD` (magnetic Hall-effect or optical quadrature A/B)
- **Requirements / Selection Criteria:**
  - Resolution (PPR / CPR at motor vs wheel shaft): `TBD`
  - Supply voltage & output type (open-collector vs push-pull): `TBD` (use level shifting or dividers if output > 3.3 V)
  - Calibration needed to convert `encoder_ticks` → `rpm` and `distance_m` (`telemetry.motors`)
  - Shielded/twisted wiring recommended to reduce motor PWM noise

### 2.9 Camera
- **Model:** `TBD`
- **Quantity:** 1 (`TBD` — front primary; optional rear/stereo `TBD`)
- **Interface:** `TBD` (CSI, USB, or Ethernet/IP — connected to AI computer, **not** ESP32)
- **Requirements / Selection Criteria:**
  - Resolution, FPS, field of view (FOV), low-light/IR capability: `TBD`
  - Stream protocol: `TBD` (`webrtc`, `rtsp`, or `mjpeg` reported in `telemetry.camera.stream_protocol`)
  - Power draw and mount/vibration damping: `TBD`
  - **Protocol rule:** Video frames travel on a separate media stream; never embedded inside JSON messages.

### 2.10 AI Computer
- **Model:** `TBD`
- **Quantity:** 1
- **Role:** Runs perception/detection models, handles camera encoding/streaming, optional autonomous planning (reports status & compact detections in `telemetry.ai`), and bridges/coordinates high-level link to server if ESP32 does not connect directly (`TBD`).
- **Requirements / Selection Criteria:**
  - Compute target (CPU / GPU / NPU TOPS), RAM, storage: `TBD`
  - Cooling (passive heatsink vs fan) & max ambient operating temp: `TBD`
  - Power budget & regulated DC-DC supply voltage: `TBD`
  - Link to ESP32: `TBD` (UART, USB-serial, or Ethernet)
  - Network link to server: `TBD` (Wi-Fi, Ethernet, or cellular — credentials stored out-of-band, never in messages)

### 2.11 GPS
- **Model:** `TBD`
- **Quantity:** 1
- **Interface:** `TBD` (UART, I2C, or USB)
- **Requirements / Selection Criteria:**
  - Supported constellations (GPS/GLONASS/Galileo/BeiDou) & accuracy class (standard / DGPS / RTK): `TBD`
  - Update rate (target ≥ 1 Hz to match `telemetry.sensors.gps` cadence): `TBD`
  - Antenna type (internal ceramic vs external active patch) & clear sky mounting away from AI/motor EMI: `TBD`
  - Note: Also provides UTC time source candidate when internet NTP is unavailable (`clock_synced`).

---

## 3. Supporting Integration Items (Non-Core, TBD)

Not listed in the core 11 categories, but required before Phase 2 hardware assembly:

| Item | Model / Rating | Qty | Notes |
| --- | --- | --- | --- |
| Main fuse / DC circuit breaker | `TBD` | 1+ | Sized to protect main battery wiring |
| Safety relay / DC contactor | `TBD` | 1 | Used if physical E-stop drives coil instead of switching motor bus directly |
| DC-DC buck converters (logic, 5 V, AI rail) | `TBD` | `TBD` | Keeps ESP32 / AI / sensors isolated from motor sag |
| Chassis, wheels, frame & enclosure | `TBD` | 1 set | Defines 2WD/4WD, payload, mounting, and IP rating |
| Wiring harness, connectors, ferrules, heat-shrink | `TBD` | 1 set | Rated for peak current + vibration |
| Status LEDs / audible buzzer | `TBD` | `TBD` | Local indication for E-stop, low battery, and autonomous mode |
| Logic level shifters | `TBD` | `TBD` | If any 5 V sensor/encoder connects to 3.3 V ESP32 |

---

## 4. Mapping to Protocol (`docs/messages.md`)

| Hardware Category | Primary Protocol Messages |
| --- | --- |
| ESP32 board | `control.move`, `control.stop`, `control.estop`, `control.estop_reset`, `mode.set`, `system.ping`, `telemetry.system`, `telemetry.alerts` |
| Motor driver & Motors | `control.move`, `control.stop`, `control.estop`, `telemetry.motors`, `telemetry.alerts` |
| Physical emergency stop | `telemetry.system.physical_estop_engaged`, `control.estop_reset` guard (`PHYSICAL_ESTOP_ENGAGED`), `telemetry.alerts` |
| Sensors (range, IMU, env) | `telemetry.sensors`, `telemetry.alerts` |
| Battery | `telemetry.battery`, motion/reset guards (`BATTERY_CRITICAL`), `telemetry.alerts` |
| Voltage and current sensors | `telemetry.battery`, `telemetry.motors` (`current_a`), `OVERCURRENT_FAULT` |
| Wheel encoders | `telemetry.motors` (`rpm`, `encoder_ticks`, `distance_m`, `ENCODER_FAULT`) |
| Camera | `telemetry.camera` (metadata only; media stream separate) |
| AI computer | `telemetry.ai`, `mode.set` (`autonomous` guard), `telemetry.alerts` |
| GPS | `telemetry.sensors.gps` (`GPS_NO_FIX`), optional clock sync |

---

## 5. Pre-Order Verification Checklist (Phase 1 Exit Criteria)

- [ ] Chassis drivetrain confirmed (2WD / 4WD / steering) and max safe speed determined.
- [ ] Motor stall current & voltage confirmed; motor driver rated with ≥ 1.5–2× headroom.
- [ ] Battery chemistry, cell count, BMS limits, fuse rating, and low/critical cutoff voltages documented (update `docs/messages.md` limits).
- [ ] Physical E-stop DC breaking capacity verified (directly or via DC contactor) to cut motor power independently of software.
- [ ] All logic interfaces checked for 3.3 V ESP32 compatibility (level shifting identified where needed).
- [ ] Total continuous & peak power budget calculated across motors, AI computer, ESP32, camera, GPS, and sensors.
- [ ] Physical layout separates high-current motor wiring from IMU, GPS antenna, and encoder lines.
- [ ] All `TBD` entries replaced with verified part numbers, datasheets, and supplier links.
