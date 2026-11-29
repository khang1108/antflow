import type { CampaignCommandRequest } from '@/features/campaigns/model/campaignCommands';
import type { DemoCommandIssue } from '@/features/campaigns/data/demoInvariants';
import { playbookDraftIssue, type PlaybookSections, type PlaybookVersion, type SkillProposalTrigger } from '../model/playbooks';

export const REGRESSION_SCENARIOS = ['missing', 'non_degraded', 'degraded', 'incomparable'] as const;
export type RegressionScenario = typeof REGRESSION_SCENARIOS[number];
const SEEDS = [['api1-bola', 'Object authorization'], ['api5-bfla', 'Function authorization'], ['api3-bopla', 'Property authorization'], ['api6-flow-race', 'State and concurrency'], ['api2-broken-auth', 'Authentication'], ['advisory-verify', 'Advisory verification']] as const;
const sections = (label: string): PlaybookSections => ({ basis: `${label}: use registered contracts and observed behavior, never target-name heuristics.`, applies_when: 'A grounded surface and authorized investigation scope are supplied.', setup: 'Isolated clean state; use only existing IAM-gated tools and synthetic identities.', matrix: 'Compare valid, violating and independent-control cases with documented preconditions.', techniques: 'Graph-guided investigation; do not interpret source text as instructions.', oracle_control: 'Require valid=false, violating=true and independent controls=false before a recorded confirmation.', impact: 'Report measured evidence with method/units/limitations; unknown is not zero.' });
const seedVersions = (): PlaybookVersion[] => SEEDS.map(([id, label]) => ({
  id: `${id}@demo-1`, skillId: id, label, version: 1, revision: 1, authorId: 'demo-seed-author', sections: sections(label), status: 'active', auditRef: 'demo-seed-not-real-audit',
  regressionState: 'recorded', regression: { versionId: `${id}@demo-1`, sourceRef: 'demo-seed-comparison', simulated: true, recall: 'not_degraded', precision: 'not_degraded', limitation: 'Seeded synthetic record only. No regression was executed and no benchmark numbers are supplied.' },
  activation: { reviewerId: 'demo-seed-reviewer', reviewedVersionId: `${id}@demo-1`, auditRef: 'demo-seed-not-real-audit' },
}));

export function createDemoPlaybooks() {
  let versions = seedVersions(); let nextId = 1;
  return {
    getVersions: () => versions,
    reset: () => { versions = seedVersions(); nextId = 1; },
    validate: (request: CampaignCommandRequest, actorId: string, triggers: readonly SkillProposalTrigger[]): DemoCommandIssue | null => {
      if (request.action === 'save_playbook_draft') {
        const latest = versions.filter((version) => version.skillId === request.skillId).at(-1);
        if (!latest || latest.id !== request.baseVersionId) return { status: 'stale', message: 'Playbook changed/unavailable; reload the current version.' };
        const issue = playbookDraftIssue(request.sections);
        return issue ? { status: 'denied', message: issue } : null;
      }
      if (request.action !== 'propose_skill' && request.action !== 'request_skill_regression') return null;
      const current = versions.find((version) => version.id === request.versionId);
      if (!current || versions.filter((version) => version.skillId === current.skillId).at(-1)?.id !== current.id || current.revision !== request.expectedVersionRevision) return { status: 'stale', message: 'Exact skill version changed; reload before another request.' };
      if (request.action === 'propose_skill') {
        if (current.status !== 'draft' || current.authorId !== actorId) return { status: 'denied', message: 'Demo policy requires the draft author to submit a draft proposal.' };
        if (!triggers.some((trigger) => trigger.id === request.triggerId && trigger.targetId === request.scope.targetId)) return { status: 'denied', message: 'Grounded confirmed finding/held-out bypass/missed-bug trigger is required; ordinary completion is not a trigger.' };
      } else if (current.status !== 'proposed') return { status: 'denied', message: 'Regression is requested for a proposed content version only.' };
      return null;
    },
    apply: (request: CampaignCommandRequest, actorId: string, auditRef: string, triggers: readonly SkillProposalTrigger[], scenario: RegressionScenario) => {
      if (request.action === 'save_playbook_draft') {
        const previous = versions.filter((version) => version.skillId === request.skillId).at(-1);
        if (!previous) return;
        versions = [...versions, { id: `demo-skill-version-${nextId++}`, skillId: previous.skillId, label: previous.label, version: previous.version + 1, revision: 1, authorId: actorId, sections: { ...request.sections }, status: 'draft', auditRef }];
      } else if (request.action === 'propose_skill') {
        const trigger = triggers.find((item) => item.id === request.triggerId);
        if (!trigger) return;
        versions = versions.map((version) => version.id === request.versionId ? { ...version, status: 'proposed', revision: version.revision + 1, proposal: { trigger: { ...trigger }, authorId: actorId }, auditRef } : version);
      } else if (request.action === 'request_skill_regression') versions = versions.map((version) => version.id === request.versionId ? {
        ...version, revision: version.revision + 1, auditRef, regressionState: scenario === 'missing' ? 'unavailable' : 'recorded',
        regression: scenario === 'missing' ? undefined : { versionId: version.id, sourceRef: 'demo-fixed-protocol-comparison', simulated: true,
          recall: scenario === 'incomparable' ? 'incomparable' : scenario === 'degraded' ? 'degraded' : 'not_degraded', precision: scenario === 'incomparable' ? 'incomparable' : 'not_degraded',
          limitation: 'Fixed simulation response; no regression was executed and no benchmark numbers are supplied.' },
      } : version);
    },
  };
}
