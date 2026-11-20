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
                  {w.name} · {w.role}
                </option>
              ))}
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
