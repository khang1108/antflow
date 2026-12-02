/**
 * How hard a model reasons on a call. This is the only knob for "how much model" an agent or worker
 * uses: an agent always runs on its owner worker's model, and declares only its effort (design §4).
 * Ordered from cheapest to most expensive.
 */
export const REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/**
 * The effort a call actually runs at. `requested` is what the agent or worker profile asks for;
 * `ceiling` is the effort an org admin pinned on the worker's model binding, which an agent can never
 * exceed. With neither, the provider's own default applies (`undefined`).
 */
export function effectiveEffort(
  requested: ReasoningEffort | undefined,
  ceiling: ReasoningEffort | undefined,
): ReasoningEffort | undefined {
  if (!requested) return ceiling;
  if (!ceiling) return requested;
  return REASONING_EFFORTS.indexOf(requested) <= REASONING_EFFORTS.indexOf(ceiling) ? requested : ceiling;
}
