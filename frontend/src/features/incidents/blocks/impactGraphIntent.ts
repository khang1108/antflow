import type { IncidentDetail } from '@contracts/index';
import type { KnowledgeGraphNavIntent } from '@/store/useWorkforceStore';

export function deriveIncidentGraphIntent(detail: IncidentDetail): KnowledgeGraphNavIntent {
  const { incident, impactBlock, cveBlock } = detail;
  const pkg = cveBlock.digest?.package;
  if (pkg) {
    const sym = cveBlock.digest?.symbolsVerified
      ? cveBlock.digest.vulnerableSymbols[0]
      : undefined;
    return {
      level: 'service',
      targetId: incident.targetId,
      lens: 'cve_reachability',
      incidentId: incident.id,
      cvePackage: pkg,
      ...(sym ? { cveSymbol: sym } : {}),
    };
  }

  if (impactBlock.hypothesis?.affectedFiles?.length || incident.source !== 'cve') {
    return {
      level: 'service',
      targetId: incident.targetId,
      lens: 'attack_surface',
      incidentId: incident.id,
    };
  }

  return {
    level: 'service',
    targetId: incident.targetId,
    lens: 'attack_surface',
    incidentId: incident.id,
  };
}
