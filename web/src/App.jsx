import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PAGE_ID, getPageById, PAGES } from './data/pages';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { LoginView } from './components/LoginView';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { EmergencyBanner } from './components/EmergencyBanner';
import { ResetEmergencyModal } from './components/ResetEmergencyModal';
import { LoadingBox } from './components/StateBox';
import {
  RoverConnectionProvider,
  useRoverConnection,
} from './context/RoverConnectionContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { IS_DEMO_MODE } from './lib/demoFlag';
import { formatModeName } from './lib/modeLabel';

const PlaceholderPage = lazy(() => import('./pages/PlaceholderPage').then((m) => ({ default: m.PlaceholderPage })));
const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const RobotControlPage = lazy(() => import('./pages/RobotControlPage').then((m) => ({ default: m.RobotControlPage })));
const LiveSurveillancePage = lazy(() => import('./pages/LiveSurveillancePage').then((m) => ({ default: m.LiveSurveillancePage })));
const VideoClipsPage = lazy(() => import('./pages/VideoClipsPage').then((m) => ({ default: m.VideoClipsPage })));
const AiIntelligencePage = lazy(() => import('./pages/AiIntelligencePage').then((m) => ({ default: m.AiIntelligencePage })));
const OperatingModesPage = lazy(() => import('./pages/OperatingModesPage').then((m) => ({ default: m.OperatingModesPage })));
const SensorMonitoringPage = lazy(() => import('./pages/SensorMonitoringPage').then((m) => ({ default: m.SensorMonitoringPage })));
const BatteryPowerPage = lazy(() => import('./pages/BatteryPowerPage').then((m) => ({ default: m.BatteryPowerPage })));
const MotorManagementPage = lazy(() => import('./pages/MotorManagementPage').then((m) => ({ default: m.MotorManagementPage })));
const SystemHealthPage = lazy(() => import('./pages/SystemHealthPage').then((m) => ({ default: m.SystemHealthPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const LogsHistoryPage = lazy(() => import('./pages/LogsHistoryPage').then((m) => ({ default: m.LogsHistoryPage })));
const NetworkPage = lazy(() => import('./pages/NetworkPage').then((m) => ({ default: m.NetworkPage })));
const SecurityPage = lazy(() => import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const MissionSessionsPage = lazy(() => import('./pages/MissionSessionsPage').then((m) => ({ default: m.MissionSessionsPage })));
const AnalyticsReportsPage = lazy(() => import('./pages/AnalyticsReportsPage').then((m) => ({ default: m.AnalyticsReportsPage })));
const DeviceManagementPage = lazy(() => import('./pages/DeviceManagementPage').then((m) => ({ default: m.DeviceManagementPage })));
const MapNavigationPage = lazy(() => import('./pages/MapNavigationPage').then((m) => ({ default: m.MapNavigationPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));

function readPageIdFromHash() {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  const match = PAGES.find((page) => page.id === raw);
  return match ? match.id : DEFAULT_PAGE_ID;
}

function AuthenticatedShell() {
  const [activePageId, setActivePageId] = useState(readPageIdFromHash);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const headingRef = useRef(null);
  const mobileTriggerRef = useRef(null);
  const hasMountedRef = useRef(false);

  const { user, logout } = useAuth();
  const conn = useRoverConnection();
  const { settings } = useSettings();
  const robotName = settings.general?.robotName || 'Sentrix 2';
  const batteryLimits = settings.battery || { lowVoltageV: 11.1, criticalVoltageV: 10.5 };
  const activePage = getPageById(activePageId);

  useEffect(() => {
    function handleHashChange() {
      setActivePageId(readPageIdFromHash());
    }
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    document.title = `${robotName} — ${activePage.title}`;
    if (hasMountedRef.current) {
      headingRef.current?.focus();
    } else {
      hasMountedRef.current = true;
    }
  }, [activePage, robotName]);

  const handleSelectPage = useCallback((pageId) => {
    setActivePageId(pageId);
    const nextHash = `#/${pageId}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const handleOpenAlerts = useCallback(() => {
    handleSelectPage('alerts');
  }, [handleSelectPage]);

  const handleCloseMobile = useCallback(() => setMobileMenuOpen(false), []);
  const handleOpenMobile = useCallback(() => setMobileMenuOpen(true), []);
  const handleToggleCollapse = useCallback(() => setSidebarCollapsed((prev) => !prev), []);
  const handleOpenChangePassword = useCallback(() => setChangePasswordOpen(true), []);
  const handleCloseChangePassword = useCallback(() => setChangePasswordOpen(false), []);
  const handleOpenResetModal = useCallback(() => setResetModalOpen(true), []);
  const handleCloseResetModal = useCallback(() => setResetModalOpen(false), []);
  const handleEmergencyStop = useCallback(() => conn.triggerEstop('operator_estop'), [conn.triggerEstop]);
  const handleConfirmReset = useCallback((confirm, reason) => conn.resetEstop(confirm, reason), [conn.resetEstop]);

  const sysMeta = conn.getStreamMeta('system');
  const batMeta = conn.getStreamMeta('battery');
  const emergencyLatched = Boolean(conn.emergency?.latched || sysMeta.entry?.data?.estop_latched);

  const rawMode = sysMeta.entry?.data?.mode;
  const displayMode = rawMode ? formatModeName(rawMode) : 'Unknown';
  const modeLabel = emergencyLatched
    ? 'Emergency'
    : !sysMeta.entry
      ? 'Unknown'
      : sysMeta.stale
        ? `${displayMode} (Stale)`
        : displayMode;

  const batData = batMeta.entry?.data;
  const isBatteryLow = Boolean(
    batData?.low_voltage_warning ||
      (typeof batData?.voltage_v === 'number' && batData.voltage_v < batteryLimits.lowVoltageV)
  );
  const batteryLabel = !batMeta.entry
    ? 'Unknown'
    : batMeta.stale
      ? `${batData.soc_pct != null ? `${batData.soc_pct}%` : 'Unknown'} (Stale)`
      : `${batData.soc_pct != null ? `${batData.soc_pct}%` : 'Unknown'} · ${batData.voltage_v != null ? `${batData.voltage_v}V` : 'Unknown'}${isBatteryLow ? ' Low' : ''}`;

  const unreadAlertsLabel =
    conn.unreadAlertCount !== null ? String(conn.unreadAlertCount) : 'Unknown';

  const operatorLabel = user ? `${user.username} (${user.role})` : 'Unknown';

  return (
    <div className="flex min-h-screen bg-canvas text-ink lg:h-screen lg:overflow-hidden">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Sidebar
        robotName={robotName}
        activePageId={activePageId}
        onSelectPage={handleSelectPage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={handleCloseMobile}
        collapsed={sidebarCollapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileTriggerRef={mobileTriggerRef}
      />

      <div className="flex min-w-0 flex-1 flex-col lg:min-h-0 lg:overflow-hidden">
        <TopBar
          robotName={robotName}
          robotId="Unknown"
          isSimulated={conn.isSimulated}
          connectionState={conn.connectionState}
          mode={modeLabel}
          battery={batteryLabel}
          batteryWarning={isBatteryLow}
          operator={operatorLabel}
          unreadAlerts={unreadAlertsLabel}
          mobileMenuOpen={mobileMenuOpen}
          onOpenMobileMenu={handleOpenMobile}
          onOpenAlerts={handleOpenAlerts}
          onOpenChangePassword={handleOpenChangePassword}
          disableChangePassword={false}
          onLogout={logout}
          onEmergencyStop={handleEmergencyStop}
          emergencyLatched={emergencyLatched}
          mobileTriggerRef={mobileTriggerRef}
        />

        <EmergencyBanner
          emergency={conn.emergency}
          userRole={user?.role}
          onOpenReset={handleOpenResetModal}
          onDismissNotice={conn.clearResetNotice}
        />

        {IS_DEMO_MODE && (
          <div
            role="note"
            className="landscape-demo-banner border-b border-stale-border bg-stale-bg px-3 py-1 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] text-center text-[11px] font-bold text-stale-ink sm:px-4 sm:py-1.5 sm:text-xs"
          >
            <span className="sm:hidden">DEMO MODE — Simulated in browser (no server).</span>
            <span className="hidden sm:inline">
              DEMO MODE — Running in your browser with simulated data (no backend server connected).
            </span>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="landscape-main flex-1 p-2 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:p-4 sm:pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:overflow-y-auto lg:p-4 lg:pb-4 focus:outline-none"
        >
          <Suspense fallback={<LoadingBox title="Loading page" description="Opening selected screen." />}>
          {activePage.id === 'overview' ? (
            <OverviewPage
              page={activePage}
              headingRef={headingRef}
              onNavigate={handleSelectPage}
            />
          ) : activePage.id === 'robot-control' ? (
            <RobotControlPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'live-surveillance' ? (
            <LiveSurveillancePage
              page={activePage}
              headingRef={headingRef}
              onNavigate={handleSelectPage}
            />
          ) : activePage.id === 'video-clips' ? (
            <VideoClipsPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'ai-intelligence' ? (
            <AiIntelligencePage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'operating-modes' ? (
            <OperatingModesPage
              page={activePage}
              headingRef={headingRef}
              onNavigate={handleSelectPage}
            />
          ) : activePage.id === 'logs-history' ? (
            <LogsHistoryPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'sensor-monitoring' ? (
            <SensorMonitoringPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'battery-power' ? (
            <BatteryPowerPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'motor-management' ? (
            <MotorManagementPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'system-health' ? (
            <SystemHealthPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'alerts' ? (
            <AlertsPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'network' ? (
            <NetworkPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'security-users' ? (
            <SecurityPage
              page={activePage}
              headingRef={headingRef}
              onOpenChangePassword={handleOpenChangePassword}
            />
          ) : activePage.id === 'mission-sessions' ? (
            <MissionSessionsPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'analytics-reports' ? (
            <AnalyticsReportsPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'device-management' ? (
            <DeviceManagementPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'map-navigation' ? (
            <MapNavigationPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'settings' ? (
            <SettingsPage
              page={activePage}
              headingRef={headingRef}
              onNavigate={handleSelectPage}
            />
          ) : activePage.id === 'about' ? (
            <AboutPage page={activePage} headingRef={headingRef} />
          ) : (
            <PlaceholderPage
              page={activePage}
              headingRef={headingRef}
              onNavigate={handleSelectPage}
            />
          )}
          </Suspense>
        </main>
      </div>

      <MobileBottomNav
        activePageId={activePageId}
        onSelectPage={handleSelectPage}
        onOpenMore={handleOpenMobile}
        mobileMenuOpen={mobileMenuOpen}
        unreadAlerts={unreadAlertsLabel}
      />

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={handleCloseChangePassword}
      />

      <ResetEmergencyModal
        open={resetModalOpen}
        onClose={handleCloseResetModal}
        onConfirmReset={handleConfirmReset}
      />
    </div>
  );
}

function AuthGate() {
  const { authState } = useAuth();

  if (authState === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md">
          <LoadingBox title="Checking session" description="Verifying authentication with server." />
        </div>
      </div>
    );
  }

  if (authState !== 'authenticated') {
    return <LoginView />;
  }

  return (
    <SettingsProvider>
      <RoverConnectionProvider>
        <AuthenticatedShell />
      </RoverConnectionProvider>
    </SettingsProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
