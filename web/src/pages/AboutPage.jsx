import {
  CheckCircle2,
  Clock,
  Cpu,
  Layers,
  MinusCircle,
  ShieldCheck,
  Users,
} from 'lucide-react';

/* global __APP_COMMIT__, __APP_VERSION__, __APP_LAST_UPDATED__ */
const APP_COMMIT = typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__ ? __APP_COMMIT__ : 'Unknown';
const APP_VERSION = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : 'Unknown';
const APP_LAST_UPDATED =
  typeof __APP_LAST_UPDATED__ === 'string' && __APP_LAST_UPDATED__ ? __APP_LAST_UPDATED__ : 'Unknown';

function resolveTeamField(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || /^\[.*\]$/.test(text)) return 'Not added yet';
  return text;
}

const TEAM_NAME = resolveTeamField('[team name]');
const TEAM_MEMBERS = resolveTeamField('[names and roles]');

const GOALS = [
  'Provide a clear, responsive operator interface for laptop and mobile browsers.',
  'Support manual control with command replies and automatic stop on lost signal (250–500 ms lease).',
  'Display live readings with honest Fresh, Stale, Unknown, and Unavailable states.',
  'Keep camera streaming and AI detection separate from rover movement control.',
  'Record events, alerts, missions, and diagnostics for troubleshooting and demo review.',
  'Stay modular so the simulated rover and camera can be swapped for real ESP32 hardware later.',
];

const FEATURE_STATUSES = [
  { name: 'Overview Dashboard', status: 'Tested with pretend rover', note: 'Summary cards, quick links, charts, and recent activity.' },
  { name: 'Robot Control', status: 'Tested with pretend rover', note: 'Pad, joystick, arrow keys, hold-to-move, single-tab lock, 250–500 ms lease.' },
  { name: 'Operating Modes', status: 'Tested with pretend rover', note: 'Standby, Manual, Monitoring, Assisted, and Emergency transitions with history.' },
  { name: 'Emergency Stop (Software Latch)', status: 'Tested with pretend rover', note: 'Immediate pointerdown stop, stays latched across reload until confirmed reset.' },
  { name: 'Sensor Monitoring', status: 'Tested with pretend rover', note: 'Ultrasonic, IR, temperature, GPS, warning limits, units, and stale states.' },
  { name: 'Battery & Power', status: 'Tested with pretend rover', note: 'Simulated voltage/current readings and safe warning limits.' },
  { name: 'Motor Management', status: 'Tested with pretend rover', note: 'Output %, driver state, simulated faults, encoders shown only when fitted.' },
  { name: 'System Health & Safe Restart', status: 'Tested with pretend rover', note: 'Per-part status, checks, and stopped-only restart preserving Emergency Stop.' },
  { name: 'Alerts & Notifications', status: 'Tested with pretend rover', note: 'Categories, acknowledge vs resolve, pinned critical safety alerts.' },
  { name: 'Logs & History', status: 'Tested with pretend rover', note: 'SQLite UTC storage, filters, search, retention, and CSV export.' },
  { name: 'Network & Connectivity', status: 'Tested with pretend rover', note: 'Link state, RTT, ping test, and reconnect steps (no Wi-Fi passwords shown).' },
  { name: 'Live Surveillance', status: 'Tested with pretend rover', note: 'Separate MJPEG camera proxy, Viewer toggle, snapshots, crash isolation.' },
  { name: 'AI Intelligence', status: 'Tested with pretend rover', note: 'Ultralytics YOLO26n observations only; accuracy is Not measured.' },
  { name: 'Mission Sessions', status: 'Tested with pretend rover', note: 'One mission at a time, pause/end stop + standby, 5 s samples, CSV export.' },
  { name: 'Analytics & Reports', status: 'Tested with pretend rover', note: 'Stored-data-only charts, simulated/real split, CSV and print view.' },
  { name: 'Device Management', status: 'Tested with pretend rover', note: 'Inventory records, live simulated overlays, manual firmware notes.' },
  { name: 'Map & Navigation', status: 'Tested with pretend rover', note: 'Offline coordinate plot with simulated GPS notice and local markers.' },
  { name: 'Settings', status: 'Tested with pretend rover', note: 'Single-source settings, backup/restore without secrets, Admin-only writes.' },
  { name: 'Security & Users', status: 'Tested with pretend rover', note: 'Hashed passwords, flag-based root Admin, active sessions, access history.' },
  { name: 'Physical emergency stop & real rover driving', status: 'Not tested yet', note: 'Needs assembled rover and hardwired cutoff switch.' },
  { name: 'Real ESP32 sensors, encoders, power & GPS', status: 'Not tested yet', note: 'No physical rover hardware connected yet.' },
  { name: 'Real rover camera & AI detection accuracy', status: 'Not tested yet', note: 'Laptop webcam test only; mAP / precision / recall Not measured.' },
  { name: 'Physical phone touch testing', status: 'Not tested yet', note: 'Checked in Edge mobile emulation only, not on real iOS/Android phones.' },
  { name: 'HTTPS / WSS encrypted local deployment', status: 'Not tested yet', note: 'Local prototype runs on unencrypted HTTP/WS.' },
  { name: 'ESP32 firmware (firmware/)', status: 'Not built', note: 'Starts after final hardware parts are confirmed.' },
  { name: 'Autonomous navigation & route planning', status: 'Not built', note: 'Future scope only; turned off.' },
  { name: 'Video recording', status: 'Not built', note: 'Waiting on final camera hardware choice.' },
  { name: 'Remote firmware flashing', status: 'Not built', note: 'Disabled for safety; manual update notes only.' },
];

