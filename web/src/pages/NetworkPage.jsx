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

function formatLocalTime(epochMs) {
  if (epochMs == null) return 'Unknown';
  return new Date(epochMs).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatAge(ageMs) {
  if (ageMs == null) return 'Unknown';
  if (ageMs < 1500) return 'Just now';
  return `${Math.round(ageMs / 1000)} s ago`;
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
  const { isSimulated } = useRoverConnection();
  if (!isSimulated) return null;
  return (
    <span className="sx-badge-lavender inline-flex items-center px-2.5 py-0.5 text-[12px] font-semibold">
      Simulated
    </span>
  );
}

function Field({ label, value, muted = false }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-ink-muted">{label}</dt>
      <dd
        className={`mt-0.5 truncate text-[15px] font-semibold ${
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
    if (!conn.isSimulated || !isAdmin) {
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
  }, [conn.isSimulated, isAdmin]);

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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-soft-purple text-accent"
            aria-hidden="true"
          >
            <Icon className="h-6 w-6" />
          </div>
          <div>
            <p className="sx-section-label">Monitor</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <SimBadge />
            </div>
            <p className="text-[15px] text-ink-muted">
              Wi-Fi link details, connection tests, and error history. Passwords and tokens are never shown.
            </p>
          </div>
        </div>
      </div>

      {(isWeakSignal || isDisconnected || hasTimeout || isServiceUnavailable) && (
        <section aria-label="Network warnings" className="space-y-4">
          {isWeakSignal && (
            <StaleBox
              compact
              title="Weak Wi-Fi Signal"
              description={`Signal strength is ${rssiDbm} dBm. Expect slower replies or dropped messages.`}
              lastUpdated={formatLocalTime(netMeta.entry?.timestamp)}
            />
          )}
          {isDisconnected && (
            <ErrorBox
              compact
              title="Offline"
              description={`Browser to server: ${WS_STATE_LABEL[conn.connectionState]} · Server to rover: ${WS_STATE_LABEL[conn.roverLinkState]}.`}
            />
          )}
          {hasTimeout && (
            <StaleBox
              compact
              title="Slow or Timed-Out Reply"
              description={`${conn.timeoutCount} timeout(s) seen in this session.`}
              lastUpdated={conn.lastPing ? formatLocalTime(conn.lastPing.receivedAt) : 'Unknown'}
            />
          )}
          {isServiceUnavailable && (
            <ErrorBox
              compact
              title="Service Unavailable"
              description={
                serverHealthError ||
                'The rover cannot be reached right now.'
              }
            />
          )}
        </section>
      )}

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="sx-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Wireless</p>
              <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
                <Router className="h-5 w-5 text-accent" aria-hidden="true" />
                Wi-Fi Link
              </h2>
            </div>
            <SimBadge />
          </div>

          <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field label="Wi-Fi Mode" value={wifiModeLabel} />
            <Field label="Network Name" value={networkName} />
            <Field label="IP Address" value={ipAddress} />
            <Field label="Signal Strength" value={signalText} />
            <Field label="Link Type" value={net?.transport || 'Unavailable'} />
            <Field
              label="Dropped Messages"
              value={net?.packet_loss_pct != null ? `${net.packet_loss_pct}%` : 'Unavailable'}
            />
          </dl>

          <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
            {netMeta.entry
              ? `${netMeta.stale ? formatStaleLabel(netMeta.staleAfterMs) : 'Live'} · Last updated: ${formatLocalTime(netMeta.entry.timestamp)} (${formatAge(netMeta.ageMs)})`
              : 'Last updated: Unknown · No Wi-Fi reading yet.'}
          </p>
        </div>

        <div className="sx-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="sx-section-label">Connection</p>
              <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
                {conn.connectionState === 'connected' ? (
                  <Wifi className="h-5 w-5 text-accent" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-5 w-5 text-error-ink" aria-hidden="true" />
                )}
                Live Connection
              </h2>
            </div>
            <span className="text-[12px] text-ink-muted">
              {sanitizeDisplayUrl(conn.wsUrl)}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Field label="Browser Link" value={WS_STATE_LABEL[conn.connectionState]} />
            <Field label="Rover Link" value={WS_STATE_LABEL[conn.roverLinkState]} />
            <Field
              label="Reconnects"
              value={`${conn.reconnectAttempt} (rover: ${net?.reconnect_count ?? 'Unavailable'})`}
            />
            <Field
              label="Last Message"
              value={conn.lastMessageAt ? formatLocalTime(conn.lastMessageAt) : 'Unavailable'}
            />
            <Field label="Message Age" value={formatAge(lastMsgAge)} />
            <Field label="Delay" value={delayMs} />
            <Field label="Errors" value={String(conn.errorCount)} />
            <Field label="Timeouts" value={String(conn.timeoutCount)} />
          </dl>

          <p className="border-t border-border pt-2 text-[12px] text-ink-muted">
            Last updated: {conn.lastMessageAt ? `${formatLocalTime(conn.lastMessageAt)} (${formatAge(lastMsgAge)})` : 'Unknown'}
          </p>

          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={runConnectionTest}
              disabled={testing}
              className="sx-btn-primary inline-flex min-h-11 items-center gap-2 cursor-pointer"
            >
              <Activity className="h-4 w-4" aria-hidden="true" />
              {testing ? 'Testing...' : 'Test Connection'}
            </button>

            {conn.connectionState === 'disconnected' ? (
              <button
                type="button"
                onClick={conn.connect}
                className="sx-btn-secondary inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={conn.disconnect}
                className="sx-btn-strong inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                <Unplug className="h-4 w-4" aria-hidden="true" />
                Disconnect
              </button>
            )}

            {conn.isSimulated && isAdmin && simStatus?.simulated === true && (
              <button
                type="button"
                onClick={toggleWeakSignal}
                className="sx-btn-secondary sx-btn-compact inline-flex min-h-11 items-center gap-2 cursor-pointer"
              >
                <SignalLow className="h-4 w-4" aria-hidden="true" />
                Weak Signal: {simStatus.faults?.weakSignal ? 'ON' : 'OFF'}
              </button>
            )}
          </div>
        </div>
      </section>

      {testResults && (
        <section aria-labelledby="test-results-heading" className="sx-card p-6 space-y-4">
          <h2 id="test-results-heading" className="text-[22px] font-bold text-ink">
            Connection Test Results
          </h2>
          <div className="space-y-2.5 md:hidden" aria-label="Connection test result cards">
            {testResults.map((row) => (
              <article key={row.step} className="rounded-[12px] border border-border bg-canvas/50 p-3.5 space-y-1 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{row.step}</span>
                  <span
                    className={`inline-flex px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                      row.status === 'ok'
                        ? 'sx-badge-live'
                        : row.status === 'timeout'
                          ? 'sx-badge-stale'
                          : 'rounded-full border border-error-border bg-error-bg text-error-ink'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
                <p className="text-[12px] text-ink-muted tabular-nums">
                  {row.latencyMs != null ? `${row.latencyMs} ms` : 'Unavailable'} · {formatLocalTime(row.timestamp)}
                </p>
                <p className="text-[12px] text-ink break-words">{row.detail}</p>
              </article>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-[12px] border border-border md:block">
            <table className="w-full min-w-[540px] border-collapse text-left text-[14px]">
              <thead className="bg-canvas text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                <tr>
                  <th className="border-b border-border px-4 py-2">Check</th>
                  <th className="border-b border-border px-4 py-2">Result</th>
                  <th className="border-b border-border px-4 py-2">Delay</th>
                  <th className="border-b border-border px-4 py-2">Time</th>
                  <th className="border-b border-border px-4 py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {testResults.map((row) => (
                  <tr key={row.step}>
                    <td className="px-4 py-2 font-semibold text-ink">{row.step}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex px-2.5 py-0.5 text-[12px] font-semibold uppercase ${
                          row.status === 'ok'
                            ? 'sx-badge-live'
                            : row.status === 'timeout'
                              ? 'sx-badge-stale'
                              : 'rounded-full border border-error-border bg-error-bg text-error-ink'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-ink">
                      {row.latencyMs != null ? `${row.latencyMs} ms` : 'Unavailable'}
                    </td>
                    <td className="px-4 py-2 text-[12px] text-ink-muted">{formatLocalTime(row.timestamp)}</td>
                    <td className="px-4 py-2 text-ink">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="sx-card-purple p-6 space-y-4">
          <h2 className="flex items-center gap-2 text-[22px] font-bold text-ink">
            <AlertTriangle className="h-5 w-5 text-accent" aria-hidden="true" />
            Reconnect Steps
          </h2>
          <ol className="list-decimal space-y-2 pl-5 text-[14px] text-ink">
            <li>
              Click <strong>Reconnect</strong> above, or reload the page.
            </li>
            <li>
              Check that the rover has power and the physical stop button is released.
            </li>
            <li>
              Make sure the rover and server are on the same Wi-Fi network.
            </li>
            <li>
              Check that the server&apos;s rover address setting matches the rover.
            </li>
            <li>
              If signal is weak, move closer and run <strong>Test Connection</strong> again.
            </li>
          </ol>
        </div>

        <div className="sx-card p-6 space-y-4 lg:col-span-2">
          <h2 className="text-[22px] font-bold text-ink">
            Error History ({conn.errorCount} total)
          </h2>

          {conn.errorHistory.length === 0 ? (
            <EmptyBox
              compact
              title="No network errors recorded"
              description="Disconnects, timeouts, and link errors will appear here."
            />
          ) : (
            <>
              <div className="space-y-2.5 md:hidden" aria-label="Network error cards">
                {conn.errorHistory.map((err) => (
                  <article key={err.id} className="rounded-[12px] border border-border bg-canvas/50 p-3.5 space-y-1 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold uppercase text-error-ink">{err.category} · {err.code}</span>
                      <span className="text-[12px] text-ink-muted tabular-nums">{formatLocalTime(err.timestamp)}</span>
                    </div>
                    <p className="text-ink break-words">{err.message}</p>
                    <p className="text-[12px] text-ink-muted">Source: {err.source}</p>
                  </article>
                ))}
              </div>
              <div className="hidden overflow-x-auto rounded-[12px] border border-border md:block">
                <table className="w-full min-w-[560px] border-collapse text-left text-[14px]">
                  <thead className="bg-canvas text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    <tr>
                      <th className="border-b border-border px-4 py-2">Time</th>
                      <th className="border-b border-border px-4 py-2">Type</th>
                      <th className="border-b border-border px-4 py-2">Code</th>
                      <th className="border-b border-border px-4 py-2">Source</th>
                      <th className="border-b border-border px-4 py-2">Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {conn.errorHistory.map((err) => (
                      <tr key={err.id}>
                        <td className="px-4 py-2 text-[12px] text-ink-muted">{formatLocalTime(err.timestamp)}</td>
                        <td className="px-4 py-2 font-semibold uppercase text-error-ink">{err.category}</td>
                        <td className="px-4 py-2 text-ink">{err.code}</td>
                        <td className="px-4 py-2 text-[12px] text-ink-muted">{err.source}</td>
                        <td className="px-4 py-2 text-ink">{err.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
