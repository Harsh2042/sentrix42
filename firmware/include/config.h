#pragma once
#include <stdint.h>

// SENTRIX v0.1 ESP32 DevKit configuration (NO MOTORS — built-in LED proxy only).
namespace sentrix {

constexpr const char* PROTOCOL_VERSION = "1.0";
constexpr const char* FW_VERSION = "0.1.0-esp32-led";

// Built-in LED on common ESP32 DevKit V1 boards (adjust if your board differs).
constexpr uint8_t STATUS_LED_PIN = 2;

// All hardware motor/sensor/E-stop pins remain TBD until parts are confirmed in docs/PIN_MAP.md.
// LEFT_MOTOR_PWM_PIN:   TBD
// LEFT_MOTOR_DIR_PIN:   TBD
// RIGHT_MOTOR_PWM_PIN:  TBD
// RIGHT_MOTOR_DIR_PIN:  TBD
// MOTOR_ENABLE_PIN:     TBD
// PHYSICAL_ESTOP_PIN:   TBD
// ULTRASONIC_TRIG_PIN:  TBD
// ULTRASONIC_ECHO_PIN:  TBD
// IR_SENSOR_PIN:        TBD
// BATTERY_ADC_PIN:      TBD

constexpr uint16_t WS_PORT = 4001;
constexpr const char* WS_PATH = "/ws/rover";

constexpr size_t MAX_MESSAGE_BYTES = 4096;
constexpr int MAX_SPEED_PCT = 80;
constexpr int MIN_LEASE_MS = 250;
constexpr int MAX_LEASE_MS = 500;
constexpr int DEFAULT_LEASE_MS = 300;
constexpr uint32_t ESTOP_RESET_COOLDOWN_MS = 2000;
constexpr uint32_t LED_ESTOP_BLINK_MS = 180;

// Telemetry emission intervals (ms) matching docs/messages.md
constexpr uint32_t MOTORS_INTERVAL_MS = 200;
constexpr uint32_t SLOW_TELEMETRY_INTERVAL_MS = 1000;

}  // namespace sentrix
