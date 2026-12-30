#include "rover_core.h"

#include <ctype.h>
#include <math.h>
#include <string.h>

namespace sentrix {

namespace {

int clampPct(int v) {
  if (v < 0) return 0;
  if (v > 100) return 100;
  return v;
}

bool equalsIgnoreCase(const char* a, const char* b) {
  if (!a || !b) return false;
  while (*a && *b) {
    if (tolower(static_cast<unsigned char>(*a)) != tolower(static_cast<unsigned char>(*b))) {
      return false;
    }
    ++a;
    ++b;
  }
  return *a == '\0' && *b == '\0';
}

CommandResult okResult() {
  return {true, nullptr, nullptr, false, nullptr, nullptr, nullptr, nullptr};
}

CommandResult errResult(const char* code, const char* msg) {
  return {false, code, msg, false, nullptr, nullptr, nullptr, nullptr};
}

}  // namespace

bool constantTimeEquals(const char* a, const char* b) {
  if (!a || !b) return false;
  const size_t lenA = strlen(a);
  const size_t lenB = strlen(b);
  const size_t maxLen = lenA > lenB ? lenA : lenB;
  volatile unsigned char diff = static_cast<unsigned char>(lenA ^ lenB);
  for (size_t i = 0; i < maxLen; ++i) {
    const unsigned char ca = i < lenA ? static_cast<unsigned char>(a[i]) : 0;
    const unsigned char cb = i < lenB ? static_cast<unsigned char>(b[i]) : 0;
    diff |= static_cast<unsigned char>(ca ^ cb);
  }
  return diff == 0;
}

bool isPlaceholderSecret(const char* token) {
  if (!token) return true;
  const size_t len = strlen(token);
  if (len < 16) return true;
  return strncmp(token, "CHANGE_ME", 9) == 0 || strncmp(token, "YOUR_", 5) == 0;
}

RoverCore::RoverCore(int maxSpeedPct) : maxSpeedPct_(clampPct(maxSpeedPct)) {}

void RoverCore::setMaxSpeedPct(int limitPct) {
  maxSpeedPct_ = clampPct(limitPct);
}

void RoverCore::onClientConnected() {
  // Never replay old commands; each new WebSocket link starts sequence tracking at 0.
  lastInSeq_ = 0;
}

void RoverCore::stopMotion() {
  strncpy(direction_, "none", sizeof(direction_) - 1);
  direction_[sizeof(direction_) - 1] = '\0';
  speedPct_ = 0.0;
  leftOutputPct_ = 0;
  rightOutputPct_ = 0;
  leaseExpiresAtMs_ = 0;
  brakeActive_ = true;
}

bool RoverCore::onClientDisconnected(uint64_t /*nowMs*/) {
  const bool wasMoving = speedPct_ > 0.0 || leaseExpiresAtMs_ > 0;
  stopMotion();
  lastInSeq_ = 0;
  return wasMoving;
}

bool RoverCore::tickLease(uint64_t nowMs) {
  if (leaseExpiresAtMs_ > 0 && nowMs >= leaseExpiresAtMs_) {
    stopMotion();
    return true;
  }
  return false;
}

const char* RoverCore::checkSeq(uint64_t seq, bool isEstop) {
  if (seq < 1) return "INVALID_PAYLOAD";
  if (isEstop) return nullptr;
  if (seq == lastInSeq_) return "DUPLICATE_SEQ";
  if (seq < lastInSeq_) return "OUT_OF_ORDER_SEQ";
  return nullptr;
}

void RoverCore::commitSeq(uint64_t seq) {
  if (seq > lastInSeq_) {
    lastInSeq_ = seq;
  }
}

const char* RoverCore::modeString() const {
  switch (mode_) {
    case RoverMode::Standby: return "standby";
    case RoverMode::Manual: return "manual";
    case RoverMode::Monitoring: return "monitoring";
    case RoverMode::Assisted: return "assisted";
    case RoverMode::Diagnostic: return "diagnostic";
    case RoverMode::Emergency: return "emergency";
    case RoverMode::Autonomous: return "autonomous";
    default: return "standby";
  }
}

uint32_t RoverCore::leaseRemainingMs(uint64_t nowMs) const {
  if (leaseExpiresAtMs_ == 0 || nowMs >= leaseExpiresAtMs_) return 0;
  return static_cast<uint32_t>(leaseExpiresAtMs_ - nowMs);
}

bool RoverCore::isLedActive(uint64_t nowMs) const {
  if (estopLatched_) {
    return ((nowMs / LED_ESTOP_BLINK_MS) % 2ULL) == 0ULL;
  }
  return speedPct_ > 0.0 && leaseExpiresAtMs_ > 0 && nowMs < leaseExpiresAtMs_;
}

bool RoverCore::isAllowedDirection(const char* dir) {
  if (!dir) return false;
  return strcmp(dir, "forward") == 0 ||
         strcmp(dir, "backward") == 0 ||
         strcmp(dir, "left") == 0 ||
         strcmp(dir, "right") == 0 ||
         strcmp(dir, "pivot_left") == 0 ||
         strcmp(dir, "pivot_right") == 0;
}

bool RoverCore::isAllowedStopReason(const char* reason) {
  if (!reason) return false;
  return strcmp(reason, "operator_release") == 0 ||
         strcmp(reason, "operator_button") == 0 ||
         strcmp(reason, "mode_change") == 0 ||
         strcmp(reason, "lease_expired") == 0 ||
         strcmp(reason, "link_loss") == 0 ||
         strcmp(reason, "obstacle_detected") == 0 ||
         strcmp(reason, "other") == 0;
}

bool RoverCore::isAllowedEstopReason(const char* reason) {
  if (!reason) return false;
  return strcmp(reason, "operator_estop") == 0 ||
         strcmp(reason, "collision_risk") == 0 ||
         strcmp(reason, "runaway_detected") == 0 ||
         strcmp(reason, "thermal_fault") == 0 ||
         strcmp(reason, "battery_fault") == 0 ||
         strcmp(reason, "comm_loss") == 0 ||
         strcmp(reason, "watchdog_trip") == 0 ||
         strcmp(reason, "other") == 0;
}

bool RoverCore::isForbiddenKey(const char* key) {
  static const char* const kForbidden[] = {
      "password", "passwd", "pwd", "secret", "token", "api_key",
      "apikey", "wifi_psk", "psk", "authorization", "private_key",
      "cookie", "bearer",
  };
  for (const char* bad : kForbidden) {
    if (equalsIgnoreCase(key, bad)) return true;
  }
  return false;
}

bool RoverCore::isValidRequestId(const char* id) {
  if (!id) return false;
  const size_t len = strlen(id);
  if (len < 8 || len > 64) return false;
  for (size_t i = 0; i < len; ++i) {
    const unsigned char c = static_cast<unsigned char>(id[i]);
    if (!isalnum(c) && c != '_' && c != '-') return false;
  }
  return true;
}

bool RoverCore::isValidNonce(const char* nonce) {
  if (!nonce) return false;
  const size_t len = strlen(nonce);
  if (len < 4 || len > 32) return false;
  for (size_t i = 0; i < len; ++i) {
    const unsigned char c = static_cast<unsigned char>(nonce[i]);
    if (!isalnum(c) && c != '_' && c != '-') return false;
  }
  return true;
}

bool RoverCore::isAllowedModeName(const char* modeName) {
  if (!modeName) return false;
  return strcmp(modeName, "standby") == 0 ||
         strcmp(modeName, "manual") == 0 ||
         strcmp(modeName, "monitoring") == 0 ||
         strcmp(modeName, "assisted") == 0 ||
         strcmp(modeName, "diagnostic") == 0 ||
         strcmp(modeName, "autonomous") == 0;
}

CommandResult RoverCore::applyMove(const char* direction, double speedPct, int leaseMs, uint64_t nowMs) {
  if (estopLatched_) {
    return errResult("ESTOP_ACTIVE", "Motion rejected while software E-stop is latched.");
  }
  if (mode_ != RoverMode::Manual && mode_ != RoverMode::Assisted) {
    return errResult("INVALID_MODE", "Movement allowed only in manual or assisted mode.");
  }
  if (!isAllowedDirection(direction)) {
    return errResult("INVALID_DIRECTION", "Invalid movement direction.");
  }
  if (!isfinite(speedPct) || speedPct < 0.0 || speedPct > 100.0) {
    return errResult("INVALID_RANGE", "speed_pct must be between 0 and 100.");
  }
  if (speedPct > static_cast<double>(maxSpeedPct_)) {
    return errResult("INVALID_RANGE", "speed_pct exceeds configured safe limit.");
  }
  if (leaseMs < MIN_LEASE_MS || leaseMs > MAX_LEASE_MS) {
    return errResult("INVALID_LEASE", "lease_ms must be an integer between 250 and 500.");
  }

  if (speedPct <= 0.0) {
    stopMotion();
    return okResult();
  }

  strncpy(direction_, direction, sizeof(direction_) - 1);
  direction_[sizeof(direction_) - 1] = '\0';
  speedPct_ = speedPct;
  brakeActive_ = false;
  leaseExpiresAtMs_ = nowMs + static_cast<uint64_t>(leaseMs);

  const int sp = static_cast<int>(lround(speedPct));
  if (strcmp(direction, "forward") == 0) {
    leftOutputPct_ = sp;
    rightOutputPct_ = sp;
  } else if (strcmp(direction, "backward") == 0) {
    leftOutputPct_ = -sp;
    rightOutputPct_ = -sp;
  } else if (strcmp(direction, "left") == 0) {
    leftOutputPct_ = sp / 2;
    rightOutputPct_ = sp;
  } else if (strcmp(direction, "right") == 0) {
    leftOutputPct_ = sp;
    rightOutputPct_ = sp / 2;
  } else if (strcmp(direction, "pivot_left") == 0) {
    leftOutputPct_ = -sp;
    rightOutputPct_ = sp;
  } else if (strcmp(direction, "pivot_right") == 0) {
    leftOutputPct_ = sp;
    rightOutputPct_ = -sp;
  }

  return okResult();
}

CommandResult RoverCore::applyStop(const char* reason) {
  if (!isAllowedStopReason(reason)) {
    return errResult("INVALID_PAYLOAD", "Invalid stop reason.");
  }
  stopMotion();
  return okResult();
}

CommandResult RoverCore::triggerEstop(const char* reason) {
  if (!isAllowedEstopReason(reason)) {
    return errResult("INVALID_PAYLOAD", "Invalid estop reason.");
  }
  stopMotion();
  estopLatched_ = true;
  mode_ = RoverMode::Emergency;
  return {
      true,
      nullptr,
      nullptr,
      true,
      "ESTOP_ACTIVE",
      "critical",
      "safety",
      "Software Emergency Stop latched on ESP32 (LED blink active).",
  };
}

CommandResult RoverCore::resetEstop(bool confirm, bool physicalEstopEngaged, uint64_t nowMs) {
  if (!estopLatched_) {
    return errResult("ESTOP_NOT_ACTIVE", "Software E-stop is not latched.");
  }
  if (physicalEstopEngaged) {
    return errResult("PHYSICAL_ESTOP_ENGAGED", "Release physical E-stop before resetting.");
  }
  if (!confirm) {
    return errResult("CONFIRM_REQUIRED", "Reset requires confirm: true.");
  }
  if (lastEstopResetAtMs_ > 0 && nowMs - lastEstopResetAtMs_ < ESTOP_RESET_COOLDOWN_MS) {
    return errResult("RESET_COOLDOWN", "Wait before retrying E-stop reset.");
  }

  stopMotion();
  estopLatched_ = false;
  mode_ = RoverMode::Standby;
  lastEstopResetAtMs_ = nowMs;
  return {
      true,
      nullptr,
      nullptr,
      true,
      "ESTOP_ACTIVE",
      "info",
      "safety",
      "Software Emergency Stop reset. Mode is Standby.",
  };
}

CommandResult RoverCore::setMode(const char* modeName, uint64_t /*nowMs*/) {
  if (!isAllowedModeName(modeName)) {
    return errResult("INVALID_MODE", "Unknown operating mode.");
  }
  if (estopLatched_) {
    return errResult("ESTOP_ACTIVE", "Cannot change mode while software E-stop is latched.");
  }
  if (strcmp(modeName, "autonomous") == 0) {
    return errResult("MODE_TRANSITION_DENIED", "Autonomous mode is disabled in this version.");
  }

  // Always stop motion on mode transition.
  stopMotion();
  if (strcmp(modeName, "standby") == 0) mode_ = RoverMode::Standby;
  else if (strcmp(modeName, "manual") == 0) mode_ = RoverMode::Manual;
  else if (strcmp(modeName, "monitoring") == 0) mode_ = RoverMode::Monitoring;
  else if (strcmp(modeName, "assisted") == 0) mode_ = RoverMode::Assisted;
  else if (strcmp(modeName, "diagnostic") == 0) mode_ = RoverMode::Diagnostic;
  return okResult();
}

}  // namespace sentrix
