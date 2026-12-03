import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  LifeBuoy,
  LogOut,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { hasPermission, type User } from '../lib/api';

interface TopBarProps {
  user: User;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeUnitCount: number;
  anomalyCount: number;
  incidentCount: number;
  sidebarCollapsed: boolean;
  liveSync: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onToggleLiveSync: () => void;
  onOpenAlerts: () => void;
  onOpenIncidents: () => void;
  onRequestLogout: () => void;
}

export function TopBar({
  user,
  searchQuery,
  onSearchChange,
  activeUnitCount,
  anomalyCount,
  incidentCount,
  sidebarCollapsed,
  liveSync,
  theme,
  onToggleTheme,
  onToggleLiveSync,
  onOpenAlerts,
  onOpenIncidents,
  onRequestLogout,
}: TopBarProps) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const canSettings = hasPermission(user, 'settings.manage');
  const canUsers = hasPermission(user, 'users.manage');
  const canRoles = hasPermission(user, 'roles.manage');

  const go = (path: string) => {
    setMenuOpen(false);
    navigate(path);
  };

  return (
    <header
      className={`fixed right-0 top-0 z-40 flex h-16 items-center justify-between bg-surface/85 px-6 shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-xl transition-all duration-200 ${
        sidebarCollapsed ? 'left-16' : 'left-64'
      }`}
    >
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onToggleLiveSync}
          title="Toggle Live Telemetry Auto-Sync (15s)"
          className="flex items-center gap-2 rounded bg-surface-container px-3 py-1 text-on-surface transition-colors hover:bg-surface-container-high"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              liveSync ? 'bg-secondary-container animate-ping' : 'bg-outline-variant'
            }`}
          />
          <span className="font-telemetry text-xs font-medium">
            Live Stream: {liveSync ? '15s Sync' : 'Paused'} ({activeUnitCount} Units)
          </span>
        </button>

        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-on-surface-variant" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search Plat No, Brand, or Rental ID..."
            className="h-9 w-72 rounded bg-surface-container-low pl-9 pr-3 text-[13px] text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 focus:ring-secondary"
          />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label="Toggle Theme"
          className="flex h-8 w-8 items-center justify-center rounded border border-outline-variant/60 bg-surface-container-low text-on-surface transition-colors hover:bg-surface-container"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenIncidents}
          className="flex items-center gap-1.5 rounded border border-outline-variant/60 bg-surface-container-low px-2.5 py-1 text-on-surface transition-colors hover:bg-surface-container"
        >
          <LifeBuoy className="h-4 w-4 text-error" />
          <span className="label-caps">SOS / Insiden ({incidentCount})</span>
        </button>

        <button
          type="button"
          onClick={onOpenAlerts}
          className={`flex items-center gap-1.5 rounded px-2.5 py-1 transition-colors ${
            anomalyCount > 0
              ? 'bg-error-container text-on-error-container hover:bg-error-container/80'
              : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
          }`}
        >
          <AlertTriangle className={`h-4 w-4 ${anomalyCount > 0 ? 'animate-pulse' : ''}`} />
          <span className="label-caps">
            {anomalyCount} {anomalyCount === 1 ? 'Anomaly' : 'Anomalies'}
          </span>
        </button>

        {/* Avatar & User Dropdown */}
        <div ref={dropdownRef} className="relative border-l border-surface-container pl-3">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            title={`${user.name} (${user.role.replace('_', ' ')})`}
            aria-label="User Menu"
            className="flex items-center justify-center rounded-full p-0.5 transition-colors hover:ring-2 hover:ring-secondary/50"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-slate font-telemetry text-xs font-bold text-white">
              {user.name
                .split(' ')
                .slice(0, 2)
                .map((n) => n[0])
                .join('')
                .toUpperCase()}
            </div>
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-56 rounded-lg border border-outline-variant/50 bg-surface-container-lowest py-1.5 shadow-xl">
              <div className="border-b border-surface-container px-3 py-2">
                <p className="truncate text-xs font-semibold text-on-surface">{user.name}</p>
                <p className="truncate font-telemetry text-[11px] text-on-surface-variant">
                  {user.email}
                </p>
              </div>

              <button
                type="button"
                onClick={() => go('/profile')}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-on-surface hover:bg-surface-container"
              >
                <UserIcon className="h-3.5 w-3.5 text-secondary" />
                <span>Profil &amp; Ubah Password</span>
              </button>

              {canSettings && (
                <button
                  type="button"
                  onClick={() => go('/settings')}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-on-surface hover:bg-surface-container"
                >
                  <Settings className="h-3.5 w-3.5 text-secondary" />
                  <span>Settings (Perusahaan &amp; Garasi)</span>
                </button>
              )}
              {canUsers && (
                <button
                  type="button"
                  onClick={() => go('/users')}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-on-surface hover:bg-surface-container"
                >
                  <Users className="h-3.5 w-3.5 text-secondary" />
                  <span>Kelola User</span>
                </button>
              )}
              {canRoles && (
                <button
                  type="button"
                  onClick={() => go('/roles')}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-on-surface hover:bg-surface-container"
                >
                  <Shield className="h-3.5 w-3.5 text-secondary" />
                  <span>Kelola Role &amp; Permission</span>
                </button>
              )}

              <div className="my-1 border-t border-surface-container" />

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onRequestLogout();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold text-error hover:bg-error-container/40"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Logout</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
