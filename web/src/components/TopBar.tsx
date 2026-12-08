import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  LifeBuoy,
  LogOut,
  Menu,
  Moon,
  Radio,
  Search,
  Settings,
  Shield,
  Sun,
  User as UserIcon,
  Users,
  X,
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
  onOpenMobileNav: () => void;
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
  onOpenMobileNav,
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
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchRef.current?.focus();
    }
  }, [mobileSearchOpen]);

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
      className={`fixed left-0 right-0 top-0 z-40 flex flex-col bg-surface/85 pt-[env(safe-area-inset-top)] shadow-[0_1px_8px_rgba(0,0,0,0.04)] backdrop-blur-xl transition-all duration-200 ${
        sidebarCollapsed ? 'lg:left-16' : 'lg:left-64'
      }`}
    >
      <div className="flex h-16 w-full items-center justify-between gap-1.5 px-2.5 sm:gap-2 sm:px-4 lg:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2 lg:gap-4">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Buka menu navigasi"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onToggleLiveSync}
            aria-pressed={liveSync}
            title={`Live Stream: ${liveSync ? '15s Sync' : 'Paused'} (${activeUnitCount} Units)`}
            aria-label={`Toggle Live Telemetry Auto-Sync (${liveSync ? '15s Sync' : 'Paused'}, ${activeUnitCount} Units)`}
            className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded border transition-colors sm:h-8 sm:w-8 ${
              liveSync
                ? 'border-secondary/40 bg-secondary/10 text-secondary hover:bg-secondary/20'
                : 'border-outline-variant/60 bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
            }`}
          >
            <Radio className="h-4 w-4" />
            {liveSync && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-secondary-container animate-ping" />
            )}
          </button>

          <div className="relative hidden min-w-0 flex-1 items-center sm:flex lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-on-surface-variant" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search Plat No, Brand, or Rental ID..."
              className="h-9 w-full rounded bg-surface-container-low pl-9 pr-3 text-[13px] text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 focus:ring-secondary"
            />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2 md:gap-3">
          <button
            type="button"
            onClick={() => setMobileSearchOpen((o) => !o)}
            aria-label={mobileSearchOpen ? 'Tutup pencarian' : 'Buka pencarian'}
            className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded border transition-colors sm:hidden ${
              mobileSearchOpen || searchQuery
                ? 'border-secondary bg-secondary/10 text-secondary'
                : 'border-outline-variant/60 bg-surface-container-low text-on-surface hover:bg-surface-container'
            }`}
          >
            {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
            {!mobileSearchOpen && searchQuery && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-secondary" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle Theme"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-outline-variant/60 bg-surface-container-low text-on-surface transition-colors hover:bg-surface-container sm:h-8 sm:w-8"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onOpenIncidents}
            aria-label={`SOS / Insiden (${incidentCount})`}
            className="flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded border border-outline-variant/60 bg-surface-container-low px-2 text-on-surface transition-colors hover:bg-surface-container sm:h-auto sm:min-w-0 sm:p-2 md:px-2.5"
          >
            <LifeBuoy className="h-4 w-4 shrink-0 text-error" />
            <span className="label-caps hidden whitespace-nowrap xl:inline">SOS / Insiden ({incidentCount})</span>
          </button>

          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label={`${anomalyCount} Anomali`}
            className={`flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded px-2 transition-colors sm:h-auto sm:min-w-0 sm:p-2 md:px-2.5 ${
              anomalyCount > 0
                ? 'bg-error-container text-on-error-container hover:bg-error-container/80'
                : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
            }`}
          >
            <AlertTriangle className={`h-4 w-4 shrink-0 ${anomalyCount > 0 ? 'animate-pulse' : ''}`} />
            <span className="label-caps hidden whitespace-nowrap xl:inline">
              {anomalyCount} {anomalyCount === 1 ? 'Anomaly' : 'Anomalies'}
            </span>
          </button>

          {/* Avatar & User Dropdown (Desktop only; mobile uses MobileSidebar) */}
          <div ref={dropdownRef} className="relative hidden shrink-0 border-l border-surface-container pl-3 lg:block">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              title={`${user.name} (${user.role.replace('_', ' ')})`}
              aria-label="User Menu"
              className="flex h-9 w-9 items-center justify-center rounded-full p-0.5 transition-colors hover:ring-2 hover:ring-secondary/50 sm:h-auto sm:w-auto"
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
            <div className="absolute right-0 z-50 mt-2 w-56 rounded-lg border border-outline-variant/50 bg-surface-container-lowest py-1.5 shadow-xl">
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
      </div>

      {mobileSearchOpen && (
        <div className="border-t border-surface-container bg-surface/95 px-3 py-2 sm:hidden">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-on-surface-variant" />
            <input
              ref={mobileSearchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari Plat No, Merk, atau Rental ID..."
              className="h-10 w-full rounded bg-surface-container-low pl-9 pr-9 text-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 focus:ring-secondary"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Hapus pencarian"
                className="absolute right-2 flex h-7 w-7 items-center justify-center rounded text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
