import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDir = path.resolve(__dirname, '..', 'data');

const defaultAllowedOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

/**
 * Server configuration.
 * ROVER_URL is the single rover address setting so the real ESP32 can replace
 * pretend-rover later without changing server or web code.
 */
const roverUrl = process.env.ROVER_URL || 'ws://127.0.0.1:4001/ws/rover';
let isLoopbackRover = false;
try {
  const h = new URL(roverUrl).hostname;
  isLoopbackRover = h === '127.0.0.1' || h === 'localhost' || h === '::1';
} catch {
  isLoopbackRover = false;
}
const roverSimulated =
  process.env.ROVER_SIMULATED === 'true'
    ? true
    : process.env.ROVER_SIMULATED === 'false'
      ? false
      : isLoopbackRover;

const rawSameSite = String(process.env.COOKIE_SAMESITE || 'strict').trim().toLowerCase();
const cookieSameSite =
  rawSameSite === 'none' || rawSameSite === 'lax' || rawSameSite === 'strict'
    ? rawSameSite
    : 'strict';
// Browsers reject SameSite=None cookies without Secure; enforce Secure whenever SameSite=None.
const cookieSecure = process.env.COOKIE_SECURE === 'true' || cookieSameSite === 'none';

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 3001),
  wsPath: process.env.WS_PATH || '/ws/client',
  trustProxy: process.env.TRUST_PROXY === 'true',
  roverUrl,
  roverSimulated,
  // Shared secret token sent at WebSocket HTTP upgrade (Authorization: Bearer <token> & X-Rover-Token).
  // Required by ESP32 firmware so other devices on the Wi-Fi cannot connect or drive it.
  roverAuthToken: (process.env.ROVER_AUTH_TOKEN || '').trim(),
  // Optional Cloudflare Access Service Token headers for private tunnel connectivity (never sent to frontend).
  roverTunnelClientId: (process.env.ROVER_TUNNEL_CLIENT_ID || '').trim(),
  roverTunnelClientSecret: (process.env.ROVER_TUNNEL_CLIENT_SECRET || '').trim(),
  // Optional camera base URL (never hardcoded in server/web code; configure via .env or Admin camera settings).
  cameraUrl: (process.env.CAMERA_URL || '').trim(),
  // Optional Phase 18 AI ingest bearer token (no default secret; can ONLY POST to /api/ai/ingest).
  aiIngestToken: (process.env.AI_INGEST_TOKEN || '').trim(),
  roverReconnectMinMs: 1000,
  roverReconnectMaxMs: 5000,
  roverHeartbeatMs: 1000,
  roverDeadAfterMs: 2500,
  roverMaxSpeedPct: Number(process.env.ROVER_MAX_SPEED_PCT || 80),

  // Phase 5 auth/session configuration
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : defaultDataDir,
  sessionCookieName: 'sentrix_session',
  sessionIdleTimeoutMs: Number(process.env.SESSION_IDLE_TIMEOUT_MS || 15 * 60 * 1000),
  sessionMaxAgeMs: Number(process.env.SESSION_MAX_AGE_MS || 8 * 60 * 60 * 1000),
  cookieSecure,
  cookieSameSite,
  cookiePartitioned: process.env.COOKIE_PARTITIONED === 'true',
  cookieSecureMismatch: process.env.COOKIE_SECURE === 'false' && cookieSameSite === 'none',
  allowedOrigins: new Set(
    (process.env.ALLOWED_ORIGINS || defaultAllowedOrigins.join(','))
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  ),
};
