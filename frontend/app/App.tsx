import { useEffect, useState } from 'react';
import { AdminPage } from '@/features/admin/AdminPage';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { AssignmentsPage } from '@/features/assignments/AssignmentsPage';
import { CreateAssignmentModal } from '@/features/assignments/CreateAssignmentModal';
import { LoginPage } from '@/features/auth/LoginPage';
import { WorkforceCanvasPage } from '@/features/canvas/WorkforceCanvasPage';
import { DeliverablesPage } from '@/features/deliverables/DeliverablesPage';
import { IncidentCommandPage } from '@/features/incidents/IncidentCommandPage';
import { IncidentsListPage } from '@/features/incidents/IncidentsListPage';
import { RemediationPoliciesPage } from '@/features/policies/RemediationPoliciesPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { AdvisoryImportPage } from '@/features/watchdog/AdvisoryImportPage';
import { CreateSessionModal } from '@/features/sessions/CreateSessionModal';
import { SessionsPage } from '@/features/sessions/SessionsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { WorkerProfilePage } from '@/features/worker-profile/WorkerProfilePage';
import { CreateTeamModal } from '@/features/workforce/CreateTeamModal';
import { CreateWorkerModal } from '@/features/workforce/CreateWorkerModal';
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
  const [newWorkerOpen, setNewWorkerOpen] = useState(false);
  const [newTeamOpen, setNewTeamOpen] = useState(false);
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [newAssignmentOpen, setNewAssignmentOpen] = useState(false);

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
        <AppShell onOpenNewTeam={() => setNewTeamOpen(true)}>
          {route === 'canvas' && <WorkforceCanvasPage />}
          {route === 'overview' && (
            <OverviewPage onOpenNewWorker={() => setNewWorkerOpen(true)} />
          )}
          {route === 'incidents' && <IncidentsListPage />}
          {route === 'watchdog' && <AdvisoryImportPage />}
          {route === 'incident-command' && <IncidentCommandPage />}
          {route === 'workforce' && (
            <WorkforcePage onOpenNewWorker={() => setNewWorkerOpen(true)} />
          )}
          {route === 'profile' && <WorkerProfilePage />}
          {route === 'sessions' && (
            <SessionsPage onOpenNewSession={() => setNewSessionOpen(true)} />
          )}
          {route === 'assignments' && (
            <AssignmentsPage onOpenNewAssignment={() => setNewAssignmentOpen(true)} />
          )}
          {route === 'approvals' && <ApprovalsPage />}
          {route === 'policies' && <RemediationPoliciesPage />}
          {route === 'deliverables' && <DeliverablesPage />}
          {route === 'settings' && <SettingsPage />}

          <CreateWorkerModal
            open={newWorkerOpen}
            onClose={() => setNewWorkerOpen(false)}
          />
          <CreateTeamModal
            open={newTeamOpen}
            onClose={() => setNewTeamOpen(false)}
          />
          <CreateSessionModal
            open={newSessionOpen}
            onClose={() => setNewSessionOpen(false)}
          />
          <CreateAssignmentModal
            open={newAssignmentOpen}
            onClose={() => setNewAssignmentOpen(false)}
          />
        </AppShell>
      )}
    </ShortcutProvider>
  );
}
