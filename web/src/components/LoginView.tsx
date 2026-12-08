import type { FormEvent } from 'react';
import {
  AlertCircle,
  Car,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Moon,
  Sun,
} from 'lucide-react';

interface LoginViewProps {
  email: string;
  password: string;
  showPassword: boolean;
  loggingIn: boolean;
  error: string;
  theme: 'light' | 'dark';
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onToggleShowPassword: () => void;
  onToggleTheme: () => void;
  onSubmit: (e: FormEvent) => void;
}

function FleetCarIllustration() {
  return (
    <svg
      viewBox="0 0 360 180"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="h-auto w-full max-w-[300px] select-none"
    >
      {/* Subtle telemetry route arc */}
      <path
        d="M24 134C68 134 86 58 142 58C188 58 202 82 246 82C282 82 308 46 338 42"
        stroke="currentColor"
        strokeOpacity="0.16"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
      {/* Origin & destination GPS pins */}
      <circle cx="24" cy="134" r="3.5" className="fill-secondary/60" />
      <circle cx="338" cy="42" r="4" className="fill-tertiary-emerald" />
      <circle cx="338" cy="42" r="9" className="stroke-tertiary-emerald/35" strokeWidth="1.5" />

      {/* Ground shadow */}
      <ellipse cx="180" cy="144" rx="116" ry="7" fill="currentColor" fillOpacity="0.08" />

      {/* Minimalist modern MPV / SUV silhouette */}
      <path
        d="M66 124H56C51.6 124 48 120.4 48 116V106C48 100.5 51.4 95.6 56.6 93.8L86 84L118 59C123.5 54.8 130.2 52.5 137.1 52.5H216C225.4 52.5 234.4 56.3 240.9 63.1L266 89L297 95.5C304.5 97.1 310 103.7 310 111.4V116C310 120.4 306.4 124 302 124H292"
        className="fill-surface-container-low stroke-on-surface"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Chassis lower line between wheels */}
      <path
        d="M124 124H234"
        className="stroke-on-surface"
        strokeWidth="2.25"
        strokeLinecap="round"
      />

      {/* Cabin windows */}
      <path
        d="M102 86L124.5 67.5C128.1 64.5 132.6 62.9 137.2 62.9H171V86H102Z"
        className="fill-secondary/12 stroke-on-surface/70"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M180 62.9H213.5C219.2 62.9 224.6 65.2 228.5 69.3L244.5 86H180V62.9Z"
        className="fill-secondary/12 stroke-on-surface/70"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />

      {/* Door handle & body crease */}
      <path
        d="M102 99H248"
        className="stroke-on-surface/20"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <line
        x1="158"
        y1="94"
        x2="170"
        y2="94"
        className="stroke-on-surface/55"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="192"
        y1="94"
        x2="204"
        y2="94"
        className="stroke-on-surface/55"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* Headlight & taillight accents */}
      <path
        d="M294 100.5L307.5 103.5"
        className="stroke-secondary"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M50.5 102L58 100"
        className="stroke-error"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Front & rear wheels */}
      <circle
        cx="101"
        cy="124"
        r="19"
        className="fill-surface-container-lowest stroke-on-surface"
        strokeWidth="2.5"
      />
      <circle cx="101" cy="124" r="9" className="fill-surface-container stroke-secondary" strokeWidth="1.75" />
      <circle cx="101" cy="124" r="2.5" className="fill-on-surface" />

      <circle
        cx="260"
        cy="124"
        r="19"
        className="fill-surface-container-lowest stroke-on-surface"
        strokeWidth="2.5"
      />
      <circle cx="260" cy="124" r="9" className="fill-surface-container stroke-secondary" strokeWidth="1.75" />
      <circle cx="260" cy="124" r="2.5" className="fill-on-surface" />

      {/* Live GPS beacon above roof */}
      <circle cx="176" cy="36" r="4" className="fill-secondary" />
      <path
        d="M167 30C172 25.5 180 25.5 185 30"
        className="stroke-secondary/65"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M161.5 24.5C169.5 17.5 182.5 17.5 190.5 24.5"
        className="stroke-secondary/35"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LoginView({
  email,
  password,
  showPassword,
  loggingIn,
  error,
  theme,
  onEmailChange,
  onPasswordChange,
  onToggleShowPassword,
  onToggleTheme,
  onSubmit,
}: LoginViewProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface px-4 py-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="grid w-full max-w-[820px] grid-cols-1 overflow-hidden rounded-2xl border border-surface-container bg-surface-container-lowest shadow-sm md:grid-cols-12">
        {/* Minimalist Visual & Vehicle Illustration Panel */}
        <div className="relative flex flex-col justify-between border-b border-surface-container bg-surface-container-low/65 p-5 sm:p-6 md:col-span-5 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-container text-white">
                <Car className="h-4 w-4 text-secondary-container" />
              </div>
              <div>
                <p className="text-sm font-bold leading-tight tracking-tight text-on-surface">
                  AutoFleet.IQ
                </p>
                <p className="label-caps text-[10px] text-on-surface-variant">
                  Fleet &amp; Telemetry Ops
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-outline-variant/60 bg-surface-container-lowest text-on-surface transition-colors hover:bg-surface-container md:hidden"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>

          <div className="my-4 flex items-center justify-center md:my-6">
            <FleetCarIllustration />
          </div>

          <div className="hidden space-y-2 md:block">
            <p className="text-xs font-medium leading-relaxed text-on-surface-variant">
              Konsol operasional terpadu untuk pemantauan GPS armada, front office POS, dan kontrol
              finansial sewa.
            </p>
            <div className="flex flex-wrap gap-1.5 font-telemetry text-[10px] text-on-surface-variant">
              <span className="rounded border border-outline-variant/50 bg-surface-container-lowest px-2 py-0.5">
                Live GPS 15s
              </span>
              <span className="rounded border border-outline-variant/50 bg-surface-container-lowest px-2 py-0.5">
                AES-256 PII
              </span>
              <span className="rounded border border-outline-variant/50 bg-surface-container-lowest px-2 py-0.5">
                RBAC Audit
              </span>
            </div>
          </div>
        </div>

        {/* Minimalist Login Form Panel */}
        <form
          onSubmit={onSubmit}
          className="flex flex-col justify-center p-5 sm:p-8 md:col-span-7"
        >
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <span className="label-caps text-[10px] text-secondary">Operator Sign-In</span>
              <h1 className="mt-0.5 text-xl font-bold tracking-tight text-on-surface">
                Masuk ke Ops Console
              </h1>
              <p className="mt-1 text-xs text-on-surface-variant">
                Gunakan akun operator terdaftar untuk mengakses dashboard.
              </p>
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-outline-variant/60 bg-surface-container-low text-on-surface transition-colors hover:bg-surface-container md:flex"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-error/25 bg-error-container px-3 py-2.5 text-xs font-medium text-on-error-container"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3.5">
            <div>
              <label
                htmlFor="login-email"
                className="label-caps mb-1.5 block text-on-surface-variant"
              >
                Email Operator
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="operator@fleet.local"
                  value={email}
                  onChange={(e) => onEmailChange(e.target.value)}
                  disabled={loggingIn}
                  className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-low pl-9 pr-3 text-sm text-on-surface placeholder:text-outline focus:border-secondary focus:bg-surface-container-lowest focus:outline-none disabled:opacity-60"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="label-caps mb-1.5 block text-on-surface-variant"
              >
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => onPasswordChange(e.target.value)}
                  disabled={loggingIn}
                  className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-low pl-9 pr-11 text-sm text-on-surface placeholder:text-outline focus:border-secondary focus:bg-surface-container-lowest focus:outline-none disabled:opacity-60"
                  required
                />
                <button
                  type="button"
                  onClick={onToggleShowPassword}
                  disabled={loggingIn}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:pointer-events-none disabled:opacity-50"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={loggingIn}
            aria-busy={loggingIn}
            className="mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary-slate text-xs font-semibold text-white transition-colors hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-75"
          >
            {loggingIn ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-tertiary-emerald" />
                Memproses Login...
              </>
            ) : (
              <>
                <Lock className="h-4 w-4 text-tertiary-emerald" />
                Masuk Ops Console
              </>
            )}
          </button>

          <p className="mt-4 text-center font-telemetry text-[11px] text-on-surface-variant">
            Protected RBAC Session • AutoFleet.IQ
          </p>
        </form>
      </div>
    </div>
  );
}
