import type { VariantScenario, VulnClass } from '../../contracts/incident';
import { variantScenarioSchema } from '../../contracts/incident';
import { mutatePrototypePollution } from './mutators/prototypePollution';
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

/** Variants Red and Blue may see and the engagement loop may replay. */
export function loadPublicVariants(vulnClass: VulnClass): VariantScenario[] {
  return parseAll(PUBLIC_RAW[vulnClass]);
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
