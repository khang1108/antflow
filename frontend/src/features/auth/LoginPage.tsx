import { type FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, Lock, LogIn, UserPlus } from 'lucide-react';
import type { OAuthProviderId, OAuthProviderStatus } from '@contracts/index';
import fptLogoUrl from '../../assets/fpt-logo.svg';
import logoUrl from '../../assets/Logo.png';
import { authClient } from '@/shared/auth/authClient';
import { cn } from '@/shared/lib/cn';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { AntMascot3D } from './AntMascot3D';
import { ScrambleText } from './ScrambleText';
import { TechMeshBackground } from './TechMeshBackground';
import { TypingText } from './TypingText';

interface LoginPageProps {
  onBackToHome?: () => void;
}

export function LoginPage({ onBackToHome }: LoginPageProps) {
  const hasAccounts = useWorkforceStore((s) => s.hasAccounts);
  const signIn = useWorkforceStore((s) => s.signIn);
  const signUp = useWorkforceStore((s) => s.signUp);
  const signInWithOAuth = useWorkforceStore((s) => s.signInWithOAuth);

  const [mode, setMode] = useState<'signin' | 'signup'>(hasAccounts ? 'signin' : 'signup');
  const [orgName, setOrgName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [oauthProviders, setOauthProviders] = useState<OAuthProviderStatus[]>([]);

  useEffect(() => {
    let active = true;
    void authClient
      .getProviders()
      .then((res) => {
        if (active) setOauthProviders(res.oauth);
      })
      .catch(() => {
        // Backend may be offline in preview; buttons remain guarded
      });
    return () => {
      active = false;
    };
  }, []);

  const handleOAuthClick = async (providerId: OAuthProviderId, label: string) => {
    setError(null);
    setOauthNotice(null);

    const status = oauthProviders.find((p) => p.id === providerId);
    if (status && !status.configured) {
      setOauthNotice(
        `${label} OAuth is not configured on the backend yet. Add ${label} credentials in backend/.env or sign in with email & password.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      await signInWithOAuth(providerId);
    } catch (err) {
      setOauthNotice(
        err instanceof Error ? err.message : `${label} sign-in failed.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setOauthNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signUp({ orgName, displayName, email, password });
      } else {
        await signIn({ email, password });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-black text-white lg:h-screen lg:overflow-hidden">
      <TechMeshBackground />

      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-[-80px] top-[12%] h-[520px] w-[520px] rounded-full bg-white/[0.06] blur-[150px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-[-100px] bottom-[-100px] h-[460px] w-[460px] rounded-full bg-[#f97316]/[0.12] blur-[150px]"
      />

      {/* Minimal Desktop Header */}
      <header className="relative z-20 flex w-full items-center justify-between px-6 py-4 lg:px-12">
        <div className="flex items-center gap-3">
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Home
            </button>
          )}
          <div className="flex items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-10 w-10 object-contain" />
            <span className="text-xl font-bold tracking-tight text-white">
              <ScrambleText text="AntFlow" />
            </span>
          </div>
        </div>

        <h1
          aria-label="Imagine The Future Workforce"
          className="min-h-[1.5em] text-right text-sm font-bold tracking-tight text-white sm:text-base"
        >
          <TypingText
            segments={[
              { text: 'Imagine The ' },
              { text: 'Future', className: 'text-[#fb923c]' },
              { text: ' Workforce' },
            ]}
          />
        </h1>
      </header>

      {/* Main Split Desktop Login Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center gap-8 px-6 pb-8 pt-2 lg:flex-row lg:justify-between lg:gap-12 lg:px-12">
        {/* Left: Mascot Head */}
        <div className="relative flex flex-1 items-center justify-center">
          <div className="relative -mt-4 flex h-[320px] w-[320px] shrink-0 items-center justify-center sm:h-[380px] sm:w-[380px] lg:h-[440px] lg:w-[440px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.08) 36%, rgba(255,255,255,0.02) 58%, transparent 74%)',
              }}
            />
            <div
              className="relative z-10 h-full w-full"
              style={{
                maskImage:
                  'radial-gradient(circle at 50% 42%, black 44%, rgba(0,0,0,0.85) 56%, rgba(0,0,0,0.22) 68%, transparent 78%)',
                WebkitMaskImage:
                  'radial-gradient(circle at 50% 42%, black 44%, rgba(0,0,0,0.85) 56%, rgba(0,0,0,0.22) 68%, transparent 78%)',
              }}
            >
              <AntMascot3D />
            </div>
          </div>
        </div>

        {/* Right: Embedded Glassmorphism Login Box */}
        <div className="w-full max-w-md shrink-0 rounded-2xl border border-white/15 bg-[#0c0c0f]/90 p-7 shadow-[0_24px_80px_rgba(0,0,0,0.9)] ring-1 ring-inset ring-white/[0.08] backdrop-blur-2xl">
          <div className="mb-5 flex items-center gap-3">
            <img src={logoUrl} alt="AntFlow logo" className="h-9 w-9 object-contain" />
            <div>
              <h2 className="text-base font-semibold tracking-tight text-white">
                {mode === 'signup' ? 'Create AntFlow Workspace' : 'Sign In to AntFlow'}
              </h2>
              <p className="text-xs text-white/50">
                Workspace Authentication
              </p>
            </div>
          </div>

          <div className="relative mb-5 grid grid-cols-2 overflow-hidden rounded-xl border border-[#27272a] bg-[#16161b]">
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-[#f97316] transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transition-none',
                mode === 'signup' ? 'translate-x-full' : 'translate-x-0',
              )}
            />
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setOauthNotice(null);
              }}
              className={cn(
                'relative z-10 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs transition-colors duration-200',
                mode === 'signin'
                  ? 'font-semibold text-[#0a1020]'
                  : 'font-medium text-[#8898b3] hover:text-white',
              )}
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
                setOauthNotice(null);
              }}
              className={cn(
                'relative z-10 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs transition-colors duration-200',
                mode === 'signup'
                  ? 'font-semibold text-[#0a1020]'
                  : 'font-medium text-[#8898b3] hover:text-white',
              )}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Sign Up
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div
              aria-hidden={mode !== 'signup'}
              className={cn(
                'grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[var(--ease-out)] motion-reduce:transition-none',
                mode === 'signup'
                  ? 'grid-rows-[1fr] opacity-100'
                  : 'pointer-events-none grid-rows-[0fr] opacity-0',
              )}
            >
              <div className="space-y-3.5 overflow-hidden">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#8898b3]">
                    Workspace / Organization
                  </span>
                  <input
                    type="text"
                    required={mode === 'signup'}
                    disabled={mode !== 'signup'}
                    tabIndex={mode === 'signup' ? 0 : -1}
                    placeholder="Acme Engineering"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2 text-xs text-white placeholder-[#556781] outline-none transition-colors focus:border-[#f97316]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#8898b3]">
                    Your Name
                  </span>
                  <input
                    type="text"
                    required={mode === 'signup'}
                    disabled={mode !== 'signup'}
                    tabIndex={mode === 'signup' ? 0 : -1}
                    placeholder="Alex Rivera"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2 text-xs text-white placeholder-[#556781] outline-none transition-colors focus:border-[#f97316]"
                  />
                </label>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#8898b3]">
                Email
              </span>
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2 text-xs text-white placeholder-[#556781] outline-none focus:border-[#f97316]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#8898b3]">
                Password
              </span>
              <input
                type="password"
                required
                minLength={mode === 'signup' ? 8 : 1}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2 text-xs text-white placeholder-[#556781] outline-none focus:border-[#f97316]"
              />
            </label>

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-[#f97316] bg-[#f97316] py-2.5 text-xs font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-[#fb923c] active:scale-[0.98] motion-reduce:active:scale-100 disabled:opacity-60"
            >
              <Lock className="h-3.5 w-3.5" />
              {submitting
                ? 'Authenticating…'
                : mode === 'signup'
                  ? 'Create Account & Enter Workspace'
                  : 'Sign In'}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-medium text-white/40">
              or continue with
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => void handleOAuthClick('google', 'Google')}
              className="flex items-center justify-center gap-2 rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2.5 text-xs font-medium text-white/85 transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] hover:border-white/25 hover:bg-white/[0.06] active:scale-[0.97] motion-reduce:active:scale-100"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12Z"
                />
                <path
                  fill="#34A853"
                  d="M3.5 7.4l3.2 2.3C7.6 7.8 9.6 6.4 12 6.4c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4Z"
                />
                <path
                  fill="#FBBC05"
                  d="M12 21.6c2.6 0 4.8-.9 6.4-2.4l-3-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.2 4.9 5.4 8.8 5.4Z"
                />
                <path
                  fill="#4285F4"
                  d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.4-2.1 3.1l3 2.4c1.8-1.6 2.8-4.1 2.8-7.8Z"
                />
              </svg>
              <span>Google</span>
            </button>

            <button
              type="button"
              onClick={() => void handleOAuthClick('fpt_sso', 'FPT SSO')}
              className="flex items-center justify-center gap-2 rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2.5 text-xs font-medium text-white/85 transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] hover:border-white/25 hover:bg-white/[0.06] active:scale-[0.97] motion-reduce:active:scale-100"
            >
              <img
                src={fptLogoUrl}
                alt=""
                aria-hidden="true"
                className="h-4 w-auto shrink-0 object-contain"
              />
              <span>FPT SSO</span>
            </button>

            <button
              type="button"
              onClick={() => void handleOAuthClick('github', 'GitHub')}
              className="flex items-center justify-center gap-2 rounded-lg border border-[#27272a] bg-[#16161b] px-3 py-2.5 text-xs font-medium text-white/85 transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] hover:border-white/25 hover:bg-white/[0.06] active:scale-[0.97] motion-reduce:active:scale-100"
            >
              <svg className="h-4 w-4 shrink-0 fill-white" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-1.95c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.04-.72.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.76 2.69 1.25 3.34.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.75.11 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              <span>GitHub</span>
            </button>
          </div>

          {oauthNotice && (
            <div className="mt-3 rounded-lg border border-[#f97316]/30 bg-[#f97316]/10 px-3 py-2 text-[11px] leading-relaxed text-[#fdba74]">
              <span className="mr-1.5 inline-block rounded bg-[#f97316]/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#fb923c]">
                Not connected
              </span>
              {oauthNotice}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
