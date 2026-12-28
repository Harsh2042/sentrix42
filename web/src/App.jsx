import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_PAGE_ID, getPageById, PAGES } from './data/pages';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { OverviewPage } from './pages/OverviewPage';
import { RobotControlPage } from './pages/RobotControlPage';
import { LiveSurveillancePage } from './pages/LiveSurveillancePage';
import { AiIntelligencePage } from './pages/AiIntelligencePage';
import { OperatingModesPage } from './pages/OperatingModesPage';
import { SensorMonitoringPage } from './pages/SensorMonitoringPage';
import { BatteryPowerPage } from './pages/BatteryPowerPage';
import { MotorManagementPage } from './pages/MotorManagementPage';
import { SystemHealthPage } from './pages/SystemHealthPage';
import { AlertsPage } from './pages/AlertsPage';
import { LogsHistoryPage } from './pages/LogsHistoryPage';
import { NetworkPage } from './pages/NetworkPage';
import { SecurityPage } from './pages/SecurityPage';
import { MissionSessionsPage } from './pages/MissionSessionsPage';
import { AnalyticsReportsPage } from './pages/AnalyticsReportsPage';
import { DeviceManagementPage } from './pages/DeviceManagementPage';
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
import { IS_DEMO_MODE } from './lib/demoRuntime';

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
  const activePage = getPageById(activePageId);

  useEffect(() => {
    function handleHashChange() {
      setActivePageId(readPageIdFromHash());
    }
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    document.title = `Sentrix 2 — ${activePage.title}`;
    if (hasMountedRef.current) {
      headingRef.current?.focus();
    } else {
      hasMountedRef.current = true;
    }
  }, [activePage]);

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
  const displayMode =
    rawMode === 'standby'
      ? 'Standby'
      : rawMode === 'manual'
        ? 'Manual'
        : rawMode === 'monitoring'
          ? 'Monitoring'
          : rawMode === 'assisted'
            ? 'Assisted'
            : rawMode === 'autonomous'
              ? 'Autonomous'
              : rawMode;
  const modeLabel = emergencyLatched
    ? 'Emergency'
    : !sysMeta.entry
      ? 'Unknown'
      : sysMeta.stale
        ? `${displayMode} (Stale)`
        : `${displayMode} (Sim)`;

  const batData = batMeta.entry?.data;
  const batteryLabel = !batMeta.entry
    ? 'Unknown'
    : batMeta.stale
      ? `${batData.soc_pct != null ? `${batData.soc_pct}%` : 'Unknown'} (Stale)`
      : `${batData.soc_pct != null ? `${batData.soc_pct}%` : 'Unknown'} · ${batData.voltage_v != null ? `${batData.voltage_v}V` : 'Unknown'}${batData.low_voltage_warning ? ' Low' : ''}`;

  const unreadAlertsLabel =
    conn.unreadAlertCount !== null ? String(conn.unreadAlertCount) : 'Unknown';

  const operatorLabel = user ? `${user.username} (${user.role})` : 'Unknown';

  return (
    <div className="flex min-h-screen bg-canvas text-ink lg:h-screen lg:overflow-hidden">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Sidebar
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
          robotName="Sentrix 2"
          robotId="Unknown"
          isSimulated={conn.isSimulated}
          connectionState={conn.connectionState}
          mode={modeLabel}
          battery={batteryLabel}
          batteryWarning={Boolean(batMeta.entry?.data?.low_voltage_warning)}
          operator={operatorLabel}
          unreadAlerts={unreadAlertsLabel}
          mobileMenuOpen={mobileMenuOpen}
          onOpenMobileMenu={handleOpenMobile}
          onOpenAlerts={handleOpenAlerts}
          onOpenChangePassword={handleOpenChangePassword}
          disableChangePassword={IS_DEMO_MODE}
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
            className="border-b border-stale-border bg-stale-bg px-4 py-1.5 text-center text-xs font-bold text-stale-ink"
          >
            DEMO MODE — Running in your browser with simulated data (no backend server connected).
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 sm:p-6 lg:overflow-y-auto lg:p-8 focus:outline-none"
        >
          {activePage.id === 'overview' ? (
            <OverviewPage
              page={activePage}
              headingRef={headingRef}
              onNavigate={handleSelectPage}
            />
          ) : activePage.id === 'robot-control' ? (
            <RobotControlPage page={activePage} headingRef={headingRef} />
          ) : activePage.id === 'live-surveillance' ? (
            <LiveSurveillancePage page={activePage} headingRef={headingRef} />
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
          ) : (
            <PlaceholderPage page={activePage} headingRef={headingRef} />
          )}
        </main>
      </div>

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
    <RoverConnectionProvider>
      <AuthenticatedShell />
    </RoverConnectionProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
