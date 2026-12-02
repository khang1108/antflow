import { authClient } from '@/shared/auth/authClient';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { IslandCard } from '@/shared/ui/IslandCard';
import { useAppStore } from '@/store/useAppStore';
import type { OAuthProviderId, OAuthProviderStatus } from '@contracts/index';
import { type FormEvent, useEffect, useState } from 'react';
import logoUrl from '../../assets/Logo.png';
import { LoginBackdrop } from "./login/LoginBackdrop";
import { LoginCredentialsForm } from "./login/LoginCredentialsForm";
import { LoginHeader } from "./login/LoginHeader";
import { LoginMascotStage } from "./login/LoginMascotStage";
import { LoginModeSwitcher } from "./login/LoginModeSwitcher";
import { LoginOAuthButtons } from "./login/LoginOAuthButtons";

interface LoginPageProps {
  onBackToHome?: () => void;
  isAdminContext?: boolean;
}

const OAUTH_BUTTON_CLASS =
  'inline-flex h-9.5 items-center justify-center gap-2 rounded-full border border-[#2b2b34] bg-[#18181f] px-3 text-xs font-medium text-zinc-200 transition-[transform,background-color,border-color,color] duration-[140ms] ease-[var(--ease-out)] hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-50 active:not-disabled:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-45';

const GRAIN_BACKGROUND_URL =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

export function LoginPage({ onBackToHome, isAdminContext = false }: LoginPageProps) {
  const hasAccounts = useAppStore((s) => s.hasAccounts);
  const signIn = useAppStore((s) => s.signIn);
  const signUp = useAppStore((s) => s.signUp);
  const signInWithOAuth = useAppStore((s) => s.signInWithOAuth);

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
      ? 'Provisions 4 agent teams across Red, Blue, Arbiter & Intel'
      : 'Authenticate to open your workspace';

  return (
    <div className="af-spatial-canvas relative flex min-h-screen flex-col justify-between overflow-x-hidden text-[#f4f4f5]">
      {/* Spatial Charcoal Vignette + Perspective Grid + Subtle Film Grain */}
      <LoginBackdrop GRAIN_BACKGROUND_URL={GRAIN_BACKGROUND_URL} />

      {/* Floating Pill Header Bar (synced with LandingNav) */}
      <LoginHeader onBackToHome={onBackToHome} isAdminContext={isAdminContext} />

      {/* Main Split Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1080px] flex-1 flex-col items-center justify-center gap-8 px-5 py-8 sm:px-8 lg:flex-row lg:justify-between lg:gap-12 lg:py-6">
        {/* Left Column: 3D Ant Mascot Only */}
        <LoginMascotStage
        />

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
          <LoginModeSwitcher mode={mode} setMode={setMode} setError={setError} setOauthNotice={setOauthNotice} />

          <LoginCredentialsForm
            handleSubmit={handleSubmit}
            mode={mode}
            orgName={orgName}
            setOrgName={setOrgName}
            displayName={displayName}
            setDisplayName={setDisplayName}
            email={email}
            setEmail={setEmail}
            password={password}
            setPassword={setPassword}
            error={error}
            submitting={submitting}
          />

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#27272a]" />
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-400">
              or continue with
            </span>
            <div className="h-px flex-1 bg-[#27272a]" />
          </div>

          <LoginOAuthButtons
            submitting={submitting}
            handleOAuthClick={handleOAuthClick}
            OAUTH_BUTTON_CLASS={OAUTH_BUTTON_CLASS}
          />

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
