import { useEffect, useState } from 'react';
import { AdminPage } from '@/features/admin/AdminPage';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { CampaignsPage } from '@/features/campaigns/CampaignsPage';
import { PlaybooksPage } from '@/features/campaigns/PlaybooksPage';
import { FleetGraphPage } from '@/features/fleet/FleetGraphPage';
import { IncidentCommandPage } from '@/features/incidents/IncidentCommandPage';
import { IncidentsListPage } from '@/features/incidents/IncidentsListPage';
import { LandingPage } from '@/features/landing/LandingPage';
import { RemediationPoliciesPage } from '@/features/policies/RemediationPoliciesPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { VirtualOfficePage } from '@/features/office/VirtualOfficePage';
import { OnboardRepositoryModal } from '@/features/repositories/OnboardRepositoryModal';
import { RepositoriesPage } from '@/features/repositories/RepositoriesPage';
import {
  OPEN_REPO_ONBOARDING_EVENT,
  type OpenRepoModalDetail,
} from '@/features/repositories/repositories.utils';
import { AdvisoryImportPage } from '@/features/watchdog/AdvisoryImportPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { WorkerProfilePage } from '@/features/worker-profile/WorkerProfilePage';
import { WorkforcePage } from '@/features/workforce/WorkforcePage';
import { ShortcutProvider } from '@/shared/shortcuts';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { AppShell } from './AppShell';
import { ROUTE_TITLES } from './navigation';
import { ReviewWorkspaceProvider } from '@/features/security-review/components/ReviewWorkspaceProvider';
import { ReviewWorkspaceBar } from '@/features/security-review/components/ReviewWorkspaceBar';
import { RepositoryDetailPage } from '@/features/security-review/components/RepositoryDetailPage';
import { IncidentFeedbackPreviewPage } from '@/features/security-review/components/FindingFeedbackPanel';

function getCurrentPathname(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname || '/';
}

function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

export function App() {
  const route = useWorkforceStore((s) => s.route);
  const authSession = useWorkforceStore((s) => s.authSession);
  const authInitialized = useWorkforceStore((s) => s.authInitialized);
  const initAuth = useWorkforceStore((s) => s.initAuth);

  const [pathname, setPathname] = useState(getCurrentPathname);
  const [repoOnboardingOpen, setRepoOnboardingOpen] = useState(false);
  const [editRepoTargetId, setEditRepoTargetId] = useState<string | null>(null);
  const isAdminRoute = isAdminPath(pathname);
  const isLandingRoute = pathname === '/landing';
  const isLoginRoute = pathname === '/login';

  useEffect(() => {
    const onPopState = () => setPathname(getCurrentPathname());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!authSession || isAdminRoute || isLandingRoute) return;
    const onOpenRepoOnboarding = (event: Event) => {
      const detail = (event as CustomEvent<OpenRepoModalDetail>).detail;
      setEditRepoTargetId(detail?.editTargetId ?? null);
      setRepoOnboardingOpen(true);
    };
    window.addEventListener(OPEN_REPO_ONBOARDING_EVENT, onOpenRepoOnboarding);
    return () => {
      window.removeEventListener(OPEN_REPO_ONBOARDING_EVENT, onOpenRepoOnboarding);
    };
  }, [authSession, isAdminRoute, isLandingRoute]);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (isAdminRoute) {
      document.title = authSession ? 'Admin Portal · AntFlow' : 'Admin Sign In · AntFlow';
      return;
    }
    if (isLandingRoute || (!authSession && !isLoginRoute)) {
      document.title = 'AntFlow — Autonomous Product Security Workforce';
      return;
    }
    document.title = authSession ? `${ROUTE_TITLES[route]} · AntFlow` : 'Sign In · AntFlow';
  }, [authSession, isAdminRoute, isLandingRoute, isLoginRoute, route]);

  const navigateTo = (nextPath: string) => {
    window.history.pushState(null, '', nextPath);
    setPathname(nextPath);
  };

  const exitAdminRoute = () => navigateTo('/');
  const openLogin = () => navigateTo('/login');
  const openConsole = () => navigateTo('/');

  if (!authInitialized) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-200" aria-hidden="true" />
        <span>Loading AntFlow…</span>
      </div>
    );
  }

  return (
    <ShortcutProvider>
      {isLandingRoute ? (
        <LandingPage
          onSignIn={openLogin}
          isAuthenticated={Boolean(authSession)}
          onLaunchConsole={openConsole}
        />
      ) : !authSession ? (
        isLoginRoute || isAdminRoute ? (
          <LoginPage onBackToHome={openConsole} isAdminContext={isAdminRoute} />
        ) : (
          <LandingPage onSignIn={openLogin} />
        )
      ) : isAdminRoute ? (
        <AdminPage onExitAdmin={exitAdminRoute} />
      ) : (
        <ReviewWorkspaceProvider
          key={`${authSession.organization.id}:${authSession.principal.id}:${authSession.sessionId}`}
          actorId={authSession.principal.id}
          canWrite={authSession.principal.roles.includes('org_admin')}
        >
          <AppShell>
            {route !== 'office' && <ReviewWorkspaceBar />}
            {route === 'office' && <VirtualOfficePage />}
            {route === 'overview' && <OverviewPage />}
            {route === 'fleet-graph' && <FleetGraphPage />}
            {route === 'repositories' && <RepositoriesPage />}
            {route === 'repository-detail' && <RepositoryDetailPage />}
            {route === 'incident-preview' && <IncidentFeedbackPreviewPage />}
            {route === 'campaigns' && <CampaignsPage />}
            {route === 'incidents' && <IncidentsListPage />}
            {route === 'watchdog' && <AdvisoryImportPage />}
            {route === 'incident-command' && <IncidentCommandPage />}
            {route === 'campaigns' && <CampaignsPage />}
            {route === 'playbooks' && <PlaybooksPage />}
            {route === 'response-team' && <WorkforcePage />}
            {route === 'profile' && <WorkerProfilePage />}
            {route === 'approvals' && <ApprovalsPage />}
            {route === 'policies' && <RemediationPoliciesPage />}
            {route === 'settings' && <SettingsPage />}
          </AppShell>
          <OnboardRepositoryModal
            open={repoOnboardingOpen}
            editTargetId={editRepoTargetId}
            onClose={() => {
              setRepoOnboardingOpen(false);
              setEditRepoTargetId(null);
            }}
          />
        </ReviewWorkspaceProvider>
      )}
    </ShortcutProvider>
  );
}
