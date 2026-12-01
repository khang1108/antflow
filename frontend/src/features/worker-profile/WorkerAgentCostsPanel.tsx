import { useEffect, useState } from 'react';
import { Coins } from 'lucide-react';
import { campaignsApi, type AgentCostDto } from '@/shared/api/campaignsApi';
import { formatTokens, formatUsd } from '@/features/campaigns/useEngineerRole';

/**
 * Plan 7.7: an agent is not an identity; its runs are billed to the core worker that owns it
 * (`owner_worker`). This lists, for one worker, every agent that ran under it across the org's
 * campaigns, by model.
 */
export function WorkerAgentCostsPanel({ workerId, role }: { workerId: string; role: string }) {
  const [rows, setRows] = useState<AgentCostDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    campaignsApi
      .agentCosts()
      .then((res) => {
        if (!cancelled) setRows(res.agentCosts.filter((r) => r.workerId === workerId));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load agent costs');
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  const isArbiter = /arbiter/i.test(role);
  return (
    <section className="af-island space-y-2 p-5" data-testid="worker-agent-costs">
      <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
        <Coins className="h-4 w-4 text-zinc-400" /> Agents run under this worker
      </div>
      {isArbiter && (
        <p className="text-[0.75rem] text-zinc-500">
          The arbiter-judge decides what is confirmed. Prefer a model from a different family than the red agents' models, so the judge
          does not share their blind spots.
        </p>
      )}
      {error && <p className="text-[0.75rem] text-rose-300/80">{error}</p>}
      {rows && rows.length === 0 && <p className="text-[0.75rem] text-zinc-600">No campaign agent has run under this worker yet.</p>}
      {rows && rows.length > 0 && (
        <table className="w-full text-left text-[0.75rem] text-zinc-400">
          <thead className="text-[0.6875rem] text-zinc-500">
            <tr>
              <th className="py-1 font-medium">Agent</th>
              <th className="py-1 font-medium">Model</th>
              <th className="py-1 text-right font-medium">Runs</th>
              <th className="py-1 text-right font-medium">Steps</th>
              <th className="py-1 text-right font-medium">Tokens</th>
              <th className="py-1 text-right font-medium">Cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.agent}:${r.modelId}`} className="border-t border-dashed border-[#26262f]">
                <td className="py-1 font-mono text-zinc-200">{r.agent}</td>
                <td className="py-1 font-mono">{r.modelId}</td>
                <td className="py-1 text-right">{r.runs}</td>
                <td className="py-1 text-right">{r.steps}</td>
                <td className="py-1 text-right">{formatTokens(r.inputTokens + r.outputTokens)}</td>
                <td className="py-1 text-right">{formatUsd(r.estimatedUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
