import {
  Activity,
  BadgeDollarSign,
  BarChart3,
  Car,
  ChevronLeft,
  ChevronRight,
  FileText,
  Lock,
  Printer,
  Satellite,
  ShieldCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { hasAnyPermission, hasPermission, type User } from '../lib/api';

interface SidebarProps {
  user: User;
  unitCount: number;
  collapsed: boolean;
  pingMs?: number | null;
  uptimePct?: number | null;
  serverUptimeLabel?: string | null;
  serverProcessingMs?: number | null;
  onToggleCollapse: () => void;
}

function formatWibTime(): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

export function Sidebar({
  user,
  unitCount,
  collapsed,
  pingMs = null,
  uptimePct = null,
  serverUptimeLabel = null,
  serverProcessingMs = null,
  onToggleCollapse,
}: SidebarProps) {
  const [wibTime, setWibTime] = useState(formatWibTime);

  useEffect(() => {
    const timer = setInterval(() => {
      setWibTime(formatWibTime());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const canViewTelemetry = hasAnyPermission(user, [
    'vehicles.manage',
    'vehicles.transition',
    'vehicles.cutoff',
    'geofences.manage',
    'alerts.resolve',
    'incidents.manage',
    'finance.view',
  ]);
  const canViewFrontOffice = hasAnyPermission(user, [
    'rentals.create',
    'rentals.print_receipt',
    'rentals.complete',
  ]);
  const canViewInventory = hasAnyPermission(user, [
    'vehicles.manage',
    'vehicles.transition',
    'finance.view',
  ]);
  const canViewGarage = hasPermission(user, 'vehicles.transition');
  const canViewMasterOps = hasPermission(user, 'master_ops.view');
  const canViewFinance = hasPermission(user, 'finance.view');
  const canViewReports = hasPermission(user, 'reports.view');
  const canViewAudit = hasPermission(user, 'audit.view');

  const navItems: Array<{
    path: string;
    label: string;
    icon: typeof Satellite;
    liveDot?: boolean;
    visible: boolean;
  }> = [
    { path: '/telemetry', label: 'Live GPS & Telemetry', icon: Satellite, liveDot: true, visible: canViewTelemetry },
    { path: '/front-office', label: 'Front Office (POS)', icon: Printer, visible: canViewFrontOffice },
    { path: '/inventory', label: 'Armada Kendaraan', icon: Car, visible: canViewInventory },
    { path: '/garage', label: 'Inspeksi & Maintenance', icon: Wrench, visible: canViewGarage },
    { path: '/rentals', label: 'Kontrak Sewa', icon: FileText, visible: true },
    { path: '/master-ops', label: 'Supir, Tarif & Uang Jalan', icon: BadgeDollarSign, visible: canViewMasterOps },
    { path: '/finance', label: 'Keuangan & Profit', icon: Wallet, visible: canViewFinance },
    { path: '/reports', label: 'Laporan & Insight', icon: BarChart3, visible: canViewReports },
    { path: '/audit', label: 'Audit & Activity Log', icon: ShieldCheck, visible: canViewAudit },
  ];

  return (
    <aside
      className={`fixed left-0 top-0 z-50 flex h-full flex-col justify-between bg-surface-container-low shadow-[0_1px_8px_rgba(0,0,0,0.04)] transition-all duration-200 ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      <div className="flex flex-col">
        {/* Brand Header + Collapse Toggle */}
        <div
          className={`flex h-16 items-center bg-surface-container-lowest/60 backdrop-blur-xl ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-primary-container text-white">
              <Car className="h-4 w-4 text-secondary-container" />
            </div>
            {!collapsed && (
              <div className="flex flex-col truncate">
                <span className="text-[15px] font-bold leading-none tracking-tight text-on-surface">
                  AutoFleet.IQ
                </span>
                <span className="label-caps mt-0.5 text-on-surface-variant">
                  Fleet Telemetry Core
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            aria-label={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface ${
              collapsed ? 'absolute -right-3.5 top-4.5 border border-surface-container bg-surface-container-lowest shadow-sm' : ''
            }`}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Encryption Status Pill */}
        <div className="px-2.5 py-2">
          {collapsed ? (
            <div
              title="AES-256 GEOFENCE — SYNCED"
              className="mb-2 flex items-center justify-center rounded bg-surface-container py-1.5 text-secondary"
            >
              <Lock className="h-3.5 w-3.5" />
            </div>
          ) : (
            <div className="mb-2 flex items-center justify-between rounded bg-surface-container px-2.5 py-1.5 font-telemetry text-[11px] font-medium text-on-surface-variant">
              <div className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-secondary" />
                <span>AES-256 GEOFENCE</span>
              </div>
              <span className="label-caps text-on-tertiary-container">SYNCED</span>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex flex-col gap-1 px-2.5">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `relative flex w-full items-center rounded py-2 text-left text-sm transition-colors ${
                      collapsed ? 'justify-center px-0' : 'justify-between px-3'
                    } ${
                      isActive
                        ? 'bg-primary-container font-bold text-on-primary shadow-sm'
                        : 'font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span>{item.label}</span>}
                  </span>
                  {item.liveDot && (
                    <span
                      className={`h-2 w-2 rounded-full bg-secondary-sky animate-pulse ${
                        collapsed ? 'absolute right-2 top-2' : ''
                      }`}
                    />
                  )}
                </NavLink>
              );
            })}
        </nav>
      </div>

      {/* System Telemetry Footer */}
      {(() => {
        const pingDisplay = pingMs !== null ? `${pingMs}ms` : '...';
        const uptimeDisplay =
          uptimePct !== null ? `${uptimePct.toFixed(2)}%` : '...';
        const uptimeFooterText = serverUptimeLabel
          ? `UP ${serverUptimeLabel} • ${uptimePct !== null ? `${uptimePct.toFixed(0)}%` : '...'}`
          : `UPTIME ${uptimeDisplay}`;
        const tooltipText = [
          `Ping API: ${pingDisplay}`,
          serverProcessingMs !== null ? `Backend/DB: ${serverProcessingMs}ms` : null,
          `${wibTime} WIB`,
          `${unitCount} Units Online`,
          `API Uptime: ${uptimeDisplay}`,
          serverUptimeLabel ? `OS Server Uptime: ${serverUptimeLabel}` : null,
        ]
          .filter(Boolean)
          .join(' • ');

        return (
          <div className="flex flex-col gap-2 bg-surface-container-lowest/40 p-2.5">
            {collapsed ? (
              <div
                title={tooltipText}
                className="flex items-center justify-center rounded bg-surface-container p-2 text-secondary"
              >
                <Activity className="h-4 w-4" />
              </div>
            ) : (
              <>
                <div
                  title={tooltipText}
                  className="flex items-center justify-between rounded bg-surface-container p-2"
                >
                  <div className="flex flex-col">
                    <span className="label-caps text-on-surface-variant">System Ping</span>
                    <span className="font-telemetry text-xs font-semibold text-on-surface">
                      {pingDisplay} • {wibTime} WIB
                    </span>
                  </div>
                  <Activity className="h-4 w-4 text-secondary" />
                </div>
                <div
                  title={tooltipText}
                  className="flex items-center justify-between px-1 text-on-surface-variant"
                >
                  <span className="label-caps">{unitCount} Units Online</span>
                  <span
                    className={`label-caps ${
                      uptimePct !== null && uptimePct < 95
                        ? 'text-error'
                        : 'text-on-tertiary-container'
                    }`}
                  >
                    {uptimeFooterText}
                  </span>
                </div>
              </>
            )}
          </div>
        );
      })()}
    </aside>
  );
}
