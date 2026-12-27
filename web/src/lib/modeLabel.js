/**
 * Shared human-readable labels for operating modes.
 * Maps legacy "idle" records in mode-history.json to "Standby".
 */
export function formatModeName(mode) {
  switch (mode) {
    case 'standby':
    case 'idle':
      return 'Standby';
    case 'manual':
      return 'Manual';
    case 'monitoring':
      return 'Monitoring';
    case 'assisted':
      return 'Assisted';
    case 'emergency':
      return 'Emergency';
    case 'autonomous':
      return 'Autonomous (Future)';
    case 'diagnostic':
      return 'Diagnostic';
    default:
      return mode || 'Unknown';
  }
}
