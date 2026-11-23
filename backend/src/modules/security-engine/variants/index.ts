import type { VariantScenario, VulnClass } from '../contracts/incident';
import { variantScenarioSchema } from '../contracts/incident';
import { mutatePrototypePollution } from './mutators/prototypePollution';
import ppHeldDeepNest from './prototype_pollution/held_out/pp-held-deep-nest.json' with { type: 'json' };
import ppHeldExtraPollutants from './prototype_pollution/held_out/pp-held-extra-pollutants.json' with { type: 'json' };
import ppHeldSplitTruthy from './prototype_pollution/held_out/pp-held-split-truthy.json' with { type: 'json' };
import ppHeldUnicodeKeys from './prototype_pollution/held_out/pp-held-unicode-keys.json' with { type: 'json' };
import ppPublicCtorBasic from './prototype_pollution/public/pp-public-ctor-basic.json' with { type: 'json' };
import ppPublicCtorNested from './prototype_pollution/public/pp-public-ctor-nested.json' with { type: 'json' };
import ppPublicCtorSiblings from './prototype_pollution/public/pp-public-ctor-siblings.json' with { type: 'json' };
import ppPublicProtoBasic from './prototype_pollution/public/pp-public-proto-basic.json' with { type: 'json' };

// JSON is imported (not read from disk) so `tsc` emits the files into dist/ next to this module.
const PUBLIC_RAW: Partial<Record<VulnClass, readonly unknown[]>> = {
  prototype_pollution: [ppPublicProtoBasic, ppPublicCtorBasic, ppPublicCtorNested, ppPublicCtorSiblings],
};

const HELD_OUT_RAW: Partial<Record<VulnClass, readonly unknown[]>> = {
  prototype_pollution: [ppHeldUnicodeKeys, ppHeldDeepNest, ppHeldSplitTruthy, ppHeldExtraPollutants],
};

function parseAll(raw: readonly unknown[] | undefined): VariantScenario[] {
  return (raw ?? []).map((entry) => variantScenarioSchema.parse(entry));
}

/** Variants Red and Blue may see and the engagement loop may replay. */
export function loadPublicVariants(vulnClass: VulnClass): VariantScenario[] {
  return parseAll(PUBLIC_RAW[vulnClass]);
}

/**
 * Variants that must stay hidden from Blue and Red. Only the Trust Gate (`trustGate.ts`) may
 * import this function; a static-import test enforces it.
 */
export function loadHeldOutVariants(vulnClass: VulnClass): VariantScenario[] {
  return parseAll(HELD_OUT_RAW[vulnClass]);
}

/** Deterministic, LLM-free mutations of a winning exploit; empty for classes with no mutator yet. */
export function mutateExploit(exploit: VariantScenario, vulnClass: VulnClass): VariantScenario[] {
  switch (vulnClass) {
    case 'prototype_pollution':
      return mutatePrototypePollution(exploit);
    default:
      return [];
  }
}
