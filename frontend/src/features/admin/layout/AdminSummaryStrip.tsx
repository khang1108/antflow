import {
  type GitHubIntegrationStatusDto,
  type PublicLlmProviderDto
} from '@/shared/api/integrationsApi';
import { type RuntimeStatusDto } from '@/shared/api/securityApi';

interface AdminSummaryStripProps {
  llmProviders: PublicLlmProviderDto[];
  totalAllowedModels: number;
  githubStatus: GitHubIntegrationStatusDto | null;
  runtimeStatus: RuntimeStatusDto | null;
}

export function AdminSummaryStrip({ llmProviders, totalAllowedModels, githubStatus, runtimeStatus }: AdminSummaryStripProps) {
  return (
    <section className="af-island overflow-hidden">
      <div className="grid grid-cols-2 divide-y divide-dashed divide-[var(--border-subtle-strong)] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-4">
          <div className="af-kpi-label">Encrypted AI Providers</div>
          <div className="mt-1.5 af-kpi-value text-zinc-100">
            {llmProviders.length}
          </div>
        </div>
        <div className="p-4">
          <div className="af-kpi-label">Allow-Listed Models</div>
          <div className="mt-1.5 af-kpi-value text-emerald-400">
            {totalAllowedModels}
          </div>
        </div>
        <div className="p-4">
          <div className="af-kpi-label">GitHub Integration</div>
          <div className="mt-2 font-mono text-[0.92rem] font-semibold text-zinc-100">
            {githubStatus?.mode ?? 'loading…'}
          </div>
        </div>
        <div className="p-4">
          <div className="af-kpi-label">Gateway Port</div>
          <div className="mt-2 font-mono text-[0.92rem] font-semibold text-zinc-100 tabular-nums">
            {runtimeStatus ? `127.0.0.1:${runtimeStatus.gateway.port}` : '—'}
          </div>
        </div>
      </div>
    </section>
  );
}
