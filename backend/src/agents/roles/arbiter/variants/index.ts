import type { VariantScenario, VulnClass } from '../../../../engine/contracts/incident';
import { variantScenarioSchema } from '../../../../engine/contracts/incident';
import { mutateFintechExploit } from './mutators/fintechMutators';
import { mutatePrototypePollution } from './mutators/prototypePollution';
export { mutateFintechExploit } from './mutators/fintechMutators';
import ppPublicCtorBasic from './prototype_pollution/public/pp-public-ctor-basic.json' with { type: 'json' };
import ppPublicCtorNested from './prototype_pollution/public/pp-public-ctor-nested.json' with { type: 'json' };
import ppPublicCtorSiblings from './prototype_pollution/public/pp-public-ctor-siblings.json' with { type: 'json' };
import ppPublicProtoBasic from './prototype_pollution/public/pp-public-proto-basic.json' with { type: 'json' };

// JSON is imported (not read from disk) so `tsc` emits the files into dist/ next to this module.
const PUBLIC_RAW: Partial<Record<VulnClass, readonly unknown[]>> = {
  prototype_pollution: [ppPublicProtoBasic, ppPublicCtorBasic, ppPublicCtorNested, ppPublicCtorSiblings],
};

function parseAll(raw: readonly unknown[] | undefined): VariantScenario[] {
  return (raw ?? []).map((entry) => variantScenarioSchema.parse(entry));
}

/**
 * Variants Red and Blue may see and the engagement loop may replay.
 * When `originalExploit` is provided, route-specific static fixtures (e.g. `/me/preferences`)
 * are included only if `originalExploit` targets that route.
 */
export function loadPublicVariants(
  vulnClass: VulnClass,
  originalExploit?: VariantScenario,
): VariantScenario[] {
  const all = parseAll(PUBLIC_RAW[vulnClass]);
  if (!originalExploit) return all;
  const targetPaths = new Set(
    originalExploit.requests.map((r) => r.path.split('?')[0] ?? r.path),
  );
  const matchedStatic = all.filter((scenario) =>
    scenario.requests.every((r) => targetPaths.has(r.path.split('?')[0] ?? r.path)),
  );
  return matchedStatic.length > 0 ? matchedStatic : mutateExploit(originalExploit, vulnClass);
}

/** Deterministic, LLM-free mutations of a winning exploit across all supported vuln classes. */
export function mutateExploit(exploit: VariantScenario, vulnClass: VulnClass): VariantScenario[] {
  if (vulnClass === 'prototype_pollution') {
    return mutatePrototypePollution(exploit);
  }
  return mutateFintechExploit(exploit, vulnClass);
}
