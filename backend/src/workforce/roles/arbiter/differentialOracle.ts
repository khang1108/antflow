import type { FrozenImpactOracle, ImpactCheckSpec, VariantScenario } from '../../../contracts/incident';
import type { CandidateControl } from '../../../contracts/campaign';
import type { SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import {
  freezeImpactOracle,
  reviewImpactCheck,
  runScenario,
  scenarioFitsImpactCheck,
  type ScenarioResult,
  type ScenarioRuntime,
} from './arbiter';
import { deriveControlScenarios, type ControlDerivationContext } from './controlDerivation';

/**
 * Design §7: the differential-oracle acceptance rule, replacing the self-graded exam. An
 * `ExploitProof` is accepted only if, each run from a reset state (the confirmation instance,
 * §3.2):
 *   1. oracle(clean) = false
 *   2. oracle(after exploit) = true
 *   3. oracle(after each Arbiter-derived control) = false
 * All checks run on the SAME impact check spec; Red never gets to swap it between runs.
 *
 * Exception, per the §7.1 worked example ("200 with A's own data"): the `owner_principal` control
 * replays the exploit as the object's legitimate owner. It must get a 2xx AND the same impact the
 * exploit produced (oracle true): the owner legitimately reads or changes their own object. A bare
 * 2xx is not enough — it would also pass a route that answers everyone with an error body, or an
 * exploit whose "leaked" data is not the owner's at all.
 */

export interface RunDifferentialOracleInput {
  findingId: string;
  spec: unknown;
  exploit: VariantScenario;
  controls: readonly CandidateControl[];
  runtime: ScenarioRuntime;
  sandbox: SandboxExecutor;
  worktreePath: string;
  controlContext?: ControlDerivationContext;
  /**
   * Turns `{{principal:x}}` placeholders into what the sandbox runs (credential setup + headers).
   * Controls are derived on the placeholder form, so the owner/anonymous swaps happen before any
   * credential exists, and every run acquires its own credentials on its own fresh instance.
   */
  resolveScenario?: (scenario: VariantScenario) => VariantScenario;
  redactor?: SecretRedactor;
  nowIso: string;
}

export interface ControlOracleResult {
  controlId: string;
  derivation: CandidateControl['derivation'];
  passed: boolean;
  result?: ScenarioResult;
}

export type DifferentialOracleResult =
  | {
      accepted: true;
      oracle: FrozenImpactOracle;
      exploitResult: ScenarioResult;
      controlResults: ControlOracleResult[];
    }
  | {
      accepted: false;
      reason: string;
      exploitResult?: ScenarioResult;
      controlResults: ControlOracleResult[];
    };

export async function runDifferentialOracle(
  input: RunDifferentialOracleInput,
): Promise<DifferentialOracleResult> {
  const review = reviewImpactCheck(input.spec);
  if (!review.ok) {
    return { accepted: false, reason: `Impact check rejected: ${review.reason}`, controlResults: [] };
  }
  if (isStatusOnlyResponseOracle(review.spec)) {
    return {
      accepted: false,
      reason: 'A response-only oracle must check the response body or a header, not just the status code',
      controlResults: [],
    };
  }
  if (!scenarioFitsImpactCheck(review.spec, input.exploit)) {
    return {
      accepted: false,
      reason: 'Exploit scenario does not send the request (or parallel copies) the impact check reads responses from',
      controlResults: [],
    };
  }

  const resolve = input.resolveScenario ?? ((scenario: VariantScenario) => scenario);
  const run = (scenario: VariantScenario) => {
    const runnable = resolve(scenario);
    return runScenario(
      input.sandbox,
      input.worktreePath,
      {
        requests: runnable.requests,
        ...(runnable.setup ? { setup: runnable.setup } : {}),
        impactCheck: review.spec,
        runtime: input.runtime,
      },
      { redactor: input.redactor },
    );
  };
  const exploitResult = await run(input.exploit);

  if (exploitResult.impactBefore !== false || exploitResult.impactAfter !== true) {
    return {
      accepted: false,
      reason: 'Oracle did not discriminate: it must read false on the clean app and true after the exploit',
      exploitResult,
      controlResults: [],
    };
  }

  let derivedControls: VariantScenario[];
  try {
    derivedControls = deriveControlScenarios(input.controls, input.exploit, input.controlContext);
  } catch (error) {
    return {
      accepted: false,
      reason: error instanceof Error ? error.message : 'Failed to derive controls',
      exploitResult,
      controlResults: [],
    };
  }

  for (let index = 0; index < input.controls.length; index += 1) {
    const control = input.controls[index]!;
    if (controlIsNoOp(control, derivedControls[index]!, input.exploit)) {
      return {
        accepted: false,
        reason:
          `Control '${control.id}' (${control.derivation}) sends exactly what the exploit sends, so it cannot ` +
          'tell the exploit apart from legitimate use (e.g. the owner attacking their own object, an exploit ' +
          'with no credentials to drop, or a race claim with no parallel copies)',
        exploitResult,
        controlResults: [],
      };
    }
  }

  const controlResults: ControlOracleResult[] = [];
  for (let index = 0; index < input.controls.length; index += 1) {
    const control = input.controls[index]!;
    const scenario = derivedControls[index]!;
    if (!scenarioFitsImpactCheck(review.spec, scenario)) {
      return {
        accepted: false,
        reason: `Control '${control.id}' does not send the request the impact check reads responses from`,
        exploitResult,
        controlResults,
      };
    }
    const result = await run(scenario);
    const passed =
      control.derivation === 'owner_principal'
        ? finalRequestSucceeded(result) && result.impactAfter === true
        : result.impactAfter === false;
    controlResults.push({ controlId: control.id, derivation: control.derivation, passed, result });
    if (!passed) {
      return {
        accepted: false,
        reason:
          control.derivation === 'owner_principal'
            ? `Control '${control.id}' (${control.description}): ` +
              (finalRequestSucceeded(result)
                ? "the legitimate owner got a 2xx but not the data/effect the oracle reads, so the exploit's impact is not the owner's object"
                : 'the route did not answer its legitimate owner with 2xx, so it may just be broken')
            : `Control '${control.id}' (${control.description}) still reads true; not accepted as a finding`,
        exploitResult,
        controlResults,
      };
    }
  }

  const oracle = freezeImpactOracle({
    findingId: input.findingId,
    spec: review.spec,
    clean: exploitResult.impactBefore,
    exploited: exploitResult.impactAfter,
    nowIso: input.nowIso,
  });

  return { accepted: true, oracle, exploitResult, controlResults };
}

/**
 * A control only discriminates if it changes what is sent. Derived requests equal to the exploit's
 * (ignoring scenario id/description) are a no-op; so is sequential replay when no request fires
 * parallel copies, since "one at a time" is then what the exploit already did.
 */
export function controlIsNoOp(control: CandidateControl, scenario: VariantScenario, exploit: VariantScenario): boolean {
  if (control.derivation === 'sequential_replay') {
    return !exploit.requests.some((request) => (request.concurrency ?? 1) > 1 && request.sequential !== true);
  }
  return canonicalRequests(scenario) === canonicalRequests(exploit);
}

function canonicalRequests(scenario: VariantScenario): string {
  return JSON.stringify(scenario.requests.map((request) => sortKeys(request)));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, inner]) => inner !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, inner]) => [key, sortKeys(inner)]),
    );
  }
  return value;
}

function isStatusOnlyResponseOracle(spec: ImpactCheckSpec): boolean {
  if (spec.probes.length > 0) return false;
  return (spec.responseProbes ?? []).every(
    (probe) => probe.jsonPath === undefined && probe.header === undefined && probe.maxDurationMs === undefined,
  );
}

function finalRequestSucceeded(result: ScenarioResult): boolean {
  if (result.responses.length === 0) return false;
  const lastIndex = Math.max(...result.responses.map((response) => response.index));
  return result.responses
    .filter((response) => response.index === lastIndex)
    .every((response) => response.status !== null && response.status >= 200 && response.status < 300);
}
