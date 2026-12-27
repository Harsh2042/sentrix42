import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  FlaskConical,
  RefreshCw,
  Router,
  SignalLow,
  Unplug,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  IS_SIMULATED,
  useRoverConnection,
} from '../context/RoverConnectionContext';
import { useAuth } from '../context/AuthContext';
import {
  EmptyBox,
  ErrorBox,
  StaleBox,
} from '../components/StateBox';
import { formatStaleLabel } from '../lib/telemetryRates';

const WEAK_SIGNAL_DBM = -75;

const WS_STATE_LABEL = {
  connected: 'Connected',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  disconnected: 'Disconnected',
  unknown: 'Unknown',
};

function formatTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  const d = new Date(epochMs);
  return (
    d.toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }) + `.${String(d.getMilliseconds()).padStart(3, '0')}`
  );
}

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1000) return `${ageMs} ms ago`;
  return `${(ageMs / 1000).toFixed(1)} s ago`;
}

function formatWifiMode(wifiMode) {
  switch (wifiMode) {
    case 'ap':
      return 'ESP32 Access Point';
    case 'sta':
      return 'Router (Station)';
    case 'ap_sta':
      return 'ESP32 Access Point + Router';
    default:
      return 'Unavailable';
  }
}

/**
 * Strips any potential userinfo, query params (e.g. tokens), or fragments before display.
 */
function sanitizeDisplayUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return 'Unavailable';
  try {
    const u = new URL(rawUrl);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return 'Unavailable';
  }
}

function SimBadge() {
  if (!IS_SIMULATED) return null;
  return (
    <span className="inline-flex items-center rounded border border-stale-border bg-stale-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-stale-ink">
      Simulated
    </span>
  );
}

