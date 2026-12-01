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
  /** Principals the request authenticated as (its `{{principal:name}}` placeholders); empty = anonymous. */
  principals?: string[];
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
  const inContext = probesInCellContext(input.cell, onRoute, input.probes);
  if (!inContext.ok) return { ok: false, reason: `${inContext.reason} (${where})` };
  const statuses = inContext.probes.flatMap((p) => p.statuses);
  return checkStatuses(input.outcome, statuses, where);
}

/** HTTP method a cell is bound to: a leading method on its route, or an explicit `method` key. */
function cellMethod(cell: MatrixCell): string | null {
  const fromRoute = /^([A-Z]+)\s+/.exec(cell.route?.trim() ?? '')?.[1];
  const method = fromRoute ?? cell.method?.trim().toUpperCase();
  return method && /^[A-Z]+$/.test(method) ? method : null;
}

const FOREIGN_PRINCIPALS = new Set(['other_user']);

/**
 * Narrows the route's traffic to requests sent in the cell's context, so one request cannot fill
 * cells it never tried (review F4):
 * - method: the cell's method; a `verb: swapped` cell needs a different method on purpose;
 * - principal: `anonymous` needs an unauthenticated request, any other principal an authenticated one;
 * - foreign context (`principal: other_user` or `object: foreign`): the campaign must have
 *   authenticated as at least two distinct principals, or no foreign object was reachable.
 * This is an evidence floor, not proof the exact attack was tried; the hunter's evidence text and
 * the judge carry the rest.
 */
function probesInCellContext(
  cell: MatrixCell,
  onRoute: readonly ObservedProbe[],
  allProbes: readonly ObservedProbe[],
): { ok: true; probes: ObservedProbe[] } | { ok: false; reason: string } {
  let probes = [...onRoute];
  const method = cellMethod(cell);
  if (method) {
    const swapped = cell.verb === 'swapped';
    probes = probes.filter((p) => (p.method.toUpperCase() === method) !== swapped);
    if (probes.length === 0) {
      return {
        ok: false,
        reason: swapped
          ? `no request used a method other than ${method}; a swapped-verb cell needs one`
          : `no request used ${method}; traffic with another method does not evidence this cell`,
      };
    }
  }
  const principal = cell.principal;
  if (principal === 'anonymous') {
    probes = probes.filter((p) => (p.principals ?? []).length === 0);
    if (probes.length === 0) return { ok: false, reason: 'no unauthenticated request was sent; an anonymous cell needs one' };
  } else if (principal) {
    probes = probes.filter((p) => (p.principals ?? []).length > 0);
    if (probes.length === 0) return { ok: false, reason: `no authenticated request was sent; a ${principal} cell needs one` };
  }
  if ((principal && FOREIGN_PRINCIPALS.has(principal)) || cell.object === 'foreign') {
    const used = new Set(allProbes.flatMap((p) => p.principals ?? []));
    if (used.size < 2) {
      return {
        ok: false,
        reason: 'a foreign-object cell needs requests as at least two distinct principals in this campaign (one owns the object, another attacks it)',
      };
    }
  }
  return { ok: true, probes };
}

function checkStatuses(outcome: CellOutcome, statuses: Array<number | null>, where: string): CellEvidenceCheck {
  if (outcome === 'probed_negative') {
    if (!statuses.some((s) => s !== null && !AUTH_REJECTED.has(s))) {
      return {
        ok: false,
        reason: `every request to ${where} was rejected by authentication or got no response; record it as blocked, or authenticate and probe again`,
      };
    }
    return { ok: true };
  }
  if (outcome === 'blocked') {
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
