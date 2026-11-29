import type { CampaignCommandRequest } from '../model/campaignCommands';
import { roeDraftIssue, type RulesOfEngagementVersion, type VaultReference } from '../model/targetSecurity';
import type { DemoCommandIssue } from './demoInvariants';

export function demoVaultReferences(targetId: string): readonly VaultReference[] {
  return [
    { id: `${targetId}:demo-principal-a`, label: 'Synthetic principal A · opaque reference only' },
    { id: `${targetId}:demo-principal-b`, label: 'Synthetic principal B · opaque reference only' },
  ];
}
export function createDemoRoE() {
  let versions: RulesOfEngagementVersion[] = [];
  return {
    getVersions: () => versions,
    reset: () => { versions = []; },
    validate: (request: CampaignCommandRequest): DemoCommandIssue | null => {
      if (request.action !== 'save_roe') return null;
      const current = versions.filter((version) => version.targetId === request.scope.targetId).at(-1);
      if ((current?.revision ?? 0) !== request.expectedRoeRevision) return { status: 'stale', message: 'RoE version changed. Reload and review the effective configuration.' };
      const issue = roeDraftIssue(request.draft);
      if (issue) return { status: 'denied', message: issue };
      if (request.draft.vaultReferences.some((id) => !demoVaultReferences(request.scope.targetId).some((ref) => ref.id === id))) return { status: 'denied', message: 'Unknown/foreign vault reference; credential values are never accepted.' };
      return null;
    },
    apply: (request: CampaignCommandRequest, actorId: string, auditRef: string) => {
      if (request.action !== 'save_roe') return;
      versions = [...versions, { ...request.draft, include: [...request.draft.include], exclude: [...request.draft.exclude], vaultReferences: [...request.draft.vaultReferences],
        id: `demo-roe-${versions.length + 1}`, targetId: request.scope.targetId, revision: request.expectedRoeRevision + 1, actorId, auditRef }];
    },
  };
}
