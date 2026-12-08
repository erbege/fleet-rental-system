import { useState, type FormEvent } from 'react';
import { KeyRound, User as UserIcon } from 'lucide-react';
import { api, type User } from '../lib/api';

interface ProfileViewProps {
  user: User;
  onUserUpdated: (user: User) => void;
}

export function ProfileView({ user, onUserUpdated }: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [profileMsg, setProfileMsg] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwError, setPwError] = useState('');

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg('');
    const res = await api.put('/auth/profile', { name, email });
    onUserUpdated(res.data.user);
    setProfileMsg('Profil berhasil diperbarui.');
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg('');
    setPwError('');
    try {
      await api.put('/auth/password', {
        current_password: currentPassword,
        password,
        password_confirmation: passwordConfirm,
      });
      setCurrentPassword('');
      setPassword('');
      setPasswordConfirm('');
      setPwMsg('Password berhasil diubah.');
    } catch (err: unknown) {
      setPwError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          'Gagal mengubah password.'
      );
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-3 sm:p-5 lg:p-6">
      <div>
        <span className="label-caps text-on-surface-variant">Account Security</span>
        <h1 className="text-2xl font-semibold tracking-tight text-on-surface">
          Profil &amp; Keamanan Akun
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <form
          onSubmit={handleProfileSubmit}
          className="space-y-3 rounded-lg border border-surface-container bg-surface-container-lowest p-5"
        >
          <div className="flex items-center gap-2 border-b border-surface-container pb-2.5">
            <UserIcon className="h-4 w-4 text-secondary" />
            <h2 className="text-sm font-bold text-on-surface">Informasi Profil</h2>
          </div>

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">Nama Lengkap</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">Role Aktif</label>
            <input
              type="text"
              value={user.role.toUpperCase()}
              disabled
              className="h-9 w-full rounded border border-outline-variant/50 bg-surface-container px-3 font-telemetry text-xs text-on-surface-variant"
            />
          </div>

          {profileMsg && (
            <p className="rounded bg-[#ECFDF5] px-2.5 py-1.5 text-xs font-medium text-[#009668]">
              {profileMsg}
            </p>
          )}

          <button
            type="submit"
            className="h-9 rounded bg-primary-slate px-4 text-xs font-semibold text-white hover:bg-primary-container"
          >
            Simpan Profil
          </button>
        </form>

        <form
          onSubmit={handlePasswordSubmit}
          className="space-y-3 rounded-lg border border-surface-container bg-surface-container-lowest p-5"
        >
          <div className="flex items-center gap-2 border-b border-surface-container pb-2.5">
            <KeyRound className="h-4 w-4 text-secondary" />
            <h2 className="text-sm font-bold text-on-surface">Ubah Password</h2>
          </div>

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Password Saat Ini
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Password Baru (min. 8 karakter)
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>

          <div>
            <label className="label-caps mb-1 block text-on-surface-variant">
              Konfirmasi Password Baru
            </label>
            <input
              type="password"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              minLength={8}
              required
              className="h-9 w-full rounded border border-outline-variant bg-surface-container-low px-3 text-xs text-on-surface"
            />
          </div>

          {pwMsg && (
            <p className="rounded bg-[#ECFDF5] px-2.5 py-1.5 text-xs font-medium text-[#009668]">
              {pwMsg}
            </p>
          )}
          {pwError && (
            <p className="rounded bg-error-container px-2.5 py-1.5 text-xs font-medium text-on-error-container">
              {pwError}
            </p>
          )}

          <button
            type="submit"
            className="h-9 rounded bg-secondary px-4 text-xs font-semibold text-white hover:bg-secondary-sky"
          >
            Update Password
          </button>
        </form>
      </div>
    </div>
  );
}
