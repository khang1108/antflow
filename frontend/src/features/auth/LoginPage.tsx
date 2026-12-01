import { type FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, Lock, LogIn, UserPlus } from 'lucide-react';
import type { OAuthProviderId, OAuthProviderStatus } from '@contracts/index';
import logoUrl from '../../assets/Logo.png';
import { hideBrokenImage } from '@/features/landing/data/hideBrokenImage';
import { MARK_SRC } from '@/features/landing/data/landingContent';
import { authClient } from '@/shared/auth/authClient';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { IslandCard } from '@/shared/ui/IslandCard';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { AntMascot3D } from './AntMascot3D';

interface LoginPageProps {
  onBackToHome?: () => void;
  isAdminContext?: boolean;
}

const OAUTH_BUTTON_CLASS =
  'inline-flex h-9.5 items-center justify-center gap-2 rounded-full border border-[#2b2b34] bg-[#18181f] px-3 text-xs font-medium text-zinc-200 transition-[transform,background-color,border-color,color] duration-[140ms] ease-[var(--ease-out)] hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-50 active:not-disabled:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-45';

const GRAIN_BACKGROUND_URL =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

export function LoginPage({ onBackToHome, isAdminContext = false }: LoginPageProps) {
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

  const cardTitle = isAdminContext
    ? mode === 'signup'
      ? 'Create Admin Workspace'
      : 'Sign in to Admin Portal'
    : mode === 'signup'
      ? 'Create AntFlow Workspace'
      : 'Sign in to AntFlow';

  const cardSubtitle = isAdminContext
    ? 'Organization admin credentials required'
    : mode === 'signup'
      ? 'Auto-provisions 8 core security workers'
      : 'Authenticate to open your workspace';

  return (
    <div className="af-spatial-canvas relative flex min-h-screen flex-col justify-between overflow-x-hidden text-[#f4f4f5]">
      {/* Spatial Charcoal Vignette + Perspective Grid + Subtle Film Grain */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(55% 50% at 30% 50%, rgba(39, 39, 46, 0.55), transparent 72%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{ perspective: '520px' }}
        >
          <div
            className="absolute -left-[60%] -right-[60%] -bottom-[6%] h-[62%]"
            style={{
              transformOrigin: '50% 100%',
              transform: 'rotateX(74deg)',
              backgroundImage:
                'linear-gradient(rgba(161, 161, 170, 0.11) 1px, transparent 1px), linear-gradient(90deg, rgba(161, 161, 170, 0.11) 1px, transparent 1px)',
              backgroundSize: '72px 72px',
              maskImage: 'linear-gradient(0deg, #000 0%, transparent 80%)',
              WebkitMaskImage: 'linear-gradient(0deg, #000 0%, transparent 80%)',
            }}
          />
        </div>
        <div
          className="absolute inset-0 opacity-[0.035]"
          style={{ backgroundImage: GRAIN_BACKGROUND_URL }}
        />
      </div>

      {/* Floating Pill Header Bar (synced with LandingNav) */}
      <header className="relative z-20 px-4 pt-3.5 sm:px-6">
        <div className="mx-auto flex h-[54px] w-full max-w-[1040px] items-center justify-between gap-4 rounded-full border border-zinc-700/60 bg-[var(--bg-sidebar)]/75 px-3 pl-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md">
          <div className="flex items-center gap-3">
            {onBackToHome ? (
              <button
                type="button"
                onClick={onBackToHome}
                className="inline-flex items-center gap-2.5 text-left transition-opacity hover:opacity-90"
              >
                <img
                  src={MARK_SRC}
                  alt=""
                  width={15}
                  height={24}
                  onError={hideBrokenImage}
                  className="h-6 w-auto object-contain"
                />
                <span className="text-[1.05rem] font-bold tracking-[-0.02em] text-zinc-100">
                  AntFlow
                </span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2.5">
                <img
                  src={MARK_SRC}
                  alt=""
                  width={15}
                  height={24}
                  onError={hideBrokenImage}
                  className="h-6 w-auto object-contain"
                />
                <span className="text-[1.05rem] font-bold tracking-[-0.02em] text-zinc-100">
                  AntFlow
                </span>
              </div>
            )}
            <span className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-[#141418] px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-400 sm:inline-flex">
              {isAdminContext ? 'Admin Portal' : 'Security Console'}
            </span>
          </div>

          {onBackToHome && (
            <div className="flex items-center gap-3">
              <Button
                variant="secondary"
                size="xs"
                onClick={onBackToHome}
                className="h-8 px-3.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to home
              </Button>
            </div>
          )}
        </div>
      </header>

      {/* Main Split Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1080px] flex-1 flex-col items-center justify-center gap-8 px-5 py-8 sm:px-8 lg:flex-row lg:justify-between lg:gap-12 lg:py-6">
        {/* Left Column: 3D Ant Mascot Only */}
        <div className="relative flex flex-1 items-center justify-center">
          <div className="relative flex h-[320px] w-[320px] shrink-0 items-center justify-center sm:h-[380px] sm:w-[380px] lg:h-[440px] lg:w-[440px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.07) 36%, rgba(255,255,255,0.015) 58%, transparent 74%)',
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

        {/* Right Column: Floating Capsule Island Auth Card */}
        <IslandCard
          as="section"
          aria-label="Workspace authentication"
          className="mx-auto w-full max-w-[430px] shrink-0 p-6 sm:p-7 lg:mx-0"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#191921] shadow-inner">
              <img src={logoUrl} alt="" className="h-6 w-6 object-contain" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[0.95rem] font-semibold tracking-tight text-zinc-100">
                {cardTitle}
              </h2>
              <p className="truncate text-xs text-zinc-400">
                {cardSubtitle}
              </p>
            </div>
          </div>

          {/* Capsule Mode Switcher */}
          <div className="relative my-5 grid grid-cols-2 rounded-full border border-[#26262e] bg-[#15151a] p-1">
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-zinc-100 shadow-[0_4px_14px_rgba(244,244,245,0.18)] transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transition-none',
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
                'relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs transition-colors duration-150',
                mode === 'signin'
                  ? 'font-semibold text-zinc-950'
                  : 'font-medium text-zinc-400 hover:text-zinc-100',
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
                'relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs transition-colors duration-150',
                mode === 'signup'
                  ? 'font-semibold text-zinc-950'
                  : 'font-medium text-zinc-400 hover:text-zinc-100',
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
              <div className="-mx-0.5 space-y-3.5 overflow-hidden px-0.5">
                <label className="block space-y-1.5">
                  <span className="block text-[0.76rem] font-medium text-zinc-300">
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
                    className="af-capsule-input w-full"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-[0.76rem] font-medium text-zinc-300">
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
                    className="af-capsule-input w-full"
                  />
                </label>
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="block text-[0.76rem] font-medium text-zinc-300">
                Email
              </span>
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="af-capsule-input w-full"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="block text-[0.76rem] font-medium text-zinc-300">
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
                className="af-capsule-input w-full"
              />
            </label>

            {error && (
              <InlineAlert tone="danger">
                {error}
              </InlineAlert>
            )}

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={submitting}
              className="mt-2 h-10 w-full text-[0.8125rem]"
            >
              <Lock className="h-3.5 w-3.5" />
              {submitting
                ? 'Authenticating…'
                : mode === 'signup'
                  ? 'Create Account & Enter Workspace'
                  : 'Sign In'}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#27272a]" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-400">
              or continue with
            </span>
            <div className="h-px flex-1 bg-[#27272a]" />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleOAuthClick('google', 'Google')}
              className={OAUTH_BUTTON_CLASS}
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
              disabled={submitting}
              onClick={() => void handleOAuthClick('github', 'GitHub')}
              className={OAUTH_BUTTON_CLASS}
            >
              <svg className="h-4 w-4 shrink-0 fill-zinc-100" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-1.95c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.04-.72.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.76 2.69 1.25 3.34.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.75.11 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              <span>GitHub</span>
            </button>
          </div>

          {oauthNotice && (
            <InlineAlert tone="warning" title="Not connected" className="mt-3.5">
              {oauthNotice}
            </InlineAlert>
          )}
        </IslandCard>
      </main>

      {/* Bottom Operational Footer Strip */}
      <footer className="relative z-10 border-t border-zinc-800/60 bg-[var(--bg-canvas)]/70 px-5 py-3 backdrop-blur-sm sm:px-8">
        <div className="mx-auto flex w-full max-w-[1080px] flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
          <span>Secret-blind session · Action-bound human approval</span>
          <span>AntFlow Security Workforce · HCMC</span>
        </div>
      </footer>
    </div>
  );
}
