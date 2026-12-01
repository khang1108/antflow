import type { CampaignCellResult, CellOutcome } from '../../../contracts/campaign';
import type { MatrixCell } from '../../playbookRunner';

/**
 * Cell-level coverage (§3.1): a playbook only counts as run once every matrix cell has a result
 * whose evidence the orchestrator itself observed. These checks are pure so the rule is testable
 * without a model in the loop.
 */

/** Stable, prompt-friendly id of the cell at `index` in a playbook's expanded matrix. */
export function cellId(index: number): string {
  return `c${index + 1}`;
}

/** One request the campaign actually sent to the sandbox, with the statuses that came back. */
export interface ObservedProbe {
  agent: string;
  /** System member the request went to (§14.6); absent on a system of one. */
  service?: string;
  /** Members whose logs showed activity during this probe (harness observations). */
  observedServices?: string[];
  method: string;
  path: string;
  /** null = the request never got an HTTP response (connection error, timeout). */
  statuses: Array<number | null>;
}

const AUTH_REJECTED = new Set([401, 403]);

function stripQuery(path: string): string {
  const q = path.indexOf('?');
  return q === -1 ? path : path.slice(0, q);
}

function trimSlash(path: string): string {
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/**
 * Whether a concrete request path hits a route template: `:param`, `{param}` and `<param>`
 * segments match any single segment. A cell route may carry a leading HTTP method ("POST /x").
 */
export function routeMatches(routeTemplate: string, requestPath: string): boolean {
  const template = trimSlash(stripQuery(routeTemplate.trim().replace(/^[A-Z]+\s+/, '')));
  const path = trimSlash(stripQuery(requestPath.trim()));
  if (!template.startsWith('/')) return false;
  const templateSegments = template.split('/');
  const pathSegments = path.split('/');
  if (templateSegments.length !== pathSegments.length) return false;
  return templateSegments.every((segment, i) => {
    if (/^(:[A-Za-z_]\w*|\{[^/}]+\}|<[^/>]+>)$/.test(segment)) return pathSegments[i]!.length > 0;
    return segment === pathSegments[i];
  });
}

export interface CellEvidenceInput {
  cell: MatrixCell;
  outcome: CellOutcome;
  candidateId?: string;
  /** Ids of candidates on the blackboard submitted for this playbook. */
  playbookCandidateIds: ReadonlySet<string>;
  probes: readonly ObservedProbe[];
}

export type CellEvidenceCheck = { ok: true } | { ok: false; reason: string };

/**
 * The evidence rule per outcome. Every outcome other than `candidate_submitted` needs at least one
 * request the campaign really sent to the cell's route; `probed_negative` additionally needs a
 * response that got past authentication — an all-401/403 route is `blocked`, not clean.
 */
export function checkCellEvidence(input: CellEvidenceInput): CellEvidenceCheck {
  if (input.outcome === 'candidate_submitted') {
    if (!input.candidateId) return { ok: false, reason: 'candidate_submitted needs the candidateId submit_candidate returned' };
    if (!input.playbookCandidateIds.has(input.candidateId)) {
      return { ok: false, reason: `candidate ${input.candidateId} was not submitted for this playbook in this campaign` };
    }
    return { ok: true };
  }

  const route = input.cell.route;
  // A cell of one member (§14.6) is only evidenced by traffic to that member.
  const service = input.cell.service;
  const onService = service ? input.probes.filter((p) => p.service === service) : [...input.probes];
  const onRoute = route ? onService.filter((p) => routeMatches(route, p.path)) : onService;
  const where = `${route ? `route ${route}` : 'this cell'}${service ? ` on ${service}` : ''}`;
  if (onRoute.length === 0) {
    return { ok: false, reason: `no sandbox_http_probe request in this campaign hit ${where}; probe it first` };
  }
  const statuses = onRoute.flatMap((p) => p.statuses);
  if (input.outcome === 'probed_negative') {
    if (!statuses.some((s) => s !== null && !AUTH_REJECTED.has(s))) {
      return {
        ok: false,
        reason: `every request to ${where} was rejected by authentication or got no response; record it as blocked, or authenticate and probe again`,
      };
    }
    return { ok: true };
  }
  if (input.outcome === 'blocked') {
    if (!statuses.some((s) => s === null || AUTH_REJECTED.has(s))) {
      return { ok: false, reason: `no request to ${where} was rejected or unanswered, so the cell is not blocked` };
    }
    return { ok: true };
  }
  // not_applicable: a cell can only be ruled out by someone who got past the guard and saw what
  // the route does; "it needs a signature I do not have" is blocked, not not-applicable.
  if (!statuses.some((s) => s !== null && !AUTH_REJECTED.has(s))) {
    return {
      ok: false,
      reason: `every request to ${where} was rejected by authentication or got no response, so you cannot tell whether the cell applies; record it as blocked, or authenticate and probe again`,
    };
  }
  return { ok: true };
}

/** Cell ids of a playbook run that still lack a stored result. */
export function missingCellIds(cellCount: number, results: readonly Pick<CampaignCellResult, 'cellId'>[]): string[] {
  const covered = new Set(results.map((r) => r.cellId));
  const missing: string[] = [];
  for (let i = 0; i < cellCount; i += 1) {
    if (!covered.has(cellId(i))) missing.push(cellId(i));
  }
  return missing;
}
