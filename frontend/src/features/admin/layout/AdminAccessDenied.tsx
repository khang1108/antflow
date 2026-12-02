import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import type { ReactElement } from 'react';

interface AdminAccessDeniedProps {
  topBar: ReactElement;
  authSession: {
    sessionId: string;
    organization: { id: string; name: string; slug: string; createdAt: string; };
    principal: {
      id: string;
      orgId: string;
      displayName: string;
      email: string;
      initials: string;
      roles: string[];
      authSource: "local_session" | "oidc";
    };
    hasAccounts?: boolean | undefined;
  } | null;
}

export function AdminAccessDenied({ topBar, authSession }: AdminAccessDeniedProps) {
  return (
    <div className="af-spatial-canvas min-h-screen text-zinc-100">
      {topBar}
      <main className="mx-auto max-w-2xl px-6 py-10">
        <PageHeader
          title="Admin Portal"
          subtitle="Organization-wide credentials, AI model providers, and GitHub integration."
        />
        <InlineAlert tone="danger" title="403 — Admin Access Denied">
          Signed in as <strong className="text-zinc-200">{authSession?.principal.email}</strong>,
          which does not have <code className="font-mono text-zinc-200">org_admin</code>{' '}
          privileges. Sign in with an organization administrator account to access this portal.
        </InlineAlert>
      </main>
    </div>
  );
}
