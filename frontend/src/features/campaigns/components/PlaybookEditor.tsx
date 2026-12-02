import type {
  PlaybookCatalogEntryDto,
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import { BookOpen, Pencil } from 'lucide-react';

export function PlaybookEditor({
  current,
  activeVersion,
  isEngineer,
  draft,
  setDraft,
  busy,
  propose,
}: {
  current: PlaybookCatalogEntryDto;
  activeVersion: PlaybookCatalogEntryDto['versions'][number] | null;
  isEngineer: boolean;
  draft: { markdown: string; rationale: string } | null;
  setDraft: (draft: { markdown: string; rationale: string } | null) => void;
  busy: boolean;
  propose: () => Promise<void>;
}) {
  return (
    <section className="af-subcard space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-zinc-100">
          <BookOpen className="h-3.5 w-3.5 text-zinc-400" />
          <span className="font-mono">{current.id}</span>
          <span className="text-zinc-500">
            shipped v{current.shippedVersion} · campaigns use v{current.activeVersion}
          </span>
        </div>
        {isEngineer && !draft && (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setDraft({ markdown: activeVersion?.markdown ?? current.markdown, rationale: '' })}
          >
            <Pencil className="h-3 w-3" /> Propose edit
          </Button>
        )}
      </div>
      <p className="text-[0.6875rem] text-zinc-500">
        Basis: {current.frontmatter.basis.join(', ')} · campaign kinds: {current.frontmatter.campaign_kinds.join(', ')}
      </p>

      {draft ? (
        <div className="space-y-2">
          <textarea
            className="af-capsule-input h-96 w-full font-mono text-[0.6875rem]"
            value={draft.markdown}
            onChange={(e) => setDraft({ ...draft, markdown: e.target.value })}
            aria-label="Playbook markdown"
          />
          <input
            className="af-capsule-input w-full"
            placeholder="Why this change (shown to the approver)"
            maxLength={2000}
            value={draft.rationale}
            onChange={(e) => setDraft({ ...draft, rationale: e.target.value })}
          />
          <p className="text-[0.6875rem] text-zinc-500">
            Validated against frontmatter schema (same id). Activation requires a second engineer.
          </p>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={() => void propose()} disabled={busy || draft.rationale.trim().length === 0}>
              Propose version
            </Button>
          </div>
        </div>
      ) : (
        <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-xl bg-[#0f0f13] p-3 font-mono text-[0.6875rem] text-zinc-300">
          {activeVersion?.markdown ?? current.markdown}
        </pre>
      )}

      {current.versions.length > 0 && (
        <div>
          <h4 className="mb-1 text-[0.75rem] font-semibold text-zinc-200">Org versions</h4>
          <ul className="space-y-1 text-[0.6875rem] text-zinc-400">
            {current.versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-zinc-200">v{v.version}</span>
                <StatusPill status={v.status === 'proposed' ? 'pending' : v.status === 'active' ? 'active' : v.status} subtle />
                <span>{v.rationale}</span>
                <span className="text-zinc-600">regression: not available · {new Date(v.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