function Field({ label, value, muted = false }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd
        className={`mt-0.5 truncate font-mono text-sm font-bold ${
          muted || value === 'Unavailable' ? 'text-ink-muted' : 'text-ink'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export function NetworkPage({ page, headingRef }) {
  const Icon = page.icon;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const conn = useRoverConnection();

  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState(null);
  const [serverHealthError, setServerHealthError] = useState(null);
  const [simStatus, setSimStatus] = useState(null);

  const netMeta = conn.getStreamMeta('network');
  const net = netMeta.entry && !netMeta.stale ? netMeta.entry.data : null;

  const rssiDbm = net?.rssi_dbm ?? null;
  const isWeakSignal = rssiDbm !== null && rssiDbm <= WEAK_SIGNAL_DBM;
  const isDisconnected =
    conn.connectionState === 'disconnected' ||
    conn.connectionState === 'reconnecting' ||
    conn.roverLinkState === 'disconnected' ||
    conn.roverLinkState === 'reconnecting';
  const hasTimeout =
    conn.timeoutCount > 0 ||
    conn.lastPing?.status === 'timeout' ||
    Boolean(testResults?.some((t) => t.status === 'timeout'));
  const isServiceUnavailable =
    Boolean(serverHealthError) || conn.roverLinkState === 'disconnected';

  const fetchSimStatus = useCallback(async () => {
    if (!IS_SIMULATED || !isAdmin) {
      setSimStatus(null);
      return;
    }
    try {
      const res = await fetch('/api/sim/status', { credentials: 'same-origin' });
      if (res.ok) {
        const d = await res.json();
        setSimStatus(d?.simulated ? d : null);
      }
    } catch {
      // ignore if server simulator API is unavailable
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchSimStatus();
  }, [fetchSimStatus]);

  async function toggleWeakSignal() {
    if (!isAdmin) return;
    const next = !(simStatus?.faults?.weakSignal ?? false);
    try {
      const res = await fetch('/api/sim/faults', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weakSignal: next }),
      });
      if (res.ok) setSimStatus(await res.json());
    } catch {
      // ignore
    }
  }

  async function runConnectionTest() {
    setTesting(true);
    setServerHealthError(null);
    const results = [];

    // 1. Server HTTP health check
    const httpStart = Date.now();
    try {
      const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
      const latency = Date.now() - httpStart;
      if (res.ok) {
        results.push({
          step: 'Server HTTP API',
          status: 'ok',
          detail: `Reachable (HTTP ${res.status})`,
          latencyMs: latency,
          timestamp: Date.now(),
        });
      } else {
        setServerHealthError(`Server HTTP returned status ${res.status}.`);
        results.push({
          step: 'Server HTTP API',
          status: 'error',
          detail: `Service unavailable (HTTP ${res.status})`,
          latencyMs: latency,
          timestamp: Date.now(),
        });
      }
    } catch {
      setServerHealthError('Server HTTP endpoint could not be reached.');
      results.push({
        step: 'Server HTTP API',
        status: 'error',
        detail: 'Service unavailable (network error)',
        latencyMs: null,
        timestamp: Date.now(),
      });
    }

    // 2. WebSocket ping to Server
    const srvPing = await conn.sendPing('server');
    results.push({
      step: 'WebSocket → Server Ping',
      status: srvPing.status === 'accepted' ? 'ok' : srvPing.status === 'timeout' ? 'timeout' : 'error',
      detail:
        srvPing.status === 'accepted'
          ? 'Confirmed'
          : `${srvPing.errorCode || srvPing.status}: ${srvPing.errorMessage || 'No reply'}`,
      latencyMs: srvPing.rttMs,
      timestamp: srvPing.timestamp,
    });

    // 3. End-to-end ping to Rover
    const rvrPing = await conn.sendPing('rover');
    results.push({
      step: 'Server → Rover Ping',
      status: rvrPing.status === 'accepted' ? 'ok' : rvrPing.status === 'timeout' ? 'timeout' : 'error',
      detail:
        rvrPing.status === 'accepted'
          ? 'Confirmed'
          : `${rvrPing.errorCode || rvrPing.status}: ${rvrPing.errorMessage || 'Rover unavailable'}`,
      latencyMs: rvrPing.rttMs,
      timestamp: rvrPing.timestamp,
    });

    setTestResults(results);
    setTesting(false);
  }

  const wifiModeLabel = formatWifiMode(net?.wifi_mode);
  const networkName = net?.network_label || 'Unavailable';
  const ipAddress = net?.ip_address || 'Unavailable';
  const signalText =
    rssiDbm !== null
      ? `${rssiDbm} dBm${rssiDbm <= WEAK_SIGNAL_DBM ? ' (Weak)' : ' (Good)'}`
      : 'Unavailable';
  const delayMs =
    conn.lastPing?.rttMs != null
      ? `${conn.lastPing.rttMs} ms (ping)`
      : net?.rtt_ms != null
        ? `${net.rtt_ms} ms`
        : 'Unavailable';
  const lastMsgAge =
    conn.lastMessageAt != null ? Math.max(0, conn.nowMs - conn.lastMessageAt) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-accent"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-2xl font-bold tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-sm text-ink-muted">
              Wi-Fi link details, WebSocket health, connection tests, warnings, and error history. Wi-Fi passwords and tokens are never shown.
            </p>
          </div>
        </div>
      </div>

      {/* Warnings (Weak signal, Disconnect, Timeout, Service unavailable) */}
      {(isWeakSignal || isDisconnected || hasTimeout || isServiceUnavailable) && (
        <section aria-label="Network warnings" className="space-y-3">
          {isWeakSignal && (
            <StaleBox
              compact
              title="Weak Wi-Fi Signal"
              description={`Signal strength is ${rssiDbm} dBm (below ${WEAK_SIGNAL_DBM} dBm threshold). Expect higher delay or packet loss.`}
              lastUpdated={formatTime(netMeta.entry?.timestamp)}
            />
          )}
          {isDisconnected && (
            <ErrorBox
              compact
              title="Disconnected"
              description={`Web App → Server: ${WS_STATE_LABEL[conn.connectionState]} · Server → Rover: ${WS_STATE_LABEL[conn.roverLinkState]}.`}
            />
          )}
          {hasTimeout && (
            <StaleBox
              compact
              title="Command Timeout Detected"
              description={`${conn.timeoutCount} timeout event(s) recorded in this session. Check latency and link stability.`}
              lastUpdated={conn.lastPing ? formatTime(conn.lastPing.receivedAt) : 'Unknown'}
            />
          )}
          {isServiceUnavailable && (
            <ErrorBox
              compact
              title="Service Unavailable"
              description={
                serverHealthError ||
                'The rover service is unreachable from the server (ROVER_OFFLINE).'
              }
            />
          )}
        </section>
      )}

      {/* Wi-Fi Details + WebSocket Health */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Router className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              Wi-Fi Link (No Passwords Shown)
            </h2>
            <SimBadge />
          </div>

          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field label="Wi-Fi Mode" value={wifiModeLabel} />
            <Field label="Network Name" value={networkName} />
            <Field label="IP Address" value={ipAddress} />
            <Field label="Signal Strength" value={signalText} />
            <Field label="Transport" value={net?.transport || 'Unavailable'} />
            <Field
              label="Packet Loss"
              value={net?.packet_loss_pct != null ? `${net.packet_loss_pct}%` : 'Unavailable'}
            />
          </dl>

          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            {netMeta.entry
              ? `${netMeta.stale ? formatStaleLabel(netMeta.staleAfterMs) : 'Fresh'} · Last updated: ${formatTime(netMeta.entry.timestamp)} (${formatAge(netMeta.ageMs)}) · Unmeasured fields display Unavailable.`
              : 'Last updated: Unknown · No Wi-Fi telemetry received yet.'}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              {conn.connectionState === 'connected' ? (
                <Wifi className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              ) : (
                <WifiOff className="h-4.5 w-4.5 text-error-ink" aria-hidden="true" />
              )}
              WebSocket Connection
            </h2>
            <span className="font-mono text-xs font-semibold text-ink-muted">
              {sanitizeDisplayUrl(conn.wsUrl)}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Field label="WebSocket State" value={WS_STATE_LABEL[conn.connectionState]} />
            <Field label="Server → Rover" value={WS_STATE_LABEL[conn.roverLinkState]} />
            <Field
              label="Reconnect Count"
              value={`${conn.reconnectAttempt} (rover: ${net?.reconnect_count ?? 'Unavailable'})`}
            />
            <Field
              label="Last Message Time"
              value={conn.lastMessageAt ? formatTime(conn.lastMessageAt) : 'Unavailable'}
            />
            <Field label="Message Age" value={formatAge(lastMsgAge)} />
            <Field label="Delay (RTT)" value={delayMs} />
            <Field label="Error Count" value={String(conn.errorCount)} />
            <Field label="Timeout Count" value={String(conn.timeoutCount)} />
            <Field label="Seq (Out / In)" value={`${conn.outSeq} / ${conn.inSeq}`} />
          </dl>

          <p className="border-t border-border pt-2 font-mono text-[11px] text-ink-muted">
            Last updated: {conn.lastMessageAt ? `${formatTime(conn.lastMessageAt)} (${formatAge(lastMsgAge)})` : 'Unknown'}
          </p>

          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={runConnectionTest}
              disabled={testing}
              className="inline-flex min-h-10 items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-solid hover:bg-accent-hover cursor-pointer disabled:opacity-60"
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              {testing ? 'Testing...' : 'Test Connection'}
            </button>

            {conn.connectionState === 'disconnected' ? (
              <button
                type="button"
                onClick={conn.connect}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-accent bg-surface px-4 py-2 text-sm font-semibold text-accent hover:bg-loading-bg cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={conn.disconnect}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
              >
                <Unplug className="h-4 w-4" aria-hidden="true" />
                Disconnect
              </button>
            )}

            {IS_SIMULATED && isAdmin && simStatus?.simulated === true && (
              <button
                type="button"
                onClick={toggleWeakSignal}
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-stale-border bg-stale-bg px-3 py-2 text-xs font-bold text-stale-ink hover:bg-warning-bg-hover cursor-pointer"
              >
                <SignalLow className="h-4 w-4" aria-hidden="true" />
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                Sim Weak Signal: {simStatus.faults?.weakSignal ? 'ON' : 'OFF'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Connection Test Results */}
      {testResults && (
        <section aria-labelledby="test-results-heading" className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <h2 id="test-results-heading" className="text-base font-bold text-ink">
            Connection Test Results
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border text-ink-muted">
                  <th className="py-2 pr-3 font-semibold">Check</th>
                  <th className="py-2 pr-3 font-semibold">Result</th>
                  <th className="py-2 pr-3 font-semibold">Delay</th>
                  <th className="py-2 pr-3 font-semibold">Timestamp</th>
                  <th className="py-2 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {testResults.map((row) => (
                  <tr key={row.step}>
                    <td className="py-2 pr-3 font-sans font-semibold text-ink">{row.step}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-flex rounded border px-1.5 py-0.5 font-bold uppercase ${
                          row.status === 'ok'
                            ? 'border-accent bg-loading-bg text-loading-ink'
                            : row.status === 'timeout'
                              ? 'border-stale-border bg-stale-bg text-stale-ink'
                              : 'border-error-border bg-error-bg text-error-ink'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-ink">
                      {row.latencyMs != null ? `${row.latencyMs} ms` : 'Unavailable'}
                    </td>
                    <td className="py-2 pr-3 text-ink-muted">{formatTime(row.timestamp)}</td>
                    <td className="py-2 font-sans text-ink">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Simple Reconnect Steps + Error History */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <AlertTriangle className="h-4.5 w-4.5 text-stale-ink" aria-hidden="true" />
            Simple Reconnect Steps
          </h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink">
            <li>
              Click <strong>Reconnect</strong> above (or reload the page if your session expired).
            </li>
            <li>
              Confirm the rover is powered on and the physical emergency stop or breaker has not cut power.
            </li>
            <li>
              In <strong>ESP32 Access Point</strong> mode, connect to the rover&apos;s Wi-Fi network; in <strong>Router</strong> mode, confirm both server and rover are on the same network.
            </li>
            <li>
              Verify the server&apos;s single <code className="rounded bg-canvas px-1 font-mono text-xs">ROVER_URL</code> setting matches the rover address.
            </li>
            <li>
              If signal is weak, move closer to reduce interference and re-run <strong>Test Connection</strong>.
            </li>
          </ol>
        </div>

        <div className="rounded-lg border border-border bg-surface p-4 space-y-3 lg:col-span-2">
          <h2 className="text-base font-bold text-ink">
            Error History ({conn.errorCount} total)
          </h2>

          {conn.errorHistory.length === 0 ? (
            <EmptyBox
              compact
              title="No network errors recorded"
              description="WebSocket errors, unexpected disconnects, timeouts, and unavailable services will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-ink-muted">
                    <th className="py-2 pr-3 font-semibold">Timestamp</th>
                    <th className="py-2 pr-3 font-semibold">Type</th>
                    <th className="py-2 pr-3 font-semibold">Code</th>
                    <th className="py-2 pr-3 font-semibold">Source</th>
                    <th className="py-2 font-semibold">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono">
                  {conn.errorHistory.map((err) => (
                    <tr key={err.id}>
                      <td className="py-2 pr-3 text-ink-muted">{formatTime(err.timestamp)}</td>
                      <td className="py-2 pr-3 uppercase font-bold text-error-ink">{err.category}</td>
                      <td className="py-2 pr-3 text-ink">{err.code}</td>
                      <td className="py-2 pr-3 text-ink-muted">{err.source}</td>
                      <td className="py-2 font-sans text-ink">{err.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
