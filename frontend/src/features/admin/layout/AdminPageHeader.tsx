import { PageHeader } from '@/shared/ui/PageHeader';
import type { AuthSession } from "@contracts/index";
import type { Dispatch, SetStateAction } from 'react';

interface AdminPageHeaderProps {
  authSession: AuthSession | null;
  activeSection: 'all' | 'runtime' | 'providers' | 'github';
  setActiveSection: Dispatch<SetStateAction<'all' | 'runtime' | 'providers' | 'github'>>;
}

export function AdminPageHeader({ authSession, activeSection, setActiveSection }: AdminPageHeaderProps) {
  return (
    <PageHeader
      title="Organization Administration"
      subtitle={`Manage encrypted AI model providers and GitHub repository authorization (${authSession?.principal.email ?? 'admin'}).`}
      actions={
        <div className="af-pill-tabs" role="tablist" aria-label="Admin sections">
          {(
            [
              { id: 'all', label: 'All Sections' },
              { id: 'runtime', label: 'Runtime' },
              { id: 'providers', label: 'AI Providers' },
              { id: 'github', label: 'GitHub' },
            ] as const
          ).map((sec) => (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={activeSection === sec.id}
              onClick={() => setActiveSection(sec.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${activeSection === sec.id
                ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100'
                }`}
            >
              {sec.label}
            </button>
          ))}
        </div>
      }
    />
  );
}
