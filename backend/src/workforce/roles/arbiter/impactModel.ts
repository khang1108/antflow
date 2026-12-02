import type { AdvisorySeverity } from '../../../contracts/incident';
import type { ImpactFacts } from '../../../contracts/judge';
import type { EntryExposure } from '../../../contracts/system';
import { detectSensitiveFieldClasses, type SensitiveFieldClass } from '../../../engine/guardrails/secretRedactor';

/**
 * Design §8: severity is computed from measured facts, never chosen by a model. The judge writes
 * `ImpactFacts` from its own recorded traffic; the field classes it names are unioned with the
 * classes detected in the recorded responses (the same patterns as the secret redactor). Every
 * point added is listed in `reasons`, so the score is auditable.
 */

export interface ImpactAssessment {
  severity: AdvisorySeverity;
  score: number;
  reasons: string[];
  exposedFieldClasses: string[];
  successRate: number | null;
}

const FIELD_CLASS_WEIGHT: Record<SensitiveFieldClass, number> = {
  credential: 3,
  payment_card: 3,
  national_id: 2,
  financial: 2,
  contact_pii: 1,
  personal_pii: 1,
};

const KNOWN_CLASSES = new Set<string>(Object.keys(FIELD_CLASS_WEIGHT));

function severityFor(score: number): AdvisorySeverity {
  if (score >= 7) return 'CRITICAL';
  if (score >= 5) return 'HIGH';
  if (score >= 3) return 'MEDIUM';
  return 'LOW';
}

export function assessImpact(input: {
  facts: ImpactFacts;
  entryExposure: EntryExposure;
  /** Redacted response bodies the judge recorded; scanned for sensitive field classes. */
  recordedResponses?: readonly string[];
}): ImpactAssessment {
  const { facts } = input;
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, why: string) => {
    if (points === 0) return;
    score += points;
    reasons.push(`${points > 0 ? '+' : ''}${points} ${why}`);
  };

  // Reach: who can send the exploit.
  if (input.entryExposure === 'public') {
    add(facts.authRequired ? 2 : 3, facts.authRequired ? 'public entry, any authenticated principal' : 'public entry, no authentication');
  } else {
    add(facts.authRequired ? 0 : 1, facts.authRequired ? 'internal entry, authenticated' : 'internal entry, no authentication');
  }

  // Depth: money moved and data exposed.
  if (facts.moneyDeltaPerRequest !== undefined && facts.moneyDeltaPerRequest > 0) add(3, 'moves money per successful request');
  const detected = new Set<string>(facts.exposedFieldClasses.map((c) => c.toLowerCase()));
  for (const response of input.recordedResponses ?? []) for (const cls of detectSensitiveFieldClasses(response)) detected.add(cls);
  const exposedFieldClasses = [...detected].sort();
  const weights = exposedFieldClasses.filter((c) => KNOWN_CLASSES.has(c)).map((c) => FIELD_CLASS_WEIGHT[c as SensitiveFieldClass]);
  if (weights.length > 0) add(Math.max(...weights), `exposes ${exposedFieldClasses.filter((c) => KNOWN_CLASSES.has(c)).join(', ')}`);
  if (facts.enables.length > 0) add(1, 'enables a further primitive');

  // Reliability: measured success rate.
  let successRate: number | null = null;
  if (facts.attempts !== undefined && facts.successes !== undefined) {
    successRate = Math.min(1, facts.successes / facts.attempts);
    if (successRate >= 0.5) add(1, `reproduces reliably (${facts.successes}/${facts.attempts})`);
    else if (successRate < 0.1) add(-1, `rarely reproduces (${facts.successes}/${facts.attempts})`);
  }

  // Breadth: how much of the system shares the flaw.
  if (facts.affectedRoutes.length >= 5 || facts.affectedServices.length >= 2) {
    add(1, `affects ${facts.affectedRoutes.length} route(s) across ${Math.max(1, facts.affectedServices.length)} service(s)`);
  }

  const bounded = Math.max(0, score);
  return { severity: severityFor(bounded), score: bounded, reasons, exposedFieldClasses, successRate };
}