const HARDWARE_PARTS = [
  { part: 'ESP32 Board', role: 'Real-time motor, sensor, lease, and safety controller', model: 'Not confirmed' },
  { part: 'Motor Driver', role: 'Drives motors with safe disable and fault signals', model: 'Not confirmed' },
  { part: 'Drive Motors', role: 'Rover locomotion (2WD or 4WD)', model: 'Not confirmed' },
  { part: 'Physical Emergency Stop', role: 'Hardwired NC cutoff independent of software', model: 'Not confirmed' },
  { part: 'Sensors (Range, IMU, Environment)', role: 'Obstacle detection, tilt, and enclosure temperature', model: 'Not confirmed' },
  { part: 'Battery Pack', role: 'Main DC power with BMS and fuse', model: 'Not confirmed' },
  { part: 'Voltage & Current Sensors', role: 'Real electrical measurements (never guessed)', model: 'Not confirmed' },
  { part: 'Wheel Encoders', role: 'Optional RPM and distance feedback', model: 'Not confirmed' },
  { part: 'Camera', role: 'Live MJPEG video feed for surveillance and AI', model: 'Not confirmed' },
  { part: 'AI Computer', role: 'Optional companion device running Python detection', model: 'Not confirmed' },
  { part: 'GPS Receiver', role: 'Optional outdoor coordinates and heading', model: 'Not confirmed' },
];

const SOFTWARE_LAYERS = [
  { folder: 'web/', stack: 'React 18 · Vite 6 · Tailwind CSS v4', role: 'Responsive browser console, offline fonts, Demo Mode preview.' },
  { folder: 'server/', stack: 'Node.js HTTP + WebSocket · SQLite', role: 'Auth, role checks, control locks, camera proxy, settings, logs.' },
  { folder: 'pretend-rover/', stack: 'Node.js WebSocket simulator', role: 'Simulated rover speaking the v1.0 message format with fault toggles.' },
  { folder: 'pretend-camera/', stack: 'Node.js MJPEG test feed', role: 'Standalone simulated camera isolated from rover control.' },
  { folder: 'ai/', stack: 'Python · OpenCV · Ultralytics YOLO26n', role: 'Separate detector sending observations over a scoped ingest token.' },
  { folder: 'firmware/', stack: 'ESP32 (Not built yet)', role: 'Planned low-level controller replacing pretend-rover via ROVER_URL.' },
];

const STATUS_BADGE = {
  'Tested with pretend rover': {
    cls: 'sx-badge-live',
    icon: CheckCircle2,
  },
  'Not tested yet': {
    cls: 'sx-badge-stale',
    icon: Clock,
  },
  'Not built': {
    cls: 'sx-badge-offline',
    icon: MinusCircle,
  },
};

