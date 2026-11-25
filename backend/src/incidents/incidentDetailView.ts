import {
  incidentDetailSchema,
  type FrozenImpactOracle,
  type IncidentDetail,
  type TrustReport,
  type WinningExploit,
} from '../engine/contracts/incident';
import type { IncidentDetailResult } from './incidents.service';

const PREVIEW_MAX_CHARS = 500;

function truncate(value: string): string {
  return value.length > PREVIEW_MAX_CHARS ? `${value.slice(0, PREVIEW_MAX_CHARS)}…` : value;
}

/** A short, display-only preview of a scenario; the full scenario never leaves the backend. */
function previewExploit(exploit: WinningExploit['exploit']): string {
  return truncate(
    exploit.requests
      .map((req) => {
        const body = req.body === undefined ? '' : ` ${JSON.stringify(req.body)}`;
        return `${req.method} ${req.path}${body}`;
      })
      .join('\n'),
  );
}

/**
 * Projects the persisted incident aggregate into the four Incident Command blocks (§6.8).
 * Raw exploit material appears only in the evidence block, as a truncated preview. The route
 * redacts secrets from the result before sending it.
 */
export function buildIncidentDetailView(
  detail: IncidentDetailResult,
  trustReports: readonly TrustReport[] = [],
): IncidentDetail {
  const { incident, findings } = detail;
  // Latest report per finding (reports arrive newest first, but do not rely on it).
  const latestReport = new Map<string, TrustReport>();
  for (const report of trustReports) {
    const known = latestReport.get(report.findingId);
    if (!known || Date.parse(report.createdAt) > Date.parse(known.createdAt)) latestReport.set(report.findingId, report);
  }
  const meta = incident.detail;
  const findingIdByKey = new Map(findings.map((f) => [f.findingKey, f.id]));
  const toFindingId = (key: string) => findingIdByKey.get(key) ?? key;

  const oraclesById = new Map<string, FrozenImpactOracle>();
  for (const oracle of meta.oracles ?? []) oraclesById.set(oracle.scriptSha256, oracle);
  for (const finding of findings) {
    if (finding.oracle) oraclesById.set(finding.oracle.scriptSha256, finding.oracle);
  }

  return incidentDetailSchema.parse({
    incident: { ...incident, findingsCount: findings.length },
    cveBlock: {
      digest: meta.digest ?? null,
      containment: {
        mode: incident.containmentMode,
        note: incident.containmentNote,
        expiresAt: null,
      },
    },
    impactBlock: {
      exposure: meta.exposure ?? null,
      hypothesis: meta.hypothesis ?? null,
      huntSummary: meta.huntSummary ?? {
        status: 'not_run',
        matchCount: 0,
        firstSeenAt: null,
        lastSeenAt: null,
      },
      tt77SeverityRef: meta.tt77SeverityRef ?? null,
    },
    evidenceBlock: {
      oracles: [...oraclesById.values()],
      exploitSummaries: (meta.winningExploits ?? []).map((win) => ({
        findingId: toFindingId(win.findingId),
        summary:
          win.round === 0
            ? `Initial exploit ${win.exploit.id}: ${win.exploit.description}`
            : `Round ${win.round} bypass ${win.exploit.id}: ${win.exploit.description}`,
        requestPreview: previewExploit(win.exploit),
      })),
      reachablePaths: meta.reachability ?? meta.exposure?.reachablePaths ?? [],
    },
    remediationBlock: {
      findings: findings.map((finding) => ({
        ...finding,
        trustReport: latestReport.get(finding.id) ?? null,
        remediationPlans: finding.rounds.flatMap((round) =>
          round.remediationPlan ? [round.remediationPlan] : [],
        ),
        rounds: finding.rounds.map((round) => ({
          findingId: finding.id,
          round: round.roundNumber,
          status: round.status,
          ...(round.patchDiffSha256 ? { patchDiffSha256: round.patchDiffSha256 } : {}),
          ...(round.phase1Passed !== null ? { phase1Passed: round.phase1Passed } : {}),
          variantsTried: round.variantsTried,
          winningVariantIds: round.winningVariantIds,
        })),
      })),
    },
  });
}
