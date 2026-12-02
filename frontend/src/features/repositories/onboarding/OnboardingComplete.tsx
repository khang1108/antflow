import {
  flyToOfficeDepartment,
  formatTargetStackSummary
} from '@/features/repositories/repositories.utils';
import type { RegisteredTargetDto, TargetOnboardingSummaryDto } from '@/shared/api/securityApi';
import {
  type PrepareTargetSandboxResponseDto
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import type { AppRoute, KnowledgeGraphNavIntent } from '@/store/useAppStore';
import {
  Building2,
  CheckCircle2,
  Container,
  Network
} from 'lucide-react';

interface OnboardingCompleteProps {
  target: RegisteredTargetDto;
  onboarding: TargetOnboardingSummaryDto;
  stats: { files: number; symbols: number; entrypoints: number; sinks: number; attackPaths: number; };
  sandboxPrepResult: PrepareTargetSandboxResponseDto | null;
  submitError: string | null;
  openKnowledgeGraph: (intent: KnowledgeGraphNavIntent) => void;
  onClose: () => void;
  setRoute: (route: AppRoute) => void;
  preparingSandbox: boolean;
  handlePrepareSandboxImage: (forTargetId: string) => Promise<void>;
}

export function OnboardingComplete({
  target,
  onboarding,
  stats,
  sandboxPrepResult,
  submitError,
  openKnowledgeGraph,
  onClose,
  setRoute,
  preparingSandbox,
  handlePrepareSandboxImage,
}: OnboardingCompleteProps) {
  return (
    <div className="space-y-4" data-testid="onboard-complete-summary">
      <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.045] p-4">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-100">{target.displayName}</h3>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
              {target.targetId}
            </span>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
              {formatTargetStackSummary(target.language, target.ecosystems)}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-300">
            Cloned cleanly over HTTPS, compiled CI/CD pipeline, vaulted{' '}
            <span className="font-mono text-zinc-100">{target.envKeys?.length ?? 0}</span>{' '}
            environment variable(s), indexed 0-token Security Graphify, and provisioned 3D
            Service Pod <span className="font-mono text-zinc-100">{onboarding.departmentId}</span>{' '}
            linked to Security HQ&apos;s 8 shared specialists.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {[
          {
            label: 'Detected Stack',
            value: formatTargetStackSummary(target.language, target.ecosystems),
          },
          { label: 'Files Indexed', value: String(stats.files) },
          { label: 'AST Symbols', value: String(stats.symbols) },
          { label: 'Entrypoints', value: String(stats.entrypoints) },
          { label: 'Sensitive Sinks', value: String(stats.sinks) },
          { label: 'Attack Paths', value: String(stats.attackPaths) },
        ].map((item) => (
          <div key={item.label} className="af-subcard px-3.5 py-3">
            <div className="text-[0.6875rem] tracking-wider text-zinc-400 uppercase">
              {item.label}
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      <div className="af-subcard space-y-1.5 p-3.5 text-xs text-zinc-300">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-zinc-400">Cross-Service Fleet Links</span>
          <span className="font-mono font-medium text-zinc-100 tabular-nums">
            {onboarding.crossServiceLinksCount} link(s)
          </span>
        </div>
        {target.gatewayUpstreamUrl && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-zinc-400">Shield Gateway Upstream</span>
            <span className="font-mono text-[0.6875rem] text-emerald-300">
              {target.gatewayUpstreamUrl}
            </span>
          </div>
        )}
        {sandboxPrepResult && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-zinc-400">Sandbox Runtime Image</span>
            <span className="font-mono text-[0.6875rem] text-zinc-200">
              {sandboxPrepResult.imageTag}{' '}
              {sandboxPrepResult.cacheHit ? '(cached)' : sandboxPrepResult.built ? '(built)' : ''}
            </span>
          </div>
        )}
      </div>

      {submitError && <InlineAlert tone="danger">{submitError}</InlineAlert>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              openKnowledgeGraph({ level: 'service', targetId: target.targetId });
              onClose();
            }}
          >
            <Network className="h-3.5 w-3.5" />
            Open Knowledge Graph
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              flyToOfficeDepartment(target.targetId, setRoute);
              onClose();
            }}
          >
            <Building2 className="h-3.5 w-3.5" />
            View in 3D Campus
          </Button>
          <Button
            variant="secondary"
            disabled={preparingSandbox}
            onClick={() => void handlePrepareSandboxImage(target.targetId)}
          >
            <Container className="h-3.5 w-3.5" />
            {preparingSandbox ? 'Building Image…' : 'Pre-Build Sandbox Image'}
          </Button>
        </div>
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