function StatusBadge({ status }) {
  const cfg = STATUS_BADGE[status] || STATUS_BADGE['Not tested yet'];
  const BadgeIcon = cfg.icon;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 py-0.5 text-[11px] font-semibold ${cfg.cls}`}>
      <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
      {status}
    </span>
  );
}

export function AboutPage({ page, headingRef }) {
  const Icon = page.icon;

  const testedCount = FEATURE_STATUSES.filter((f) => f.status === 'Tested with pretend rover').length;
  const notTestedCount = FEATURE_STATUSES.filter((f) => f.status === 'Not tested yet').length;
  const notBuiltCount = FEATURE_STATUSES.filter((f) => f.status === 'Not built').length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>
          <div>
            <p className="sx-section-label">System</p>
            <div className="flex flex-wrap items-center gap-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
              >
                {page.title}
              </h1>
              <span className="sx-badge-lavender px-2.5 py-0.5 text-[12px] font-semibold">
                TECHEXPO 2027
              </span>
            </div>
            <p className="text-[15px] text-ink-muted">
              Project overview, honest feature status, architecture, build details, and credits.
            </p>
          </div>
        </div>
      </div>

      {/* Hero: SENTRIX Overview & Goals */}
      <section aria-labelledby="about-project-heading" className="sx-card-purple p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <p className="sx-section-label">Project Identity</p>
            <h2 id="about-project-heading" className="font-display text-[24px] font-bold text-ink">
              SENTRIX — Robot Command, Control, Intelligence &amp; Monitoring Platform
            </h2>
            <p className="max-w-3xl text-[15px] text-ink">
              Built for <strong>TECHEXPO 2027</strong>. SENTRIX is one unified web console for connecting to the rover, driving it safely with automatic stop timeouts, watching live camera and sensor readings, reviewing alerts and logs, and tracking missions and system health.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-soft-purple-border bg-surface/85 p-4 space-y-2">
          <h3 className="sx-section-label">Project Goals</h3>
          <ul className="grid grid-cols-1 gap-2 text-[14px] text-ink sm:grid-cols-2">
            {GOALS.map((goal) => (
              <li key={goal} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <span>{goal}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Build & Version Metadata + Team & Credits */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="about-version-heading" className="sx-card p-5 sm:p-6 space-y-4">
          <div>
            <p className="sx-section-label">Build Details</p>
            <h2 id="about-version-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <ShieldCheck className="h-5 w-5 text-accent" aria-hidden="true" />
              Version &amp; Message Format
            </h2>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            <div className="rounded-xl border border-border bg-canvas px-3 py-2.5">
              <dt className="text-ink-muted">App Version</dt>
              <dd className="font-semibold text-ink tabular-nums">{APP_VERSION}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2.5">
              <dt className="text-ink-muted">Build Number</dt>
              <dd className="font-semibold text-ink tabular-nums">{APP_COMMIT}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2.5">
              <dt className="text-ink-muted">Last Updated</dt>
              <dd className="font-semibold text-ink tabular-nums">{APP_LAST_UPDATED}</dd>
            </div>
            <div className="rounded-xl border border-border bg-canvas px-3 py-2.5">
              <dt className="text-ink-muted">Message Format</dt>
              <dd className="font-semibold text-ink tabular-nums">JSON v1.0</dd>
            </div>
          </dl>

          <p className="text-[13px] text-ink-muted">
            Protocol rules (<code className="rounded bg-canvas px-1 py-0.5 text-[12px] font-semibold text-ink">docs/messages.md</code>): max <strong className="text-ink">4096 B</strong> per message, unique <strong className="text-ink">request_id</strong>, monotonic sequence numbers, <strong className="text-ink">100 ms</strong> drive renewal, <strong className="text-ink">250–500 ms</strong> stop timeout (default <strong className="text-ink">300 ms</strong>), and no passwords or tokens inside rover messages. Local HTTP/WebSocket traffic is not encrypted.
          </p>
        </section>

        <section aria-labelledby="about-team-heading" className="sx-card-pink p-5 sm:p-6 space-y-4">
          <div>
            <p className="sx-section-label">Team &amp; Credits</p>
            <h2 id="about-team-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
              <Users className="h-5 w-5 text-accent" aria-hidden="true" />
              Team Information
            </h2>
          </div>

          <dl className="grid grid-cols-1 gap-3 text-[14px]">
            <div className="rounded-xl border border-soft-pink-border bg-surface/90 px-4 py-3">
              <dt className="sx-section-label">Team Name</dt>
              <dd className="mt-1 font-semibold text-ink">{TEAM_NAME}</dd>
            </div>
            <div className="rounded-xl border border-soft-pink-border bg-surface/90 px-4 py-3">
              <dt className="sx-section-label">Members &amp; Roles</dt>
              <dd className="mt-1 font-semibold text-ink">{TEAM_MEMBERS}</dd>
            </div>
          </dl>

          <div className="rounded-xl border border-soft-pink-border bg-surface/85 px-4 py-3 space-y-1.5 text-[13px] text-ink">
            <p className="sx-section-label">Credits</p>
            <p>• LaunchKit UI design by Omoniyi</p>
            <p>• Ultralytics YOLO (AGPL-3.0)</p>
          </div>
        </section>
      </div>

      {/* Software Structure */}
      <section aria-labelledby="about-arch-heading" className="sx-card p-5 sm:p-6 space-y-4">
        <div>
          <p className="sx-section-label">Architecture</p>
          <h2 id="about-arch-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
            <Layers className="h-5 w-5 text-accent" aria-hidden="true" />
            Software Structure
          </h2>
        </div>

        <div className="space-y-2.5 md:hidden" aria-label="Software structure cards">
          {SOFTWARE_LAYERS.map((layer) => (
            <article key={layer.folder} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1">
              <p className="font-semibold text-ink">
                <code className="rounded bg-canvas px-1.5 py-0.5 text-[12px] text-accent">{layer.folder}</code> · {layer.stack}
              </p>
              <p className="text-ink-muted">{layer.role}</p>
            </article>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                <th className="py-2.5 pr-4 font-semibold">Folder</th>
                <th className="py-2.5 pr-4 font-semibold">Technology</th>
                <th className="py-2.5 font-semibold">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {SOFTWARE_LAYERS.map((layer) => (
                <tr key={layer.folder}>
                  <td className="py-2.5 pr-4 font-semibold text-accent whitespace-nowrap">
                    <code className="rounded bg-canvas px-1.5 py-0.5 text-[12px]">{layer.folder}</code>
                  </td>
                  <td className="py-2.5 pr-4 text-ink whitespace-nowrap">{layer.stack}</td>
                  <td className="py-2.5 text-ink-muted">{layer.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Honest Feature Status */}
      <section aria-labelledby="about-features-heading" className="sx-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="sx-section-label">Verification Honesty</p>
            <h2 id="about-features-heading" className="font-display text-[22px] font-bold text-ink">
              Feature Status
            </h2>
            <p className="text-[13px] text-ink-muted">
              Only features actually run against the pretend rover are marked tested. Nothing unbuilt or hardware-only is claimed as verified.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
            <span className="sx-badge-live px-2.5 py-0.5">{testedCount} Tested with pretend rover</span>
            <span className="sx-badge-stale px-2.5 py-0.5">{notTestedCount} Not tested yet</span>
            <span className="sx-badge-offline px-2.5 py-0.5">{notBuiltCount} Not built</span>
          </div>
        </div>

        <div className="space-y-2.5 md:hidden" aria-label="Feature status cards">
          {FEATURE_STATUSES.map((f) => (
            <article key={f.name} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">{f.name}</span>
                <StatusBadge status={f.status} />
              </div>
              <p className="text-[12px] text-ink-muted">{f.note}</p>
            </article>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                <th className="py-2.5 pr-4 font-semibold">Feature</th>
                <th className="py-2.5 pr-4 font-semibold">Status</th>
                <th className="py-2.5 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {FEATURE_STATUSES.map((f) => (
                <tr key={f.name}>
                  <td className="py-2.5 pr-4 font-semibold text-ink">{f.name}</td>
                  <td className="py-2.5 pr-4"><StatusBadge status={f.status} /></td>
                  <td className="py-2.5 text-ink-muted">{f.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Hardware Parts */}
      <section aria-labelledby="about-hardware-heading" className="sx-card p-5 sm:p-6 space-y-4">
        <div>
          <p className="sx-section-label">Hardware Inventory</p>
          <h2 id="about-hardware-heading" className="flex items-center gap-2 font-display text-[22px] font-bold text-ink">
            <Cpu className="h-5 w-5 text-accent" aria-hidden="true" />
            Hardware Parts List
          </h2>
          <p className="text-[13px] text-ink-muted">
            Models stay marked <strong className="text-ink">Not confirmed</strong> until final selections are provided in <code className="rounded bg-canvas px-1 py-0.5 text-[12px] font-semibold text-ink">docs/parts-list.md</code>.
          </p>
        </div>

        <div className="space-y-2.5 md:hidden" aria-label="Hardware parts cards">
          {HARDWARE_PARTS.map((item) => (
            <article key={item.part} className="rounded-xl border border-border bg-surface-subtle p-3.5 text-[13px] space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink">{item.part}</span>
                <span className="inline-flex rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                  {item.model}
                </span>
              </div>
              <p className="text-[12px] text-ink-muted">{item.role}</p>
            </article>
          ))}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-border text-[12px] uppercase tracking-[0.06em] text-ink-muted">
                <th className="py-2.5 pr-4 font-semibold">Component</th>
                <th className="py-2.5 pr-4 font-semibold">Model</th>
                <th className="py-2.5 font-semibold">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {HARDWARE_PARTS.map((item) => (
                <tr key={item.part}>
                  <td className="py-2.5 pr-4 font-semibold text-ink whitespace-nowrap">{item.part}</td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <span className="inline-flex rounded-full border border-border-strong bg-canvas px-2.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                      {item.model}
                    </span>
                  </td>
                  <td className="py-2.5 text-ink-muted">{item.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
