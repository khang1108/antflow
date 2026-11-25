import { useEffect, useState } from 'react';
import { AdminPage } from '@/features/admin/AdminPage';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { FleetGraphPage } from '@/features/fleet/FleetGraphPage';
import { IncidentCommandPage } from '@/features/incidents/IncidentCommandPage';
import { IncidentsListPage } from '@/features/incidents/IncidentsListPage';
import { LandingPage } from '@/features/landing/LandingPage';
import { RemediationPoliciesPage } from '@/features/policies/RemediationPoliciesPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { VirtualOfficePage } from '@/features/office/VirtualOfficePage';
import { AdvisoryImportPage } from '@/features/watchdog/AdvisoryImportPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { WorkerProfilePage } from '@/features/worker-profile/WorkerProfilePage';
import { WorkforcePage } from '@/features/workforce/WorkforcePage';
import { ShortcutProvider } from '@/shared/shortcuts';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { AppShell } from './AppShell';
import { ROUTE_TITLES } from './navigation';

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
  const isAdminRoute = isAdminPath(pathname);
  const isLandingRoute = pathname === '/landing';
  const isLoginRoute = pathname === '/login';

  useEffect(() => {
    const onPopState = () => setPathname(getCurrentPathname());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-xs text-zinc-500">
        Loading AntFlow…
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
          <LoginPage onBackToHome={openConsole} />
        ) : (
          <LandingPage onSignIn={openLogin} />
        )
      ) : isAdminRoute ? (
        <AdminPage onExitAdmin={exitAdminRoute} />
      ) : (
        <AppShell>
          {route === 'office' && <VirtualOfficePage />}
          {route === 'overview' && <OverviewPage />}
          {route === 'fleet-graph' && <FleetGraphPage />}
          {route === 'incidents' && <IncidentsListPage />}
          {route === 'watchdog' && <AdvisoryImportPage />}
          {route === 'incident-command' && <IncidentCommandPage />}
          {route === 'response-team' && <WorkforcePage />}
          {route === 'profile' && <WorkerProfilePage />}
          {route === 'approvals' && <ApprovalsPage />}
          {route === 'policies' && <RemediationPoliciesPage />}
          {route === 'settings' && <SettingsPage />}
        </AppShell>
      )}
    </ShortcutProvider>
  );
}
