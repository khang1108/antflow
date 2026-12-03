import { computeYamlDiff, formatAllowScriptsNotice } from '@/features/repositories/onboarding/environmentDiff';
import {
  getEnvironmentProposalStatusLabel,
  sanitizeEnvironmentLog,
  useEnvironmentProposal,
} from '@/features/repositories/onboarding/useEnvironmentProposal';
import type { EnvironmentProposalStateDto } from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useAppStore } from '@/store/useAppStore';
import { AlertTriangle, CheckCircle2, Loader2, RotateCw, Sparkles } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

const EMPTY_ROLES: readonly string[] = [];

const DIFF_TONE_CLASSES = {
  added: 'bg-emerald-500/10 text-emerald-300',
  removed: 'bg-rose-500/10 text-rose-300',
  context: 'text-zinc-400',
} as const;

export interface EnvironmentProposalViewProps {
  proposal: EnvironmentProposalStateDto | null;
  savedPipelineYaml: string;
  loading: boolean;
  error: string | null;
  canRerun: boolean;
  rerunning: boolean;
  isProposedActive: boolean;
  onApplyProposed: () => void;
  onKeepSaved: () => void;
  onRerun: () => void;
}

export function EnvironmentProposalView({
  proposal,
  savedPipelineYaml,
  loading,
  error,
  canRerun,
  rerunning,
  isProposedActive,
  onApplyProposed,
  onKeepSaved,
  onRerun,
}: EnvironmentProposalViewProps) {
  const allowScriptsNotice =
    proposal?.status === 'ready' ? formatAllowScriptsNotice(proposal.plan?.allowScripts ?? []) : null;
  const diffLines =
    proposal?.status === 'ready' && proposal.proposedPipelineYaml
      ? computeYamlDiff(savedPipelineYaml, proposal.proposedPipelineYaml)
      : [];
  const sanitizedLog = proposal?.status === 'failed' ? sanitizeEnvironmentLog(proposal.lastLog) : '';

  return (
    <section className="af-subcard space-y-2.5 p-4" data-testid="env-proposal-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <Sparkles className="h-3.5 w-3.5 text-zinc-400" />
          <span>Environment Setup Agent</span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="secondary"
          data-testid="rerun-env-setup"
          disabled={!canRerun || rerunning || proposal?.status === 'running'}
          title={!canRerun ? 'org_admin or security_engineer required' : undefined}
          onClick={onRerun}
        >
          <RotateCw className={`h-3 w-3 ${rerunning ? 'animate-spin' : ''}`} />
          Re-run setup
        </Button>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {loading && !proposal && <p className="text-[0.75rem] text-zinc-400">Checking environment setup status…</p>}
      {!loading && !proposal && !error && (
        <p className="text-[0.75rem] text-zinc-400">No automated environment setup recorded yet.</p>
      )}

      {proposal?.status === 'running' && (
        <div className="flex items-center gap-2 text-xs text-sky-300">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>{getEnvironmentProposalStatusLabel('running')}</span>
        </div>
      )}

      {proposal?.status === 'ready' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {getEnvironmentProposalStatusLabel('ready')}
            </span>
            {proposal.proposedPipelineYaml && (
              <Button type="button" size="xs" variant="secondary" onClick={isProposedActive ? onKeepSaved : onApplyProposed}>
                {isProposedActive ? 'Keep saved' : 'Apply proposed'}
              </Button>
            )}
          </div>
          {diffLines.length > 0 && (
            <div className="max-h-48 overflow-auto rounded-xl border border-[var(--border-subtle-strong)] bg-[#0f0f14] p-2.5 font-mono text-[0.6875rem] leading-relaxed">
              {diffLines.map((line, index) => {
                const prefix = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' ';
                return (
                  <div key={index} className={`whitespace-pre px-1.5 ${DIFF_TONE_CLASSES[line.kind]}`}>
                    {prefix} {line.text}
                  </div>
                );
              })}
            </div>
          )}
          {allowScriptsNotice && (
            <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 font-mono text-[0.6875rem] text-amber-200">
              {allowScriptsNotice}
            </div>
          )}
          {proposal.missingEnvKeys.length > 0 && (
            <div className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-[0.75rem] text-amber-200">
              Needs human value: <span className="font-mono">{proposal.missingEnvKeys.join(', ')}</span>
            </div>
          )}
          <p className="text-[0.6875rem] text-zinc-400">{proposal.verified === false ? 'Not verified yet: it needs the install scripts above. Save to approve them, then Re-run setup to verify.' : 'Not applied until you press Save Pipeline & Sync.'}</p>
        </div>
      )}

      {proposal?.status === 'failed' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-rose-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{getEnvironmentProposalStatusLabel('failed')}</span>
            {proposal.lastStage && (
              <span className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2 py-0.5 font-mono text-[0.6875rem]">
                stage: {proposal.lastStage}
              </span>
            )}
          </div>
          {sanitizedLog && (
            <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-rose-400/20 bg-[#0f0f14] p-2.5 font-mono text-[0.6875rem] text-rose-200">
              {sanitizedLog}
            </pre>
          )}
        </div>
      )}

      {proposal?.status === 'applied' && (
        <p className="flex items-center gap-1.5 text-[0.75rem] text-zinc-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>{getEnvironmentProposalStatusLabel('applied')}.</span>
        </p>
      )}
    </section>
  );
}

export interface EnvironmentProposalPanelProps {
  editTargetId: string;
  pipelineYaml: string;
  setPipelineYaml: Dispatch<SetStateAction<string>>;
  setYamlTouched: Dispatch<SetStateAction<boolean>>;
  existingEnvKeys: string[];
  envText: string;
  setEnvText: Dispatch<SetStateAction<string>>;
}

export function EnvironmentProposalPanel({
  editTargetId,
  pipelineYaml,
  setPipelineYaml,
  setYamlTouched,
  existingEnvKeys,
  envText,
  setEnvText,
}: EnvironmentProposalPanelProps) {
  const roles = useAppStore((s) => s.authSession?.principal.roles ?? EMPTY_ROLES);
  const canRerun = roles.includes('org_admin') || roles.includes('security_engineer');

  const { data, loading, error, rerunning, showingProposal, applyProposed, keepSaved, rerunSetup } =
    useEnvironmentProposal({ editTargetId, existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText });

  const proposal = data?.proposal ?? null;
  const isProposedActive =
    showingProposal && Boolean(proposal?.proposedPipelineYaml) && pipelineYaml === proposal?.proposedPipelineYaml;

  return (
    <EnvironmentProposalView
      proposal={proposal}
      savedPipelineYaml={data?.savedPipelineYaml ?? ''}
      loading={loading}
      error={error}
      canRerun={canRerun}
      rerunning={rerunning}
      isProposedActive={isProposedActive}
      onApplyProposed={applyProposed}
      onKeepSaved={keepSaved}
      onRerun={() => void rerunSetup()}
    />
  );
}
