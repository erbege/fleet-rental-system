import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Car, Eye, EyeOff, Loader2, Lock } from 'lucide-react';
import {
  api,
  hasAnyPermission,
  hasPermission,
  type FinancialTransaction,
  type Geofence,
  type ProfitLossReport,
  type Rental,
  type User,
  type Vehicle,
  type VehicleAlert,
  type VehicleIncident,
} from './lib/api';
import { Sidebar } from './components/Sidebar';
import { MobileSidebar } from './components/MobileSidebar';
import { MobileTableCards } from './components/MobileTableCards';
import { TopBar } from './components/TopBar';
import { AlertDrawer } from './components/AlertDrawer';
import { IncidentsDrawer } from './components/IncidentsDrawer';
import { LogoutConfirmModal } from './components/LogoutConfirmModal';
import { collectOperationalWarnings } from './lib/fleetAlerts';

const TelemetryView = lazy(() =>
  import('./views/TelemetryView').then((m) => ({ default: m.TelemetryView }))
);
const InventoryView = lazy(() =>
  import('./views/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const GarageView = lazy(() =>
  import('./views/GarageView').then((m) => ({ default: m.GarageView }))
);
const RentalsView = lazy(() =>
  import('./views/RentalsView').then((m) => ({ default: m.RentalsView }))
);
const FinanceView = lazy(() =>
  import('./views/FinanceView').then((m) => ({ default: m.FinanceView }))
);
const ReportsView = lazy(() =>
  import('./views/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const AuditLogsView = lazy(() =>
  import('./views/AuditLogsView').then((m) => ({ default: m.AuditLogsView }))
);
const ProfileView = lazy(() =>
  import('./views/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const UsersView = lazy(() =>
  import('./views/UsersView').then((m) => ({ default: m.UsersView }))
);
const RolesView = lazy(() =>
  import('./views/RolesView').then((m) => ({ default: m.RolesView }))
);
const FrontOfficeView = lazy(() =>
  import('./views/FrontOfficeView').then((m) => ({ default: m.FrontOfficeView }))
);
const MasterOpsView = lazy(() =>
  import('./views/MasterOpsView').then((m) => ({ default: m.MasterOpsView }))
);

export function App() {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState('owner@fleet.local');
  const [password, setPassword] = useState('password123');
  const [showPassword, setShowPassword] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [error, setError] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('fleet_sidebar_collapsed') === 'true'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [liveSync, setLiveSync] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('fleet_theme') === 'dark' ? 'dark' : 'light'
  );

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [alerts, setAlerts] = useState<VehicleAlert[]>([]);
  const [incidents, setIncidents] = useState<VehicleIncident[]>([]);
  const [geofences, setGeofences] = useState<Geofence[]>([]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [report, setReport] = useState<ProfitLossReport | null>(null);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [alertDrawerOpen, setAlertDrawerOpen] = useState(false);
  const [incidentDrawerOpen, setIncidentDrawerOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [systemPingMs, setSystemPingMs] = useState<number | null>(null);
  const [serverProcessingMs, setServerProcessingMs] = useState<number | null>(null);
  const [serverUptimeLabel, setServerUptimeLabel] = useState<string | null>(null);
  const [uptimeStats, setUptimeStats] = useState<{ ok: number; total: number }>({ ok: 0, total: 0 });
  const tickInFlightRef = useRef(false);

  const location = useLocation();

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('fleet_theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('fleet_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const loadData = useCallback(async (_currentUser: User) => {
    const t0 = performance.now();
    try {
      const res = await api.get('/dashboard/bootstrap');
      const rtt = Math.max(1, Math.round(performance.now() - t0));
      setSystemPingMs(rtt);
      setUptimeStats((prev) => ({ ok: prev.ok + 1, total: prev.total + 1 }));
      const data = res.data;
      setVehicles(data.vehicles ?? []);
      setAlerts(data.alerts ?? []);
      setRentals(data.rentals ?? []);
      setIncidents(data.incidents ?? []);
      setGeofences(data.geofences ?? []);
      setReport(data.report ?? null);
      setTransactions(data.transactions ?? []);
      if (data.system_health) {
        setServerProcessingMs(data.system_health.server_processing_ms ?? null);
        setServerUptimeLabel(data.system_health.server_uptime_label ?? null);
      }
    } catch (err) {
      setUptimeStats((prev) => ({ ok: prev.ok, total: prev.total + 1 }));
      throw err;
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('fleet_token');
    if (!token) return;
    api
      .get('/auth/me')
      .then((res) => {
        setUser(res.data);
        return loadData(res.data);
      })
      .catch(() => localStorage.removeItem('fleet_token'));
  }, [loadData]);

  // Live Telemetry & Alerts auto-sync (15s interval, 1 batched call, skips when hidden/in-flight)
  useEffect(() => {
    if (!user || !liveSync) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || tickInFlightRef.current) return;
      tickInFlightRef.current = true;
      const t0 = performance.now();
      api
        .get('/telemetry/tick')
        .then((res) => {
          const rtt = Math.max(1, Math.round(performance.now() - t0));
          setSystemPingMs(rtt);
          setUptimeStats((prev) => ({ ok: prev.ok + 1, total: prev.total + 1 }));
          setVehicles(res.data.vehicles ?? []);
          setAlerts(res.data.alerts ?? []);
          setIncidents(res.data.incidents ?? []);
          if (res.data.system_health) {
            setServerProcessingMs(res.data.system_health.server_processing_ms ?? null);
            setServerUptimeLabel(res.data.system_health.server_uptime_label ?? null);
          }
        })
        .catch(() => {
          setUptimeStats((prev) => ({ ok: prev.ok, total: prev.total + 1 }));
        })
        .finally(() => {
          tickInFlightRef.current = false;
        });
    }, 15000);
    return () => window.clearInterval(timer);
  }, [user, liveSync]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setError('');
    setLoggingIn(true);
    try {
      const res = await api.post('/auth/login', { email, password, device_name: 'web-ops-console' });
      localStorage.setItem('fleet_token', res.data.token);
      setUser(res.data.user);
      await loadData(res.data.user);
    } catch {
      setError('Login gagal. Periksa email dan password.');
    } finally {
      setLoggingIn(false);
    }
  };

  const confirmLogout = async () => {
    setLogoutModalOpen(false);
    await api.post('/auth/logout').catch(() => {});
    localStorage.removeItem('fleet_token');
    setUser(null);
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded-xl border border-surface-container bg-surface-container-lowest p-6 shadow-sm"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded bg-primary-container text-white">
              <Car className="h-5 w-5 text-secondary-container" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-on-surface">AutoFleet.IQ</h1>
              <p className="label-caps text-on-surface-variant">Fleet &amp; Telemetry Ops</p>
            </div>
          </div>

          {error && (
            <p className="mb-3 rounded bg-error-container p-2 text-xs font-medium text-on-error-container">
              {error}
            </p>
          )}

          <label className="label-caps mb-1 block text-on-surface-variant">Email Operator</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loggingIn}
            className="mb-3 h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface focus:border-secondary focus:outline-none disabled:opacity-60"
            required
          />

          <label className="label-caps mb-1 block text-on-surface-variant">Password</label>
          <div className="relative mb-4">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loggingIn}
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low pl-3 pr-10 text-sm text-on-surface focus:border-secondary focus:outline-none disabled:opacity-60"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              disabled={loggingIn}
              aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:pointer-events-none disabled:opacity-50"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <button
            type="submit"
            disabled={loggingIn}
            aria-busy={loggingIn}
            className="flex h-9 w-full items-center justify-center gap-2 rounded bg-primary-slate text-xs font-semibold text-white transition-colors hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-75"
          >
            {loggingIn ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-tertiary-emerald" />
                Memproses Login...
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 text-tertiary-emerald" />
                Masuk Ops Console
              </>
            )}
          </button>
        </form>
      </div>
    );
  }

  const { stnkWarnings, overdueRentals } = collectOperationalWarnings(vehicles, rentals);

  return (
    <div className="min-h-screen overflow-x-clip bg-surface text-on-surface">
      <MobileTableCards />

      <div className="no-print hidden lg:block">
        <Sidebar
          user={user}
          unitCount={vehicles.length}
          collapsed={sidebarCollapsed}
          pingMs={systemPingMs}
          uptimePct={uptimeStats.total > 0 ? (uptimeStats.ok / uptimeStats.total) * 100 : null}
          serverUptimeLabel={serverUptimeLabel}
          serverProcessingMs={serverProcessingMs}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onNavigate={() => setMobileNavOpen(false)}
        />
      </div>

      <MobileSidebar
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        user={user}
        onLogout={confirmLogout}
      />

      <div className={`transition-all duration-200 lg:pl-64 ${sidebarCollapsed ? 'lg:pl-16' : ''}`}>
        <div className="no-print">
          <TopBar
            user={user}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            activeUnitCount={vehicles.length}
            anomalyCount={alerts.length + stnkWarnings.length + overdueRentals.length}
            incidentCount={incidents.filter((i) => i.status !== 'resolved').length}
            sidebarCollapsed={sidebarCollapsed}
            liveSync={liveSync}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onToggleLiveSync={() => setLiveSync((s) => !s)}
            onOpenAlerts={() => setAlertDrawerOpen(true)}
            onOpenIncidents={() => setIncidentDrawerOpen(true)}
            onRequestLogout={() => setLogoutModalOpen(true)}
            onOpenMobileNav={() => setMobileNavOpen(true)}
          />
        </div>

        <main className="min-h-screen bg-surface pt-[calc(4rem+env(safe-area-inset-top))] pb-[env(safe-area-inset-bottom)] lg:pb-0">
          <Suspense
            fallback={
              <div className="p-6 font-telemetry text-xs text-on-surface-variant">
                Memuat modul...
              </div>
            }
          >
            <Routes>
              <Route
                path="/telemetry"
                element={
                  <TelemetryView
                    vehicles={vehicles}
                    alerts={alerts}
                    geofences={geofences}
                    userRole={user.role}
                    userPermissions={user.permissions}
                    searchQuery={searchQuery}
                    selectedVehicleId={selectedVehicleId}
                    onSelectVehicle={setSelectedVehicleId}
                    onOpenAlerts={() => setAlertDrawerOpen(true)}
                    onOpenIncidents={() => setIncidentDrawerOpen(true)}
                    onRefresh={() => loadData(user)}
                  />
                }
              />
              <Route
                path="/inventory"
                element={
                  <InventoryView
                    vehicles={vehicles}
                    userRole={user.role}
                    userPermissions={user.permissions}
                    searchQuery={searchQuery}
                    onRefresh={() => loadData(user)}
                  />
                }
              />
              {hasPermission(user, 'vehicles.transition') && (
                <Route
                  path="/garage"
                  element={
                    <GarageView
                      vehicles={vehicles}
                      searchQuery={searchQuery}
                      onRefresh={() => loadData(user)}
                    />
                  }
                />
              )}
              <Route
                path="/rentals"
                element={
                  <RentalsView
                    rentals={rentals}
                    vehicles={vehicles}
                    userRole={user.role}
                    userPermissions={user.permissions}
                    searchQuery={searchQuery}
                    onRefresh={() => loadData(user)}
                  />
                }
              />
              {hasPermission(user, 'finance.view') && (
                <Route
                  path="/finance"
                  element={
                    <FinanceView
                      report={report}
                      transactions={transactions}
                      vehicles={vehicles}
                      userRole={user.role}
                      userPermissions={user.permissions}
                      searchQuery={searchQuery}
                      onRefresh={() => loadData(user)}
                    />
                  }
                />
              )}
              {hasPermission(user, 'reports.view') && (
                <Route
                  path="/reports"
                  element={
                    <ReportsView
                      userRole={user.role}
                      userPermissions={user.permissions}
                      onRefresh={() => loadData(user)}
                    />
                  }
                />
              )}
              {hasPermission(user, 'audit.view') && (
                <Route path="/audit" element={<AuditLogsView searchQuery={searchQuery} />} />
              )}
              <Route
                path="/profile"
                element={<ProfileView user={user} onUserUpdated={setUser} />}
              />
              {hasAnyPermission(user, ['rentals.create', 'rentals.print_receipt', 'rentals.complete']) && (
                <Route
                  path="/front-office"
                  element={
                    <FrontOfficeView
                      vehicles={vehicles}
                      rentals={rentals}
                      onRefresh={() => loadData(user)}
                    />
                  }
                />
              )}
              {hasPermission(user, 'master_ops.view') && (
                <Route
                  path="/master-ops"
                  element={
                    <MasterOpsView
                      vehicles={vehicles}
                      userRole={user.role}
                      userPermissions={user.permissions}
                      searchQuery={searchQuery}
                      onRefresh={() => loadData(user)}
                    />
                  }
                />
              )}
              {hasPermission(user, 'settings.manage') && (
                <Route path="/settings" element={<SettingsView />} />
              )}
              {hasPermission(user, 'users.manage') && (
                <Route path="/users" element={<UsersView searchQuery={searchQuery} />} />
              )}
              {hasPermission(user, 'roles.manage') && (
                <Route path="/roles" element={<RolesView />} />
              )}
              <Route
                path="*"
                element={
                  <Navigate
                    to={
                      hasAnyPermission(user, ['vehicles.manage', 'vehicles.transition', 'finance.view'])
                        ? '/telemetry'
                        : hasPermission(user, 'rentals.create')
                          ? '/front-office'
                          : '/rentals'
                    }
                    replace
                  />
                }
              />
            </Routes>
          </Suspense>
        </main>
      </div>

      <AlertDrawer
        open={alertDrawerOpen}
        alerts={alerts}
        stnkWarnings={stnkWarnings}
        overdueRentals={overdueRentals}
        onClose={() => setAlertDrawerOpen(false)}
        onResolved={() => loadData(user)}
        onSelectVehicle={(vehicleId) => {
          setSelectedVehicleId(vehicleId);
          navigate('/telemetry');
        }}
        onNavigate={(path) => navigate(path)}
      />

      <IncidentsDrawer
        open={incidentDrawerOpen}
        incidents={incidents}
        vehicles={vehicles}
        defaultVehicleId={selectedVehicleId}
        onClose={() => setIncidentDrawerOpen(false)}
        onUpdated={() => loadData(user)}
      />

      <LogoutConfirmModal
        open={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={confirmLogout}
      />
    </div>
  );
}

export default App;
