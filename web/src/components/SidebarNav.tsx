import {
  BadgeDollarSign,
  BarChart3,
  Car,
  FileText,
  Printer,
  Satellite,
  ShieldCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { hasAnyPermission, hasPermission, type User } from '../lib/api';

interface SidebarNavProps {
  user: User;
  collapsed: boolean;
  onNavigate?: () => void;
}

export function SidebarNav({ user, collapsed, onNavigate }: SidebarNavProps) {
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
    <nav className="flex flex-col gap-1 px-2.5">
      {navItems
        .filter((item) => item.visible)
        .map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={onNavigate}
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
  );
}