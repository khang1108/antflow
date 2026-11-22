import { useEffect, useState } from 'react';
import { AdminPage } from '@/features/admin/AdminPage';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { IncidentCommandPage } from '@/features/incidents/IncidentCommandPage';
import { IncidentsListPage } from '@/features/incidents/IncidentsListPage';
import { RemediationPoliciesPage } from '@/features/policies/RemediationPoliciesPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { VirtualOfficePage } from '@/features/office/VirtualOfficePage';
import { AdvisoryImportPage } from '@/features/watchdog/AdvisoryImportPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { WorkerProfilePage } from '@/features/worker-profile/WorkerProfilePage';
import { WorkforcePage } from '@/features/workforce/WorkforcePage';
import { WindowShortcuts } from '@/features/shortcuts/WindowShortcuts';
import { ShortcutProvider } from '@/shared/shortcuts';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { AppShell } from './AppShell';
import { ROUTE_TITLES } from './navigation';

function checkIsAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname === '/admin' ||
    window.location.pathname.startsWith('/admin/')
  );
}

export function App() {
  const route = useWorkforceStore((s) => s.route);
  const authSession = useWorkforceStore((s) => s.authSession);
  const authInitialized = useWorkforceStore((s) => s.authInitialized);
  const initAuth = useWorkforceStore((s) => s.initAuth);

  const [isAdminRoute, setIsAdminRoute] = useState(checkIsAdminPath);

  useEffect(() => {
    const onPopState = () => setIsAdminRoute(checkIsAdminPath());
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
    document.title = authSession ? `${ROUTE_TITLES[route]} · AntFlow` : 'Sign In · AntFlow';
  }, [authSession, isAdminRoute, route]);

  const exitAdminRoute = () => {
    window.history.pushState(null, '', '/');
    setIsAdminRoute(false);
  };

  if (!authInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a1020] text-xs text-[#8898b3]">
        Loading AntFlow…
      </div>
    );
  }

  return (
    <ShortcutProvider>
      <WindowShortcuts />
      {!authSession ? (
        <LoginPage />
      ) : isAdminRoute ? (
        <AdminPage onExitAdmin={exitAdminRoute} />
      ) : (
        <AppShell>
          {route === 'office' && <VirtualOfficePage />}
          {route === 'overview' && <OverviewPage />}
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
