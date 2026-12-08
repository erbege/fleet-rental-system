import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2, Plus, Shield, Trash2 } from 'lucide-react';
import { api, type AdminRole } from '../lib/api';

const CORE_ROLES = [
  'owner',
  'fleet_manager',
  'finance',
  'garage_staff',
  'field_officer',
  'front_office',
];

export function RolesView() {
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [newRoleName, setNewRoleName] = useState('');
  const [roleError, setRoleError] = useState('');

  const loadRoles = useCallback(async () => {
    try {
      const res = await api.get('/admin/roles');
      setRoles(res.data.roles ?? []);
      setPermissions(res.data.permissions ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRoles();
  }, [loadRoles]);

  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    await api.post('/admin/roles', { name: newRoleName.trim().toLowerCase() });
    setNewRoleName('');
    loadRoles();
  };

  const togglePermission = async (role: AdminRole, perm: string) => {
    const has = role.permissions.includes(perm);
    const next = has
      ? role.permissions.filter((p) => p !== perm)
      : [...role.permissions, perm];
    await api.patch(`/admin/roles/${role.id}/permissions`, { permissions: next });
    loadRoles();
  };

  const handleDeleteRole = async (role: AdminRole) => {
    setRoleError('');
    try {
      await api.delete(`/admin/roles/${role.id}`);
      loadRoles();
    } catch (err: unknown) {
      setRoleError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menghapus role.'
      );
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <Shield className="h-6 w-6 text-secondary" />
          <div>
            <span className="label-caps text-on-surface-variant">
              Spatie Laravel Permission Matrix
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              Kelola Role &amp; Permission
            </h1>
          </div>
        </div>

        <form onSubmit={handleCreateRole} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
            placeholder="Nama role baru (mis: front_office)"
            required
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-3 font-telemetry text-xs text-on-surface"
          />
          <button
            type="submit"
            className="inline-flex h-9 items-center gap-1 rounded bg-primary-slate px-3.5 text-xs font-semibold text-white hover:bg-primary-container"
          >
            <Plus className="h-4 w-4" /> Tambah Role
          </button>
        </form>
      </div>

      {roleError && (
        <div className="rounded border border-error/40 bg-error-container px-4 py-2 text-xs font-medium text-on-error-container">
          {roleError}
        </div>
      )}

      {loading && roles.length === 0 ? (
        <div className="flex items-center justify-center rounded-lg border border-surface-container bg-surface-container-lowest p-8 text-xs text-on-surface-variant">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-secondary" />
          Memuat role &amp; permission...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((role) => {
          const isLockedOwner = role.name === 'owner';
          return (
          <div
            key={role.id}
            className="rounded-lg border border-surface-container bg-surface-container-lowest p-4"
          >
            <div className="mb-3 flex items-center justify-between border-b border-surface-container pb-2">
              <div className="flex items-center gap-2">
                <span className="font-telemetry text-sm font-bold uppercase text-on-surface">
                  {role.name}
                </span>
                {isLockedOwner && (
                  <span className="rounded bg-secondary/15 px-2 py-0.5 font-telemetry text-[10px] font-bold text-secondary">
                    SUPER ADMIN • AKSES PENUH
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-telemetry text-xs text-on-surface-variant">
                  {isLockedOwner ? permissions.length : role.permissions.length} permissions
                </span>
                {!CORE_ROLES.includes(role.name) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteRole(role)}
                    title={`Hapus custom role ${role.name}`}
                    className="inline-flex items-center gap-1 rounded border border-outline-variant px-2 py-0.5 text-[11px] text-error hover:bg-error-container/40"
                  >
                    <Trash2 className="h-3 w-3" /> Hapus
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {permissions.map((perm) => {
                const checked = isLockedOwner || role.permissions.includes(perm);
                return (
                  <label
                    key={perm}
                    className={`flex items-center gap-2 rounded px-1.5 py-1 text-xs text-on-surface ${
                      isLockedOwner
                        ? 'cursor-not-allowed opacity-80'
                        : 'cursor-pointer hover:bg-surface-container-low'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isLockedOwner}
                      onChange={() => {
                        if (!isLockedOwner) togglePermission(role, perm);
                      }}
                    />
                    <span className="truncate font-telemetry text-[11px]">{perm}</span>
                  </label>
                );
              })}
            </div>
          </div>
          );
        })}
        </div>
      )}
    </div>
  );
}
