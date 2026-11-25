import type { VariantScenario, VulnClass } from '../../contracts/incident';
import { variantScenarioSchema } from '../../contracts/incident';
import ppHeldDeepNest from './prototype_pollution/held_out/pp-held-deep-nest.json' with { type: 'json' };
import ppHeldExtraPollutants from './prototype_pollution/held_out/pp-held-extra-pollutants.json' with { type: 'json' };
import ppHeldSplitTruthy from './prototype_pollution/held_out/pp-held-split-truthy.json' with { type: 'json' };
import ppHeldUnicodeKeys from './prototype_pollution/held_out/pp-held-unicode-keys.json' with { type: 'json' };

const HELD_OUT_RAW: Partial<Record<VulnClass, readonly unknown[]>> = {
  prototype_pollution: [ppHeldUnicodeKeys, ppHeldDeepNest, ppHeldSplitTruthy, ppHeldExtraPollutants],
};

/**
 * Variants that must stay hidden from Red and Blue. Only `engine/adversarial/trustGate.ts` may import
 * this module (`variants/heldOut`); a static-import test enforces it. Deliberately not re-exported by
 * `variants/index.ts`.
 */
export function loadHeldOutVariants(vulnClass: VulnClass): VariantScenario[] {
  return (HELD_OUT_RAW[vulnClass] ?? []).map((entry) => variantScenarioSchema.parse(entry));
}
