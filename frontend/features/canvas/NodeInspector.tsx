import { ExternalLink, Trash2, X } from 'lucide-react';
import type { DigitalWorker } from '@domain/index';
import type { WorkforceNode } from './types';

interface NodeInspectorProps {
  node: WorkforceNode;
  workers: DigitalWorker[];
  onClose: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<WorkforceNode['data']>) => void;
  onDeleteNode: (nodeId: string) => void;
  onOpenWorkerProfile: (workerId: string) => void;
}

export function NodeInspector({
  node,
  workers,
  onClose,
  onUpdateNode,
  onDeleteNode,
  onOpenWorkerProfile,
}: NodeInspectorProps) {
  const { data } = node;

  return (
    <aside className="flex h-full w-80 flex-col border-l border-[#1c2a42] bg-[#0e1729] p-4">
      <div className="mb-4 flex items-center justify-between border-b border-[#1c2a42] pb-3">
        <div>
          <span className="text-[10px] font-bold tracking-wider text-[#8898b3] uppercase">
            {data.kind} node
          </span>
          <h3 className="text-sm font-semibold text-[#edf3ff]">{data.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-lg p-1 text-[#8898b3] hover:bg-[#17243a] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto pr-1">
        {data.kind === 'agent' && (
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            Bound Digital Worker
            <select
              value={data.workerId ?? ''}
              onChange={(e) => {
                const w = workers.find((item) => item.id === e.target.value);
                if (!w) return;
                onUpdateNode(node.id, {
                  workerId: w.id,
                  title: w.name,
                  subtitle: `${w.role} · ${w.department}`,
                  initials: w.initials,
                  accentColor: w.accentColor,
                  hasWarning: w.lifecycle !== 'active',
                });
              }}
              className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa]"
            >
              <option value="">Unbound draft agent</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · {w.role} ({w.lifecycle})
                </option>
              ))}
            </select>
          </label>
        )}

        {data.kind === 'tool' && (
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            AntFlow Tool Binding
            <select
              value={data.title}
              onChange={(e) => {
                const toolPresets: Record<
                  string,
                  {
                    title: string;
                    subtitle: string;
                    toolKind: 'dual_oracle' | 'github_draft_pr' | 'tt77_report';
                  }
                > = {
                  'Dual Execution Oracle': {
                    title: 'Dual Execution Oracle',
                    subtitle: 'Re-run PoC RED -> GREEN + full target testCommand in --network=none Docker',
                    toolKind: 'dual_oracle',
                  },
                  'GitHub Draft PR Publisher': {
                    title: 'GitHub Draft PR Publisher',
                    subtitle: 'Push per-finding worktree branch & open real draft: true PR (requires approval)',
                    toolKind: 'github_draft_pr',
                  },
                  'TT-77 Report Generator': {
                    title: 'TT-77 Report Generator',
                    subtitle: 'Generate TT-77/2025/TT-NHNN compliance report & .patch artifacts',
                    toolKind: 'tt77_report',
                  },
                };
                const preset = toolPresets[e.target.value];
                if (preset) {
                  onUpdateNode(node.id, preset);
                }
              }}
              className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa]"
            >
              <option value="">Custom tool node</option>
              <option value="Dual Execution Oracle">Dual Execution Oracle</option>
              <option value="GitHub Draft PR Publisher">GitHub Draft PR Publisher</option>
              <option value="TT-77 Report Generator">TT-77 Report Generator</option>
            </select>
          </label>
        )}

        {data.kind === 'condition' && (
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            Deterministic Gate / Predicate
            <select
              value={data.title}
              onChange={(e) => {
                const conditionPresets: Record<
                  string,
                  {
                    title: string;
                    subtitle: string;
                    whenToCall: string;
                    predicateKey:
                      | 'human_approval_gate'
                      | 'has_confirmed_vulns'
                      | 'has_high_or_critical'
                      | 'dual_oracle_passed';
                  }
                > = {
                  human_approval_gate: {
                    title: 'human_approval_gate',
                    subtitle: 'Mandatory action-bound SHA-256 human approval before Draft PR',
                    whenToCall: 'human_approval_gate',
                    predicateKey: 'human_approval_gate',
                  },
                  has_confirmed_vulns: {
                    title: 'has_confirmed_vulns',
                    subtitle: 'Proceed to per-finding worktree patching only when CONFIRMED_EXPLOITABLE > 0',
                    whenToCall: 'has_confirmed_vulns',
                    predicateKey: 'has_confirmed_vulns',
                  },
                  has_high_or_critical: {
                    title: 'has_high_or_critical',
                    subtitle: 'Trigger TT-77 High/Critical escalation & advisory review',
                    whenToCall: 'has_high_or_critical',
                    predicateKey: 'has_high_or_critical',
                  },
                  dual_oracle_passed: {
                    title: 'dual_oracle_passed',
                    subtitle: 'Allow progression only when Dual Execution Oracle passed RED -> GREEN + tests',
                    whenToCall: 'dual_oracle_passed',
                    predicateKey: 'dual_oracle_passed',
                  },
                };
                const preset = conditionPresets[e.target.value];
                if (preset) {
                  onUpdateNode(node.id, preset);
                }
              }}
              className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa]"
            >
              <option value="">Custom condition</option>
              <option value="human_approval_gate">human_approval_gate (Mandatory)</option>
              <option value="has_confirmed_vulns">has_confirmed_vulns</option>
              <option value="has_high_or_critical">has_high_or_critical</option>
              <option value="dual_oracle_passed">dual_oracle_passed</option>
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          Node title
          <input
            value={data.title}
            onChange={(e) => onUpdateNode(node.id, { title: e.target.value })}
            className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa]"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          Role / description
          <textarea
            rows={2}
            value={data.subtitle}
            onChange={(e) => onUpdateNode(node.id, { subtitle: e.target.value })}
            className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa]"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          When to call this
          <textarea
            rows={3}
            value={data.whenToCall ?? ''}
            onChange={(e) => onUpdateNode(node.id, { whenToCall: e.target.value })}
            placeholder="Describe handoff / routing conditions..."
            className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa]"
          />
        </label>

        {data.workerId && (
          <button
            type="button"
            onClick={() => onOpenWorkerProfile(data.workerId!)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
          >
            Open Worker Profile & JD
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mt-4 border-t border-[#1c2a42] pt-3">
        <button
          type="button"
          onClick={() => onDeleteNode(node.id)}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#5f3947] bg-[#2a1a24] px-3 py-2 text-xs font-semibold text-[#ffc2c8] hover:bg-[#3a2430]"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Remove node from canvas
        </button>
      </div>
    </aside>
  );
}
