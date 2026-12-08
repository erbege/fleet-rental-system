import { useEffect } from 'react';
import { Car, LogOut, Settings, Shield, User as UserIcon, Users, X } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { SidebarNav } from './SidebarNav';
import { hasPermission, type User } from '../lib/api';

interface MobileSidebarProps {
  open: boolean;
  onClose: () => void;
  user: User;
  onLogout: () => void;
}

export function MobileSidebar({ open, onClose, user, onLogout }: MobileSidebarProps) {
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const accountItems = [
    { path: '/profile', label: 'Profil & Ubah Password', icon: UserIcon, visible: true },
    {
      path: '/settings',
      label: 'Settings (Perusahaan & Garasi)',
      icon: Settings,
      visible: hasPermission(user, 'settings.manage'),
    },
    {
      path: '/users',
      label: 'Kelola User',
      icon: Users,
      visible: hasPermission(user, 'users.manage'),
    },
    {
      path: '/roles',
      label: 'Kelola Role & Permission',
      icon: Shield,
      visible: hasPermission(user, 'roles.manage'),
    },
  ].filter((item) => item.visible);

  return (
    <div className="fixed inset-0 z-[1200] lg:hidden">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-primary-slate/50 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menu navigasi"
        className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-surface-container-low pt-[env(safe-area-inset-top)] shadow-2xl"
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-surface-container px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-primary-container text-white">
              <Car className="h-4 w-4 text-secondary-container" />
            </div>
            <div className="min-w-0 truncate">
              <p className="truncate text-sm font-bold leading-tight text-on-surface">AutoFleet.IQ</p>
              <p className="label-caps mt-0.5 truncate text-on-surface-variant">Fleet Ops</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup menu navigasi"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-2">
          <SidebarNav user={user} collapsed={false} onNavigate={onClose} />

          <div className="mt-3 border-t border-surface-container px-2.5 pt-3">
            <p className="label-caps px-3 pb-1.5 text-[10px] text-on-surface-variant">
              Akun &amp; Administrasi
            </p>
            <nav className="flex flex-col gap-1">
              {accountItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onClose}
                    className={({ isActive }) =>
                      `flex w-full items-center gap-2.5 rounded px-3 py-2 text-left text-sm transition-colors ${
                        isActive
                          ? 'bg-primary-container font-bold text-on-primary shadow-sm'
                          : 'font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>
        </div>

        <div className="border-t border-surface-container p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-on-surface">{user.name}</p>
            <p className="truncate font-telemetry text-[11px] text-on-surface-variant">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              onLogout();
              onClose();
            }}
            className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded bg-error-container text-xs font-semibold text-on-error-container transition-colors hover:bg-error-container/80"
          >
            <LogOut className="h-3.5 w-3.5" />
            Logout
          </button>
        </div>
      </div>
    </div>
  );
}