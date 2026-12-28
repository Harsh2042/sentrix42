import { ArrowRight } from 'lucide-react';
import {
  EmptyBox,
  LoadingBox,
  UnavailableBox,
  StaleBox,
  ErrorBox,
} from '../components/StateBox';

const SETTINGS_LINKS = [
  { id: 'battery-power', title: 'Battery Limits', desc: 'Set low and critical voltage warnings.' },
  { id: 'motor-management', title: 'Motor Limits', desc: 'Set maximum speed limit and calibration.' },
  { id: 'live-surveillance', title: 'Camera Settings', desc: 'Camera address and Viewer access toggle.' },
  { id: 'ai-intelligence', title: 'AI Settings', desc: 'Detection confidence and alert toggle.' },
  { id: 'logs-history', title: 'Log Retention', desc: 'Choose how many days to keep logs.' },
  { id: 'security-users', title: 'Users & Passwords', desc: 'Manage accounts, roles, and password changes.' },
];

const SUMMARY_FIELDS = [
  { label: 'Robot ID', value: 'Unknown' },
  { label: 'Connection', value: 'Unknown' },
  { label: 'Operating Mode', value: 'Unknown' },
  { label: 'Battery', value: 'Unknown' },
  { label: 'Current Operator', value: 'Unknown' },
  { label: 'Unread Alerts', value: 'Unknown' },
];

export function PlaceholderPage({ page, headingRef, onNavigate }) {
  const Icon = page.icon;
  const isOverview = page.id === 'overview';
  const isSettings = page.id === 'settings';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface text-accent shadow-[0_2px_10px_rgb(23_19_16_/_0.04)]"
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink focus:outline-none"
          >
            {page.title}
          </h1>
          <p className="text-[15px] text-ink-muted">
            {isSettings
              ? 'Jump directly to each setting area. Global preferences are not built yet.'
              : 'This page is planned and not connected yet.'}
          </p>
        </div>
      </div>

      {isSettings && (
        <section aria-label="Settings directory" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SETTINGS_LINKS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate?.(item.id)}
              className="sx-card flex min-h-11 flex-col items-start justify-between gap-3 p-5 text-left transition-colors hover:bg-soft-purple/40 cursor-pointer"
            >
              <div>
                <h2 className="font-display text-[18px] font-bold text-ink">{item.title}</h2>
                <p className="mt-1 text-[14px] text-ink-muted">{item.desc}</p>
              </div>
              <span className="sx-link">
                Open <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          ))}
        </section>
      )}

      {/* Every empty page explicitly states "Not built yet" */}
      <EmptyBox
        title="Not built yet"
        description={
          isSettings
            ? 'Global app preferences are not built yet. Use the shortcuts above to adjust current settings.'
            : `The ${page.title} page layout is ready, but its features are not built yet.`
        }
      />

      {isOverview && (
        <>
          {/* Summary cards confirming unknown values read "Unknown" */}
          <section aria-labelledby="unknown-summary-heading" className="space-y-3">
            <h2
              id="unknown-summary-heading"
              className="text-lg font-semibold text-ink"
            >
              Status Summary
            </h2>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {SUMMARY_FIELDS.map((field) => (
                <div
                  key={field.label}
                  className="rounded-lg border border-border bg-surface p-4"
                >
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    {field.label}
                  </dt>
                  <dd className="mt-1 font-mono text-lg font-bold text-ink">
                    {field.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* Reference preview of all 5 reusable state boxes */}
          <section aria-labelledby="state-boxes-heading" className="space-y-3">
            <div>
              <h2
                id="state-boxes-heading"
                className="text-lg font-semibold text-ink"
              >
                Reusable State Boxes
              </h2>
              <p className="text-sm text-ink-muted">
                Shared containers for loading, empty, unavailable, stale, and
                error states across future phases.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <LoadingBox
                compact
                title="Loading"
                description="Waiting for data from the server or rover."
              />
              <EmptyBox
                compact
                title="Not built yet"
                description="Shown when a section has no records or has not been built yet."
              />
              <UnavailableBox
                compact
                title="Unavailable"
                description="Shown when a subsystem or reading is offline or not fitted."
              />
              <StaleBox
                compact
                title="Stale reading"
                description="Shown when data has not refreshed within its allowed window."
                lastUpdated="Unknown"
              />
              <ErrorBox
                compact
                title="Error"
                description="Shown when a request fails or a reading reports a fault."
                className="md:col-span-2"
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
