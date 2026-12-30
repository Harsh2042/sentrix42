#pragma once
#include <stddef.h>
#include <stdint.h>
#include "config.h"

namespace sentrix {

enum class RoverMode : uint8_t {
  Standby = 0,
  Manual,
  Monitoring,
  Assisted,
  Diagnostic,
  Emergency,
  Autonomous,
};

struct CommandResult {
  bool accepted;
  const char* errorCode;
  const char* errorMessage;
  bool raiseAlert;
  const char* alertCode;
  const char* alertSeverity;
  const char* alertCategory;
  const char* alertMessage;
};

// Constant-time string comparison to avoid timing leaks on ROVER_AUTH_TOKEN.
bool constantTimeEquals(const char* a, const char* b);

// Returns true when token is empty or still set to the example placeholder.
bool isPlaceholderSecret(const char* token);

// Pure C++ safety state machine (no Arduino headers) mirroring pretend-rover & docs/messages.md.
class RoverCore {
 public:
  explicit RoverCore(int maxSpeedPct = MAX_SPEED_PCT);

  void onClientConnected();
  bool onClientDisconnected(uint64_t nowMs);
  bool tickLease(uint64_t nowMs);

  // Validates monotonic session sequence numbers. control.estop is exempt.
  const char* checkSeq(uint64_t seq, bool isEstop);
  void commitSeq(uint64_t seq);

  CommandResult applyMove(const char* direction, double speedPct, int leaseMs, uint64_t nowMs);
  CommandResult applyStop(const char* reason);
  CommandResult triggerEstop(const char* reason);
  CommandResult resetEstop(bool confirm, bool physicalEstopEngaged, uint64_t nowMs);
  CommandResult setMode(const char* modeName, uint64_t nowMs);

  void setMaxSpeedPct(int limitPct);
  int maxSpeedPct() const { return maxSpeedPct_; }

  RoverMode mode() const { return mode_; }
  const char* modeString() const;
  bool estopLatched() const { return estopLatched_; }
  const char* direction() const { return direction_; }
  double speedPct() const { return speedPct_; }
  int leftOutputPct() const { return leftOutputPct_; }
  int rightOutputPct() const { return rightOutputPct_; }
  bool brakeActive() const { return brakeActive_; }
  uint32_t leaseRemainingMs(uint64_t nowMs) const;
  bool isLedActive(uint64_t nowMs) const;

  static bool isAllowedDirection(const char* dir);
  static bool isAllowedStopReason(const char* reason);
  static bool isAllowedEstopReason(const char* reason);
  static bool isForbiddenKey(const char* key);
  static bool isValidRequestId(const char* id);
  static bool isValidNonce(const char* nonce);
  static bool isAllowedModeName(const char* modeName);

 private:
  void stopMotion();

  int maxSpeedPct_;
  RoverMode mode_ = RoverMode::Standby;
  bool estopLatched_ = false;
  uint64_t lastEstopResetAtMs_ = 0;
  uint64_t lastInSeq_ = 0;
  char direction_[16] = "none";
  double speedPct_ = 0.0;
  int leftOutputPct_ = 0;
  int rightOutputPct_ = 0;
  bool brakeActive_ = true;
  uint64_t leaseExpiresAtMs_ = 0;
};

}  // namespace sentrix
