import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Archive, Edit3, Loader2, Plus, Users, X } from 'lucide-react';
import { api, type AdminRole, type AdminUser } from '../lib/api';
import { StatusChip } from '../components/StatusChip';
import { ArchivedRestoreModal, useArchivedRestore } from '../components/ArchivedRestoreModal';
import { PaginationBar, useClientPagination } from '../components/PaginationBar';
import { TableSearchInput, matchesSearchQuery } from '../components/TableSearchInput';

interface UsersViewProps {
  searchQuery?: string;
}

export function UsersView({ searchQuery = '' }: UsersViewProps) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('garage_staff');
  const [error, setError] = useState('');

  // Edit / Archive user modal state
  const [editUserTarget, setEditUserTarget] = useState<AdminUser | null>(null);
  const [edName, setEdName] = useState('');
  const [edEmail, setEdEmail] = useState('');
  const [edPassword, setEdPassword] = useState('');
  const [edRole, setEdRole] = useState('garage_staff');
  const [edActive, setEdActive] = useState(true);
  const [edError, setEdError] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  const [archiveUserTarget, setArchiveUserTarget] = useState<AdminUser | null>(null);
  const [archiveUserError, setArchiveUserError] = useState('');
  const [archivingUser, setArchivingUser] = useState(false);

  const [localSearch, setLocalSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (activeFilter === 'active' && u.is_active === false) return false;
    if (activeFilter === 'inactive' && u.is_active !== false) return false;
    return (
      matchesSearchQuery(searchQuery, u.name, u.email, u.role) &&
      matchesSearchQuery(localSearch, u.name, u.email, u.role)
    );
  });
  const userPager = useClientPagination(filteredUsers, 10);

  const loadData = useCallback(async () => {
    try {
      const [uRes, rRes] = await Promise.all([api.get('/admin/users'), api.get('/admin/roles')]);
      setUsers(uRes.data.data ?? []);
      setRoles(rRes.data.roles ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const archivedUsers = useArchivedRestore<AdminUser>(
    '/admin/users/archived',
    (id) => `/admin/users/${id}/restore`,
    (u) => ({
      id: u.id,
      title: u.name,
      subtitle: u.email,
      badge: u.role.toUpperCase(),
      deleted_at: u.deleted_at,
    }),
    loadData
  );

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/admin/users', { name, email, password, role });
      setName('');
      setEmail('');
      setPassword('');
      setShowForm(false);
      loadData();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal menambah user.'
      );
    }
  };

  const handleRoleChange = async (userId: number, newRole: string) => {
    await api.patch(`/admin/users/${userId}/role`, { role: newRole });
    loadData();
  };

  const openEditUserModal = (u: AdminUser) => {
    setEditUserTarget(u);
    setEdName(u.name);
    setEdEmail(u.email);
    setEdPassword('');
    setEdRole(u.role);
    setEdActive(u.is_active ?? true);
    setEdError('');
  };

  const handleSaveEditUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editUserTarget || savingUser) return;
    setEdError('');
    setSavingUser(true);
    try {
      const payload: Record<string, unknown> = {
        name: edName,
        email: edEmail,
        role: edRole,
        is_active: edActive,
      };
      if (edPassword.trim()) payload.password = edPassword.trim();
      await api.patch(`/admin/users/${editUserTarget.id}`, payload);
      setEditUserTarget(null);
      loadData();
    } catch (err: unknown) {
      setEdError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal memperbarui user.'
      );
    } finally {
      setSavingUser(false);
    }
  };

  const handleArchiveUser = async () => {
    if (!archiveUserTarget || archivingUser) return;
    setArchiveUserError('');
    setArchivingUser(true);
    try {
      await api.delete(`/admin/users/${archiveUserTarget.id}`);
      setArchiveUserTarget(null);
      loadData();
    } catch (err: unknown) {
      setArchiveUserError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mengarsipkan user.'
      );
    } finally {
      setArchivingUser(false);
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 lg:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <Users className="h-6 w-6 text-secondary" />
          <div>
            <span className="label-caps text-on-surface-variant">RBAC User Administration</span>
            <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
              Kelola User &amp; Penugasan Role
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => archivedUsers.openModal()}
            className="flex items-center gap-1.5 rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs font-semibold text-on-surface hover:border-primary-slate hover:bg-surface-container-low"
          >
            <Archive className="h-4 w-4 text-on-surface-variant" /> Lihat Arsip
          </button>
          <button
            type="button"
            onClick={() => setShowForm((s) => !s)}
            className="flex items-center gap-1.5 rounded bg-primary-slate px-3.5 py-2 text-xs font-semibold text-white hover:bg-primary-container"
          >
            <Plus className="h-4 w-4" /> Tambah User
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 gap-3 rounded-lg border border-surface-container bg-surface-container-lowest p-4 md:grid-cols-5"
        >
          <input
            type="text"
            placeholder="Nama Lengkap"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
          />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
          />
          <input
            type="password"
            placeholder="Password (min 8)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="h-9 rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
          >
            {roles.map((r) => (
              <option key={r.id} value={r.name}>
                {r.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button
              type="submit"
              className="h-9 flex-1 rounded bg-secondary px-3 text-xs font-semibold text-white"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="h-9 rounded border border-outline-variant px-3 text-xs font-semibold text-on-surface"
            >
              Batal
            </button>
          </div>
          {error && <p className="col-span-full text-xs text-error">{error}</p>}
        </form>
      )}

      <div className="overflow-hidden rounded-lg border border-surface-container bg-surface-container-lowest">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-surface-container bg-surface-container-low/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                userPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
            >
              <option value="all">Semua Role</option>
              {roles.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
            <select
              value={activeFilter}
              onChange={(e) => {
                setActiveFilter(e.target.value as typeof activeFilter);
                userPager.setPage(1);
              }}
              className="h-8 rounded border border-outline-variant bg-surface-container-lowest px-2.5 text-xs text-on-surface"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
            {(roleFilter !== 'all' || activeFilter !== 'all' || localSearch !== '') && (
              <button
                type="button"
                onClick={() => {
                  setRoleFilter('all');
                  setActiveFilter('all');
                  setLocalSearch('');
                  userPager.setPage(1);
                }}
                className="text-xs font-semibold text-secondary hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>
          <TableSearchInput
            value={localSearch}
            onChange={(val) => {
              setLocalSearch(val);
              userPager.setPage(1);
            }}
            placeholder="Cari nama atau email user..."
            className="w-full sm:w-64"
          />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full card-table text-left text-sm">
          <thead className="border-b border-surface-container bg-surface-container-low">
            <tr>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Nama</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Email</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Role Saat Ini</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-on-surface-variant">Status</th>
              <th className="label-caps whitespace-nowrap px-3 py-2.5 text-right text-on-surface-variant">
                Ubah Role &amp; Aksi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-container">
            {loading && users.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-secondary" />
                    Memuat daftar user...
                  </span>
                </td>
              </tr>
            ) : userPager.paginatedItems.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-on-surface-variant">
                  Tidak ada user yang sesuai filter atau pencarian.
                </td>
              </tr>
            ) : (
              userPager.paginatedItems.map((u) => (
              <tr key={u.id} className="align-middle hover:bg-surface-bright">
                <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-on-surface">{u.name}</td>
                <td className="whitespace-nowrap px-3 py-2.5 font-telemetry text-xs text-on-surface-variant">
                  {u.email}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <StatusChip
                    variant={u.role === 'owner' ? 'encrypted' : 'idle'}
                    label={u.role.toUpperCase()}
                  />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <StatusChip
                    variant={u.is_active === false ? 'alert' : 'active'}
                    label={u.is_active === false ? 'NONAKTIF' : 'AKTIF'}
                  />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <div className="inline-flex items-center justify-end gap-1.5">
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      className="h-8 rounded border border-outline-variant bg-surface-container-low px-2 font-telemetry text-xs text-on-surface"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.name}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => openEditUserModal(u)}
                      title="Edit User / Reset Password / Nonaktifkan"
                      className="inline-flex h-8 items-center gap-1 rounded border border-outline-variant px-2 text-xs font-medium text-on-surface hover:border-secondary hover:bg-secondary-fixed/30"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-secondary" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setArchiveUserTarget(u);
                        setArchiveUserError('');
                      }}
                      title="Arsipkan User"
                      className="inline-flex h-8 items-center gap-1 rounded border border-outline-variant px-2 text-xs font-medium text-error hover:bg-error-container/40"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            )))}
          </tbody>
        </table>
        </div>
        <PaginationBar
          page={userPager.page}
          lastPage={userPager.lastPage}
          perPage={userPager.perPage}
          total={userPager.total}
          from={userPager.from}
          to={userPager.to}
          onPageChange={userPager.setPage}
          onPerPageChange={userPager.setPerPage}
          unitLabel="user"
        />
      </div>

      {/* Edit User Modal */}
      {editUserTarget && (
        <div
          onClick={() => setEditUserTarget(null)}
          className="fixed inset-0 z-[1050] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditUser}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-on-surface-variant">Edit Akun User</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {editUserTarget.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditUserTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Nama Lengkap</label>
              <input
                type="text"
                value={edName}
                onChange={(e) => setEdName(e.target.value)}
                required
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">Email</label>
              <input
                type="email"
                value={edEmail}
                onChange={(e) => setEdEmail(e.target.value)}
                required
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Role</label>
                <select
                  value={edRole}
                  onChange={(e) => setEdRole(e.target.value)}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-caps mb-1 block text-on-surface-variant">Status Akun</label>
                <select
                  value={edActive ? '1' : '0'}
                  onChange={(e) => setEdActive(e.target.value === '1')}
                  className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2 text-xs text-on-surface"
                >
                  <option value="1">Aktif</option>
                  <option value="0">Nonaktif (Cabut Akses)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="label-caps mb-1 block text-on-surface-variant">
                Reset Password Baru (Opsional, min 8 karakter)
              </label>
              <input
                type="password"
                value={edPassword}
                onChange={(e) => setEdPassword(e.target.value)}
                minLength={8}
                placeholder="Kosongkan jika tidak mereset password"
                className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface"
              />
            </div>

            {edError && <p className="text-xs font-medium text-error">{edError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditUserTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="rounded bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {savingUser ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive User Confirmation Modal */}
      {archiveUserTarget && (
        <div
          onClick={() => setArchiveUserTarget(null)}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-primary-slate/50 p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-xl border border-outline-variant/40 bg-surface-container-lowest p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-surface-container pb-2.5">
              <div>
                <p className="label-caps text-error">Nonaktifkan &amp; Arsipkan User</p>
                <h3 className="font-telemetry text-base font-bold text-on-surface">
                  {archiveUserTarget.name} ({archiveUserTarget.email})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setArchiveUserTarget(null)}
                className="rounded p-1 text-on-surface-variant hover:bg-surface-container"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-on-surface-variant">
              Seluruh sesi/token login user ini akan langsung dicabut, sementara log aktivitas audit
              historis tetap tersimpan.
            </p>

            {archiveUserError && (
              <p className="text-xs font-medium text-error">{archiveUserError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArchiveUserTarget(null)}
                className="rounded border border-outline-variant px-3 py-1.5 text-xs font-semibold text-on-surface"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={archivingUser}
                onClick={handleArchiveUser}
                className="rounded bg-error px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {archivingUser ? 'Memproses...' : 'Arsipkan User'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ArchivedRestoreModal
        open={archivedUsers.open}
        title="Akun User Terarsip"
        emptyText="Belum ada user yang diarsipkan."
        items={archivedUsers.items}
        loading={archivedUsers.loading}
        restoringId={archivedUsers.restoringId}
        error={archivedUsers.error}
        onClose={archivedUsers.closeModal}
        onRestore={archivedUsers.handleRestore}
      />
    </div>
  );
}
