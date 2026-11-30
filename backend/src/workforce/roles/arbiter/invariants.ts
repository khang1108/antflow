import type { BusinessInvariant } from '../../../contracts/campaign';
import type { VariantScenario } from '../../../contracts/incident';
import type { SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import { freezeImpactOracle, reviewImpactCheck, runScenario, scenarioFitsImpactCheck, type ScenarioRuntime } from './arbiter';

/**
 * Design §7.2: a security engineer declares a business invariant in plain language; the
 * `invariant-operationalizer` agent composes a candidate check from it (not implemented here —
 * that is an LLM agent built in a later phase). This module is the acceptance gate the composed
 * check must pass: nothing new is fixed except reusing the EXACT freeze-when-discriminating rule
 * (`freezeImpactOracle`) that already judges exploits — observed false on a legitimate state and
 * true on a violating one, or it is rejected and the agent must compose another.
 */

export interface OperationalizeInvariantInput {
  invariantId: string;
  composedByAgent: string;
  spec: unknown;
  /** A scenario expected to hold on a legitimate state; the check must read false after it runs. */
  legitimateScenario: VariantScenario;
  /** A scenario that violates the invariant; the check must read true after it runs. */
  violatingScenario: VariantScenario;
  runtime: ScenarioRuntime;
  sandbox: SandboxExecutor;
  worktreePath: string;
  redactor?: SecretRedactor;
  nowIso: string;
}

export type OperationalizeInvariantResult =
  | { accepted: true; frozenCheck: NonNullable<BusinessInvariant['frozenCheck']> }
  | { accepted: false; reason: string };

export async function operationalizeInvariant(
  input: OperationalizeInvariantInput,
): Promise<OperationalizeInvariantResult> {
  const review = reviewImpactCheck(input.spec);
  if (!review.ok) {
    return { accepted: false, reason: `Impact check rejected: ${review.reason}` };
  }
  if (!scenarioFitsImpactCheck(review.spec, input.legitimateScenario)) {
    return {
      accepted: false,
      reason: 'Legitimate-state scenario does not send the request the check reads responses from',
    };
  }
  if (!scenarioFitsImpactCheck(review.spec, input.violatingScenario)) {
    return {
      accepted: false,
      reason: 'Violating-state scenario does not send the request the check reads responses from',
    };
  }

  const legitimateResult = await runScenario(
    input.sandbox,
    input.worktreePath,
    { requests: input.legitimateScenario.requests, setup: input.legitimateScenario.setup, impactCheck: review.spec, runtime: input.runtime },
    { redactor: input.redactor },
  );
  if (legitimateResult.impactAfter !== false) {
    return {
      accepted: false,
      reason: 'Candidate check reads true on a legitimate state; it does not discriminate',
    };
  }

  const violatingResult = await runScenario(
    input.sandbox,
    input.worktreePath,
    { requests: input.violatingScenario.requests, setup: input.violatingScenario.setup, impactCheck: review.spec, runtime: input.runtime },
    { redactor: input.redactor },
  );
  if (violatingResult.impactAfter !== true) {
    return {
      accepted: false,
      reason: 'Candidate check reads false on a violating state; it does not discriminate',
    };
  }

  const oracle = freezeImpactOracle({
    findingId: input.invariantId,
    spec: review.spec,
    clean: legitimateResult.impactAfter,
    exploited: violatingResult.impactAfter,
    nowIso: input.nowIso,
  });

  return {
    accepted: true,
    frozenCheck: {
      scenario: input.violatingScenario,
      spec: review.spec,
      scriptSha256: oracle.scriptSha256,
      composedByAgent: input.composedByAgent,
      frozenAt: input.nowIso,
    },
  };
}
