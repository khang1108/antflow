import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useAppStore } from '@/store/useAppStore';
import { canaryConfigSchema, DEFAULT_CANARY_CONFIG, type RemediationPolicy } from '@contracts/index';
import { useEffect, useState, type FormEvent } from 'react';
import { defaultExpiresAtLocal, formatDate } from "./components/policyDates";
import { SignedPoliciesList } from "./components/SignedPoliciesList";
import { SignPolicyForm } from "./components/SignPolicyForm";

const INPUT_CLASS = 'af-capsule-input w-full';

export function RemediationPoliciesPage() {
  const showToast = useAppStore((s) => s.showToast);
  const isOrgAdmin = useAppStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );

  const [policies, setPolicies] = useState<RemediationPolicy[]>([]);
  const [targets, setTargets] = useState<SecurityTargetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [targetId, setTargetId] = useState('');
  const [githubRepo, setGithubRepo] = useState('');
  const [expiresAtLocal, setExpiresAtLocal] = useState(defaultExpiresAtLocal);
  const [level2Enabled, setLevel2Enabled] = useState(false);
  const [protectedPathsText, setProtectedPathsText] = useState('src/ledger/**');
  const [stepsText, setStepsText] = useState(DEFAULT_CANARY_CONFIG.steps.join(', '));
  const [holdSeconds, setHoldSeconds] = useState(String(DEFAULT_CANARY_CONFIG.holdSeconds));
  const [minRequests, setMinRequests] = useState(String(DEFAULT_CANARY_CONFIG.minRequestsPerStep));
  const [max5xxDelta, setMax5xxDelta] = useState(String(DEFAULT_CANARY_CONFIG.thresholds.max5xxDeltaPct));
  const [maxP95Ratio, setMaxP95Ratio] = useState(String(DEFAULT_CANARY_CONFIG.thresholds.maxP95Ratio));
  const [maxBizDrop, setMaxBizDrop] = useState(String(DEFAULT_CANARY_CONFIG.thresholds.maxBusinessSuccessDropPct));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedPolicies, loadedTargets] = await Promise.all([
          policiesApi.list(),
          policiesApi.listTargets().catch(() => [] as SecurityTargetSummary[]),
        ]);
        if (cancelled) return;
        setPolicies(loadedPolicies);
        setTargets(loadedTargets);
        const first = loadedTargets[0];
        if (first) {
          setTargetId((prev) => prev || first.targetId);
          if (first.githubRepo) {
            setGithubRepo((prev) => prev || first.githubRepo || '');
          }
        }
      } catch (err) {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to load remediation policies.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  function handleTargetChange(nextTargetId: string) {
    setTargetId(nextTargetId);
    const matched = targets.find((t) => t.targetId === nextTargetId);
    if (matched?.githubRepo) {
      setGithubRepo(matched.githubRepo);
    }
  }

  async function handleSign(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmedTarget = targetId.trim();
    const trimmedRepo = githubRepo.trim();
    if (!trimmedTarget || !trimmedRepo) {
      showToast('Target ID and GitHub repo (owner/repo) are required.');
      return;
    }

    const parsedDate = new Date(expiresAtLocal);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
      showToast('Expiration date must be in the future.');
      return;
    }

    const hold = Number(holdSeconds);
    const canary = canaryConfigSchema.safeParse({
      steps: stepsText.split(/[\s,]+/).filter(Boolean).map(Number),
      holdSeconds: hold,
      minRequestsPerStep: Number(minRequests),
      maxStepSeconds: Math.max(hold * 4, DEFAULT_CANARY_CONFIG.maxStepSeconds),
      thresholds: {
        ...DEFAULT_CANARY_CONFIG.thresholds,
        max5xxDeltaPct: Number(max5xxDelta),
        maxP95Ratio: Number(maxP95Ratio),
        maxBusinessSuccessDropPct: Number(maxBizDrop),
      },
    });
    if (level2Enabled && !canary.success) {
      showToast(`Canary settings invalid: ${canary.error.issues[0]?.message ?? 'check the values'}`);
      return;
    }

    setSubmitting(true);
    try {
      const created = await policiesApi.sign({
        targetId: trimmedTarget,
        githubRepo: trimmedRepo,
        branchPrefix: 'antflow/fix-',
        expiresAt: parsedDate.toISOString(),
        level2Enabled,
        protectedPaths: protectedPathsText.split(/[\n,]+/).map((p) => p.trim()).filter(Boolean),
        ...(canary.success ? { canary: canary.data } : {}),
      });
      setPolicies((prev) => [created, ...prev]);
      showToast(`Signed Autonomy Policy for ${created.githubRepo}${created.level2Enabled ? ' (staging canary on)' : ''}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to sign remediation policy.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(policy: RemediationPolicy) {
    if (revokingId) return;
    setRevokingId(policy.id);
    try {
      const updated = await policiesApi.revoke(policy.id, 'Revoked via Policies console');
      setPolicies((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(`Revoked policy for ${policy.githubRepo}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke policy.');
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Autonomy Policies"
        subtitle="Authorize Draft PR publishing and the pre-merge staging canary per repository. Merging and production deploys always stay with humans (hard_deny)."
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,1.42fr)]">
        {/* Left Island: Sign Policy Form */}
        <SignPolicyForm
          handleSign={handleSign}
          targets={targets}
          targetId={targetId}
          handleTargetChange={handleTargetChange}
          INPUT_CLASS={INPUT_CLASS}
          setTargetId={setTargetId}
          githubRepo={githubRepo}
          setGithubRepo={setGithubRepo}
          expiresAtLocal={expiresAtLocal}
          setExpiresAtLocal={setExpiresAtLocal}
          level2Enabled={level2Enabled}
          setLevel2Enabled={setLevel2Enabled}
          protectedPathsText={protectedPathsText}
          setProtectedPathsText={setProtectedPathsText}
          stepsText={stepsText}
          setStepsText={setStepsText}
          holdSeconds={holdSeconds}
          setHoldSeconds={setHoldSeconds}
          minRequests={minRequests}
          setMinRequests={setMinRequests}
          max5xxDelta={max5xxDelta}
          setMax5xxDelta={setMax5xxDelta}
          maxP95Ratio={maxP95Ratio}
          setMaxP95Ratio={setMaxP95Ratio}
          maxBizDrop={maxBizDrop}
          setMaxBizDrop={setMaxBizDrop}
          isOrgAdmin={isOrgAdmin}
          submitting={submitting}
        />

        {/* Right Island: Signed Policies List */}
        <SignedPoliciesList
          policies={policies}
          loading={loading}
          formatDate={formatDate}
          isOrgAdmin={isOrgAdmin}
          revokingId={revokingId}
          handleRevoke={handleRevoke}
        />
      </div>
    </div>
  );
}
