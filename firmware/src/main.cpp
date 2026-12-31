#include <Arduino.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <WebSocketsServer.h>
#include <WiFi.h>
#include <string.h>

#include "config.h"
#include "rover_core.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Missing firmware/include/secrets.h! Copy include/secrets.example.h to include/secrets.h and fill Wi-Fi + ROVER_AUTH_TOKEN."
#endif

namespace {

Preferences g_prefs;
WebSocketsServer g_ws(sentrix::WS_PORT);
sentrix::RoverCore g_core(sentrix::MAX_SPEED_PCT);

static const char* kAuthHeaders[] = {"X-Rover-Token"};

bool g_wsStarted = false;
bool g_hasActiveClient = false;
uint8_t g_activeClientNum = 0;
bool g_pendingAuthOk = false;
bool g_hasConnectedOnce = false;

uint64_t g_outSeq = 0;
uint32_t g_alertCounter = 1;
uint32_t g_restartCount = 0;
uint32_t g_reconnectCount = 0;
uint64_t g_lastCmdAtMs = 0;
uint32_t g_lastMotorsEmitMs = 0;
uint32_t g_lastSlowEmitMs = 0;
uint32_t g_lastWifiAttemptMs = 0;

uint64_t nextOutSeq() {
  g_outSeq += 1;
  return g_outSeq;
}

bool hasOnlyKeys(JsonObjectConst obj, const char* const* allowed, size_t count) {
  for (JsonPairConst kv : obj) {
    const char* key = kv.key().c_str();
    bool ok = false;
    for (size_t i = 0; i < count; ++i) {
      if (strcmp(key, allowed[i]) == 0) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
  }
  return true;
}

bool containsForbiddenKey(JsonVariantConst v, int depth = 0) {
  if (depth > 8) return false;
  if (v.is<JsonObjectConst>()) {
    for (JsonPairConst kv : v.as<JsonObjectConst>()) {
      if (sentrix::RoverCore::isForbiddenKey(kv.key().c_str())) {
        return true;
      }
      if (containsForbiddenKey(kv.value(), depth + 1)) {
        return true;
      }
    }
  } else if (v.is<JsonArrayConst>()) {
    for (JsonVariantConst item : v.as<JsonArrayConst>()) {
      if (containsForbiddenKey(item, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

void sendJsonEnvelope(const char* type,
                      const char* target,
                      const char* requestId,
                      const JsonDocument& payloadDoc) {
  if (!g_hasActiveClient) return;
  JsonDocument env;
  env["version"] = sentrix::PROTOCOL_VERSION;
  env["type"] = type;
  env["seq"] = nextOutSeq();
  env["timestamp"] = static_cast<uint64_t>(millis());
  env["source"] = "rover";
  env["target"] = target;
  if (requestId && requestId[0] != '\0') {
    env["request_id"] = requestId;
  }
  env["payload"] = payloadDoc.as<JsonVariantConst>();

  String out;
  serializeJson(env, out);
  if (out.length() > sentrix::MAX_MESSAGE_BYTES) {
    Serial.printf("[rover] Dropped oversized outbound message (%u bytes)\n",
                  static_cast<unsigned>(out.length()));
    return;
  }
  g_ws.sendTXT(g_activeClientNum, out);
}

void sendAck(const char* requestId,
             const char* commandType,
             bool accepted,
             const char* errorCode,
             const char* errorMessage,
             JsonDocument* resultDoc = nullptr) {
  JsonDocument payload;
  payload["command_type"] = commandType ? commandType : "unknown";
  payload["status"] = accepted ? "accepted" : "rejected";
  if (accepted) {
    payload["error_code"] = nullptr;
    payload["error_message"] = nullptr;
    if (resultDoc) {
      payload["result"] = resultDoc->as<JsonVariantConst>();
    }
  } else {
    payload["error_code"] = errorCode ? errorCode : "INVALID_PAYLOAD";
    payload["error_message"] = errorMessage ? errorMessage : "Command rejected.";
  }
  sendJsonEnvelope("command.ack", "server", requestId, payload);
}

void emitAlert(const char* eventName,
               const char* severity,
               const char* category,
               const char* code,
               const char* message,
               const char* sourceSubsystem,
               bool active,
               bool ackRequired) {
  JsonDocument p;
  char idBuf[40];
  snprintf(idBuf, sizeof(idBuf), "alrt-esp-%04lu",
           static_cast<unsigned long>(g_alertCounter++));
  const uint64_t nowMs = millis();
  p["alert_id"] = idBuf;
  p["event"] = eventName;
  p["severity"] = severity;
  p["category"] = category;
  p["code"] = code;
  p["message"] = message;
  p["source_subsystem"] = sourceSubsystem;
  p["active"] = active;
  p["ack_required"] = ackRequired;
  p["raised_at"] = nowMs;
  if (active) {
    p["cleared_at"] = nullptr;
    p["error_code"] = code;
  } else {
    p["cleared_at"] = nowMs;
    p["error_code"] = nullptr;
  }
  sendJsonEnvelope("telemetry.alerts", "server", nullptr, p);
}

void emitSystem() {
  const uint64_t nowMs = millis();
  JsonDocument p;
  p["online"] = true;
  p["state"] = g_core.estopLatched() ? "emergency" : "online";
  p["mode"] = g_core.modeString();
  p["fw_version"] = sentrix::FW_VERSION;
  p["uptime_s"] = static_cast<uint32_t>(nowMs / 1000ULL);
  p["restart_count"] = g_restartCount;
  p["estop_latched"] = g_core.estopLatched();
  p["physical_estop_engaged"] = nullptr;  // No physical E-stop switch wired yet (TBD)
  p["active_lease_remaining_ms"] = g_core.leaseRemainingMs(nowMs);
  p["clock_synced"] = false;
  p["free_heap_bytes"] = ESP.getFreeHeap();
  p["cpu_temp_c"] = nullptr;
  p["max_speed_pct"] = g_core.maxSpeedPct();
  p["error_code"] = g_core.estopLatched() ? "ESTOP_ACTIVE" : nullptr;
  sendJsonEnvelope("telemetry.system", "server", nullptr, p);
}

void emitNetwork() {
  const uint64_t nowMs = millis();
  JsonDocument p;
  const bool wifiOk = WiFi.status() == WL_CONNECTED;
  p["link_state"] = wifiOk ? "connected" : "disconnected";
  p["transport"] = "wifi";
  p["wifi_mode"] = "sta";
  if (wifiOk) {
    p["network_label"] = WiFi.SSID();
    p["ip_address"] = WiFi.localIP().toString();
    p["rssi_dbm"] = static_cast<int>(WiFi.RSSI());
  } else {
    p["network_label"] = nullptr;
    p["ip_address"] = nullptr;
    p["rssi_dbm"] = nullptr;
  }
  p["rtt_ms"] = nullptr;
  p["packet_loss_pct"] = nullptr;
  if (g_lastCmdAtMs > 0) {
    p["last_cmd_age_ms"] = static_cast<uint64_t>(nowMs - g_lastCmdAtMs);
  } else {
    p["last_cmd_age_ms"] = nullptr;
  }
  p["reconnect_count"] = g_reconnectCount;
  p["error_code"] = wifiOk ? nullptr : "COMM_LOSS";
  sendJsonEnvelope("telemetry.network", "server", nullptr, p);
}

void emitMotors() {
  // v0.1 uses built-in LED instead of physical motors. Output % reflects the LED proxy only.
  const uint64_t nowMs = millis();
  JsonDocument p;
  p["enabled"] = !g_core.estopLatched();
  p["estop_cut"] = g_core.estopLatched();
  p["brake_active"] = g_core.brakeActive();
  p["direction"] = g_core.direction();
  p["commanded_speed_pct"] = g_core.speedPct();
  p["left_duty_pct"] = g_core.leftOutputPct();
  p["right_duty_pct"] = g_core.rightOutputPct();
  p["left_output_pct"] = g_core.leftOutputPct();
  p["right_output_pct"] = g_core.rightOutputPct();
  p["encoders_installed"] = false;
  p["left_rpm"] = nullptr;
  p["right_rpm"] = nullptr;
  p["left_current_a"] = nullptr;
  p["right_current_a"] = nullptr;
  p["temp_c"] = nullptr;
  p["driver_fault"] = "unavailable";
  p["led_proxy_active"] = g_core.isLedActive(nowMs);
  p["error_code"] = g_core.estopLatched() ? "ESTOP_ACTIVE" : nullptr;
  sendJsonEnvelope("telemetry.motors", "server", nullptr, p);
}

void emitBatteryUnavailable() {
  // No battery voltage/current sensor installed yet — never invent values.
  JsonDocument p;
  p["status"] = "unavailable";
  p["voltage_v"] = nullptr;
  p["current_a"] = nullptr;
  p["power_w"] = nullptr;
  p["state_of_charge_pct"] = nullptr;
  p["charging_state"] = nullptr;
  p["temp_c"] = nullptr;
  p["error_code"] = "HARDWARE_UNAVAILABLE";
  sendJsonEnvelope("telemetry.battery", "server", nullptr, p);
}

void emitSensorsUnavailable() {
  // No ultrasonic/IR/GPS/temp sensors wired yet — report honestly as unavailable.
  JsonDocument p;
  p["status"] = "unavailable";
  p["ultrasonic"] = nullptr;
  p["ir"] = nullptr;
  p["gps"] = nullptr;
  p["environment"] = nullptr;
  p["updated_at_ms"].to<JsonObject>();
  p["error_code"] = "HARDWARE_UNAVAILABLE";
  sendJsonEnvelope("telemetry.sensors", "server", nullptr, p);
}

void emitStreamByName(const char* name) {
  if (strcmp(name, "system") == 0) emitSystem();
  else if (strcmp(name, "network") == 0) emitNetwork();
  else if (strcmp(name, "motors") == 0) emitMotors();
  else if (strcmp(name, "battery") == 0) emitBatteryUnavailable();
  else if (strcmp(name, "sensors") == 0) emitSensorsUnavailable();
  // camera and ai belong to separate services, not the ESP32.
}

void updateStatusLed(uint64_t nowMs) {
  digitalWrite(sentrix::STATUS_LED_PIN, g_core.isLedActive(nowMs) ? HIGH : LOW);
}

void handleCommand(const uint8_t* raw, size_t length) {
  const uint64_t nowMs = millis();
  if (length > sentrix::MAX_MESSAGE_BYTES) {
    sendAck(nullptr, nullptr, false, "MESSAGE_TOO_LARGE",
            "Message exceeds 4096 byte limit.");
    return;
  }

  JsonDocument doc;
  const DeserializationError err = deserializeJson(doc, raw, length);
  if (err || !doc.is<JsonObjectConst>()) {
    sendAck(nullptr, nullptr, false, "INVALID_PAYLOAD", "Malformed JSON message.");
    return;
  }

  JsonObjectConst root = doc.as<JsonObjectConst>();
  const char* reqIdRaw = root["request_id"].is<const char*>() ? root["request_id"].as<const char*>() : nullptr;
  const char* reqId = sentrix::RoverCore::isValidRequestId(reqIdRaw) ? reqIdRaw : nullptr;
  const char* cmdType = root["type"].is<const char*>() ? root["type"].as<const char*>() : nullptr;

  if (containsForbiddenKey(root)) {
    sendAck(reqId, cmdType, false, "FORBIDDEN_FIELD",
            "Credential-bearing field is forbidden in messages.");
    return;
  }

  static const char* const kEnvKeys[] = {
      "version", "type", "seq", "timestamp", "source", "target", "request_id", "payload"};
  if (!hasOnlyKeys(root, kEnvKeys, sizeof(kEnvKeys) / sizeof(kEnvKeys[0]))) {
    sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Unexpected envelope field.");
    return;
  }

  const char* version = root["version"].is<const char*>() ? root["version"].as<const char*>() : nullptr;
  if (!version || strcmp(version, sentrix::PROTOCOL_VERSION) != 0) {
    sendAck(reqId, cmdType, false,
            version ? "UNSUPPORTED_VERSION" : "INVALID_PAYLOAD",
            "Expected protocol version \"1.0\".");
    return;
  }

  if (!cmdType || !reqId || !root["seq"].is<uint64_t>() ||
      !root["timestamp"].is<uint64_t>() || !root["payload"].is<JsonObjectConst>()) {
    sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Missing or invalid envelope field.");
    return;
  }

  const bool isEstop = strcmp(cmdType, "control.estop") == 0;
  const uint64_t seq = root["seq"].as<uint64_t>();
  const char* seqErr = g_core.checkSeq(seq, isEstop);
  if (seqErr) {
    sendAck(reqId, cmdType, false, seqErr, "Invalid or repeated sequence number.");
    return;
  }
  g_core.commitSeq(seq);
  g_lastCmdAtMs = nowMs;

  JsonObjectConst p = root["payload"].as<JsonObjectConst>();

  if (strcmp(cmdType, "control.move") == 0) {
    static const char* const kKeys[] = {"direction", "speed_pct", "lease_ms"};
    if (!hasOnlyKeys(p, kKeys, 3) || !p["direction"].is<const char*>() ||
        !p["speed_pct"].is<double>() || !p["lease_ms"].is<int>()) {
      sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Invalid control.move payload.");
      return;
    }
    const char* dir = p["direction"].as<const char*>();
    const double sp = p["speed_pct"].as<double>();
    const int lease = p["lease_ms"].as<int>();
    const sentrix::CommandResult res = g_core.applyMove(dir, sp, lease, nowMs);
    if (!res.accepted) {
      sendAck(reqId, cmdType, false, res.errorCode, res.errorMessage);
      return;
    }
    JsonDocument result;
    result["applied_direction"] = g_core.direction();
    result["applied_speed_pct"] = g_core.speedPct();
    result["lease_expires_at"] = nowMs + g_core.leaseRemainingMs(nowMs);
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    updateStatusLed(nowMs);
    emitMotors();
    return;
  }

  if (strcmp(cmdType, "control.stop") == 0) {
    static const char* const kKeys[] = {"reason", "brake_mode"};
    if (!hasOnlyKeys(p, kKeys, 2) || !p["reason"].is<const char*>()) {
      sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Invalid control.stop payload.");
      return;
    }
    const sentrix::CommandResult res = g_core.applyStop(p["reason"].as<const char*>());
    if (!res.accepted) {
      sendAck(reqId, cmdType, false, res.errorCode, res.errorMessage);
      return;
    }
    JsonDocument result;
    result["direction"] = "none";
    result["commanded_speed_pct"] = 0;
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    updateStatusLed(nowMs);
    emitMotors();
    return;
  }

  if (isEstop) {
    static const char* const kKeys[] = {"reason", "note"};
    if (!hasOnlyKeys(p, kKeys, 2) || !p["reason"].is<const char*>()) {
      sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Invalid control.estop payload.");
      return;
    }
    const sentrix::CommandResult res = g_core.triggerEstop(p["reason"].as<const char*>());
    if (!res.accepted) {
      sendAck(reqId, cmdType, false, res.errorCode, res.errorMessage);
      return;
    }
    JsonDocument result;
    result["estop_latched"] = true;
    result["mode"] = "emergency";
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    updateStatusLed(nowMs);
    emitAlert("raised", res.alertSeverity, res.alertCategory, res.alertCode,
              res.alertMessage, "system", true, true);
    emitSystem();
    emitMotors();
    return;
  }

  if (strcmp(cmdType, "control.estop_reset") == 0) {
    static const char* const kKeys[] = {"confirm", "reason"};
    if (!hasOnlyKeys(p, kKeys, 2) || !p["confirm"].is<bool>()) {
      sendAck(reqId, cmdType, false, "INVALID_PAYLOAD",
              "Invalid control.estop_reset payload.");
      return;
    }
    const sentrix::CommandResult res =
        g_core.resetEstop(p["confirm"].as<bool>(), false, nowMs);
    if (!res.accepted) {
      sendAck(reqId, cmdType, false, res.errorCode, res.errorMessage);
      return;
    }
    JsonDocument result;
    result["estop_latched"] = false;
    result["mode"] = "standby";
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    updateStatusLed(nowMs);
    emitAlert("cleared", res.alertSeverity, res.alertCategory, res.alertCode,
              res.alertMessage, "system", false, false);
    emitSystem();
    emitMotors();
    return;
  }

  if (strcmp(cmdType, "mode.set") == 0) {
    static const char* const kKeys[] = {"mode", "reason"};
    if (!hasOnlyKeys(p, kKeys, 2) || !p["mode"].is<const char*>()) {
      sendAck(reqId, cmdType, false, "INVALID_MODE", "Invalid mode.set payload.");
      return;
    }
    const sentrix::CommandResult res =
        g_core.setMode(p["mode"].as<const char*>(), nowMs);
    if (!res.accepted) {
      sendAck(reqId, cmdType, false, res.errorCode, res.errorMessage);
      return;
    }
    JsonDocument result;
    result["mode"] = g_core.modeString();
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    updateStatusLed(nowMs);
    emitSystem();
    emitMotors();
    return;
  }

  if (strcmp(cmdType, "system.ping") == 0) {
    static const char* const kKeys[] = {"nonce"};
    if (!hasOnlyKeys(p, kKeys, 1) || !p["nonce"].is<const char*>() ||
        !sentrix::RoverCore::isValidNonce(p["nonce"].as<const char*>())) {
      sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Invalid system.ping nonce.");
      return;
    }
    JsonDocument result;
    result["nonce"] = p["nonce"].as<const char*>();
    result["rover_uptime_ms"] = nowMs;
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    return;
  }

  if (strcmp(cmdType, "telemetry.request") == 0) {
    static const char* const kKeys[] = {"streams", "max_age_ms"};
    if (!hasOnlyKeys(p, kKeys, 2) || !p["streams"].is<JsonArrayConst>()) {
      sendAck(reqId, cmdType, false, "INVALID_STREAM", "Invalid telemetry.request.");
      return;
    }
    JsonArrayConst streams = p["streams"].as<JsonArrayConst>();
    if (streams.size() == 0) {
      sendAck(reqId, cmdType, false, "INVALID_STREAM", "streams cannot be empty.");
      return;
    }
    JsonDocument result;
    sendAck(reqId, cmdType, true, nullptr, nullptr, &result);
    if (streams.size() == 1 && streams[0].is<const char*>() &&
        strcmp(streams[0].as<const char*>(), "all") == 0) {
      emitSystem();
      emitNetwork();
      emitMotors();
      emitBatteryUnavailable();
      emitSensorsUnavailable();
    } else {
      for (JsonVariantConst s : streams) {
        if (s.is<const char*>()) {
          emitStreamByName(s.as<const char*>());
        }
      }
    }
    return;
  }

  sendAck(reqId, cmdType, false, "INVALID_PAYLOAD", "Unsupported command type.");
}

bool validateHttpHeader(String headerName, String headerValue) {
  // links2004/WebSockets invokes this callback for every non-WS header (Host, User-Agent, etc.)
  // and intercepts "Authorization" internally for Basic auth only, so we use "X-Rover-Token".
  if (!headerName.equalsIgnoreCase("X-Rover-Token")) {
    return true;
  }
  String provided = headerValue;
  provided.trim();
  const bool ok = sentrix::constantTimeEquals(provided.c_str(), ROVER_AUTH_TOKEN);
  g_pendingAuthOk = ok;
  if (!ok) {
    Serial.println("[rover] Rejected WS handshake: invalid token.");
  }
  return ok;
}

void onWebSocketEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_CONNECTED: {
      // Defense-in-depth: reject clients missing X-Rover-Token or trying to open a second link.
      const bool authOk = g_pendingAuthOk;
      g_pendingAuthOk = false;
      if (!authOk) {
        Serial.printf("[rover] Disconnecting unauthenticated client #%u.\n", num);
        g_ws.disconnect(num);
        return;
      }
      if (g_hasActiveClient && num != g_activeClientNum) {
        Serial.printf("[rover] Refusing second client #%u (link already held by #%u).\n",
                      num, g_activeClientNum);
        g_ws.disconnect(num);
        return;
      }
      g_hasActiveClient = true;
      g_activeClientNum = num;
      g_outSeq = 0;
      g_core.onClientConnected();
      if (g_hasConnectedOnce) {
        g_reconnectCount += 1;
      }
      g_hasConnectedOnce = true;
      Serial.printf("[rover] Authorized server connected (client #%u).\n", num);
      emitSystem();
      emitNetwork();
      emitMotors();
      emitBatteryUnavailable();
      emitSensorsUnavailable();
      break;
    }

    case WStype_DISCONNECTED: {
      // Ignore disconnects from rejected duplicate/unauthorized clients.
      if (!g_hasActiveClient || num != g_activeClientNum) {
        return;
      }
      g_hasActiveClient = false;
      const uint64_t nowMs = millis();
      g_core.onClientDisconnected(nowMs);
      updateStatusLed(nowMs);
      Serial.printf("[rover] Server disconnected (client #%u); LED/output stopped.\n", num);
      break;
    }

    case WStype_TEXT:
      if (!g_hasActiveClient || num != g_activeClientNum) {
        return;
      }
      handleCommand(payload, length);
      break;

    default:
      break;
  }
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;
  const uint32_t nowMs = millis();
  if (g_lastWifiAttemptMs > 0 && nowMs - g_lastWifiAttemptMs < 5000) return;
  g_lastWifiAttemptMs = nowMs;
  Serial.printf("[rover] Connecting to Wi-Fi SSID \"%s\" ...\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

}  // namespace

void setup() {
  pinMode(sentrix::STATUS_LED_PIN, OUTPUT);
  digitalWrite(sentrix::STATUS_LED_PIN, LOW);  // Always start stopped / OFF.

  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.printf("[rover] SENTRIX ESP32 v%s (no motors — built-in LED GPIO %u)\n",
                sentrix::FW_VERSION, sentrix::STATUS_LED_PIN);

  if (sentrix::isPlaceholderSecret(ROVER_AUTH_TOKEN)) {
    Serial.println("[rover] ERROR: ROVER_AUTH_TOKEN in secrets.h is empty or placeholder (<16 chars).");
    Serial.println("[rover] WebSocket server will NOT start for safety.");
    return;
  }

  g_prefs.begin("sentrix", false);
  g_restartCount = g_prefs.getUInt("restarts", 0) + 1;
  g_prefs.putUInt("restarts", g_restartCount);
  g_prefs.end();

  ensureWifiConnected();
  uint32_t startWait = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startWait < 15000) {
    delay(250);
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[rover] Wi-Fi connected. IP: %s | WS: ws://%s:%u%s\n",
                  WiFi.localIP().toString().c_str(),
                  WiFi.localIP().toString().c_str(),
                  sentrix::WS_PORT,
                  sentrix::WS_PATH);
  } else {
    Serial.println("[rover] Wi-Fi not connected yet; will retry in loop().");
  }

  g_ws.onValidateHttpHeader(validateHttpHeader, kAuthHeaders, 1);
  g_ws.begin();
  g_ws.onEvent(onWebSocketEvent);
  // Drop half-open/dead backend links quickly (~4 s) so the reconnecting server can reclaim the single-client slot.
  // Motion stops independently within lease_ms (default 300 ms) via g_core.tickLease().
  g_ws.enableHeartbeat(1500, 1000, 2);
  g_wsStarted = true;
}

void loop() {
  ensureWifiConnected();
  if (!g_wsStarted) {
    delay(500);
    return;
  }

  g_ws.loop();

  const uint64_t nowMs = millis();
  if (WiFi.status() != WL_CONNECTED && g_hasActiveClient) {
    g_core.onClientDisconnected(nowMs);
    g_ws.disconnect(g_activeClientNum);
    g_hasActiveClient = false;
    updateStatusLed(nowMs);
    Serial.println("[rover] Wi-Fi lost; disconnected active link and stopped output immediately.");
  }

  if (g_core.tickLease(nowMs)) {
    updateStatusLed(nowMs);
    emitAlert("raised", "warning", "safety", "LEASE_EXPIRED",
              "control.move lease expired; output stopped.", "motors", true, false);
    emitMotors();
    emitSystem();
  }

  updateStatusLed(nowMs);

  if (!g_hasActiveClient) {
    return;
  }

  if (nowMs - g_lastMotorsEmitMs >= sentrix::MOTORS_INTERVAL_MS) {
    g_lastMotorsEmitMs = static_cast<uint32_t>(nowMs);
    emitMotors();
  }

  if (nowMs - g_lastSlowEmitMs >= sentrix::SLOW_TELEMETRY_INTERVAL_MS) {
    g_lastSlowEmitMs = static_cast<uint32_t>(nowMs);
    emitSystem();
    emitNetwork();
    emitBatteryUnavailable();
    emitSensorsUnavailable();
  }
}
