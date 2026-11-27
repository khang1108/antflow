import { createHash } from 'node:crypto';
import type { VariantRequest, VariantScenario, VulnClass } from '../../contracts/incident';
import { variantScenarioSchema } from '../../contracts/incident';
import ppHeldDeepNest from './prototype_pollution/held_out/pp-held-deep-nest.json' with { type: 'json' };
import ppHeldExtraPollutants from './prototype_pollution/held_out/pp-held-extra-pollutants.json' with { type: 'json' };
import ppHeldSplitTruthy from './prototype_pollution/held_out/pp-held-split-truthy.json' with { type: 'json' };
import ppHeldUnicodeKeys from './prototype_pollution/held_out/pp-held-unicode-keys.json' with { type: 'json' };

const HELD_OUT_RAW: Partial<Record<VulnClass, readonly unknown[]>> = {
  prototype_pollution: [ppHeldUnicodeKeys, ppHeldDeepNest, ppHeldSplitTruthy, ppHeldExtraPollutants],
};

function swapCase(name: string): string {
  return [...name].map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join('');
}

function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .reverse()
        .map(([key, inner]) => [key, reverseKeys(inner)]),
    );
  }
  return value;
}

/** Same JSON value, different bytes: reversed key order, plus whitespace for a raw JSON string. */
function reshapeBody(body: unknown): unknown {
  if (typeof body === 'string') {
    try {
      return JSON.stringify(reverseKeys(JSON.parse(body)), null, 2);
    } catch {
      return body;
    }
  }
  return reverseKeys(body);
}

function perturb(exploit: VariantScenario, id: string, description: string, fn: (r: VariantRequest) => VariantRequest): VariantScenario {
  return variantScenarioSchema.parse({ id, description, requests: exploit.requests.map((request) => fn(structuredClone(request))) });
}

/**
 * Deterministic, semantics-preserving perturbations of the confirmed exploit (header-name case,
 * a benign query nonce, JSON key order/whitespace). Request count and `concurrency` are kept, so a
 * response-defined impact stays expressible. They catch patches overfitted to the exact bytes of
 * the original exploit. Always at least two variants.
 */
export function deriveHeldOutVariants(exploit: VariantScenario): VariantScenario[] {
  const nonce = createHash('sha256').update(JSON.stringify(exploit.requests)).digest('hex').slice(0, 12);
  const variants = [
    perturb(exploit, 'held-dyn-header-case', 'Original exploit with swapped header-name case', (request) => ({
      ...request,
      headers: {
        ...Object.fromEntries(Object.entries(request.headers ?? {}).map(([key, value]) => [swapCase(key), value])),
        ...(request.headers && Object.keys(request.headers).some((key) => key.toLowerCase() === 'accept') ? {} : { ACCEPT: '*/*' }),
      },
    })),
    perturb(exploit, 'held-dyn-query-nonce', 'Original exploit with a benign query parameter', (request) => ({
      ...request,
      query: { ...(request.query ?? {}), _af_nonce: nonce },
    })),
  ];
  if (exploit.requests.some((request) => request.body !== undefined)) {
    const reshaped = perturb(exploit, 'held-dyn-json-shape', 'Original exploit with reordered JSON keys', (request) =>
      request.body === undefined ? request : { ...request, body: reshapeBody(request.body) },
    );
    if (JSON.stringify(reshaped.requests) !== JSON.stringify(exploit.requests)) variants.push(reshaped);
  }
  return variants;
}

/** A static variant is usable on this target only if it targets paths the confirmed exploit used. */
function compatibleWith(variant: VariantScenario, exploit: VariantScenario): boolean {
  const paths = new Set(exploit.requests.map((request) => request.path));
  return variant.requests.every((request) => paths.has(request.path));
}

/**
 * Variants that must stay hidden from Red and Blue. Only `engine/adversarial/trustGate.ts` may import
 * this module (`variants/heldOut`); a static-import test enforces it. Deliberately not re-exported by
 * `variants/index.ts`. With the confirmed exploit, static variants that do not fit the target are
 * replaced by perturbations derived from it, so every vulnClass gets a held-out set.
 */
export function loadHeldOutVariants(vulnClass: VulnClass, originalExploit?: VariantScenario): VariantScenario[] {
  const staticVariants = (HELD_OUT_RAW[vulnClass] ?? []).map((entry) => variantScenarioSchema.parse(entry));
  if (!originalExploit) return staticVariants;
  const compatible = staticVariants.filter((variant) => compatibleWith(variant, originalExploit));
  return compatible.length > 0 ? compatible : deriveHeldOutVariants(originalExploit);
}
