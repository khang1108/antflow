export type LandingLocale = 'en' | 'vi';

export type LandingActId =
  | 'top'
  | 'act-signals'
  | 'office-stage'
  | 'act-shield-trust'
  | 'act-workforce';

export interface StepOverrideResolution {
  activeStep: number;
  manualStep: number | null;
}

export interface ActPosition {
  id: LandingActId;
  top: number;
}

/**
 * Clamps a numeric value to the inclusive [0, 1] unit interval.
 * Non-finite NaN or -Infinity values resolve to 0; +Infinity resolves to 1.
 */
export function clamp01(value: number): number {
  if (Number.isNaN(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Computes normalized document scroll progress in [0, 1].
 */
export function computePageScrollProgress(
  scrollY: number,
  scrollHeight: number,
  innerHeight: number,
): number {
  if (!Number.isFinite(scrollY) || !Number.isFinite(scrollHeight) || !Number.isFinite(innerHeight)) {
    return 0;
  }
  const scrollable = scrollHeight - innerHeight;
  if (scrollable <= 0) return 0;
  return clamp01(scrollY / scrollable);
}

/**
 * Computes normalized scroll progress [0, 1] for a section relative to the viewport.
 * For tall sticky sections (height > viewportHeight), progress starts at 0 when top === 0
 * and reaches 1 when top === -(height - viewportHeight).
 */
export function computeSectionProgress(
  top: number,
  height: number,
  viewportHeight: number,
): number {
  if (
    !Number.isFinite(top) ||
    !Number.isFinite(height) ||
    !Number.isFinite(viewportHeight) ||
    height <= 0 ||
    viewportHeight <= 0
  ) {
    return 0;
  }
  if (height > viewportHeight) {
    return clamp01(-top / (height - viewportHeight));
  }
  return clamp01((viewportHeight - top) / (viewportHeight + height));
}

/**
 * Maps a normalized progress [0, 1] to a discrete step index in [0, stepCount - 1].
 */
export function computeActiveStepFromProgress(progress: number, stepCount: number): number {
  if (!Number.isFinite(stepCount) || stepCount <= 1) return 0;
  const count = Math.floor(stepCount);
  if (count <= 1) return 0;
  const normalized = clamp01(progress);
  return Math.min(count - 1, Math.floor(normalized * count));
}

/**
 * Finds the index of the beat center coordinate closest to targetY.
 * Ties resolve in favor of the earlier beat index.
 */
export function computeActiveBeatFromCenters(
  beatCentersY: readonly number[],
  targetY: number,
): number {
  if (beatCentersY.length === 0 || !Number.isFinite(targetY)) return 0;
  let bestIndex = 0;
  let bestDistance = Infinity;

  for (let i = 0; i < beatCentersY.length; i += 1) {
    const center = beatCentersY[i];
    if (center === undefined || !Number.isFinite(center)) continue;
    const distance = Math.abs(center - targetY);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Resolves the active step while respecting an explicit manual selection.
 * Holds manualStep as long as scrollStep === lastScrollStep, and clears the
 * override back to scroll-driven tracking once scrollStep changes.
 */
export function resolveStepWithManualOverride(
  scrollStep: number,
  lastScrollStep: number,
  manualStep: number | null,
): StepOverrideResolution {
  if (manualStep === null) {
    return { activeStep: scrollStep, manualStep: null };
  }
  if (scrollStep === lastScrollStep) {
    return { activeStep: manualStep, manualStep };
  }
  return { activeStep: scrollStep, manualStep: null };
}

/**
 * Determines which landing act is currently active given viewport-relative top offsets.
 */
export function computeActiveActFromPositions(
  positions: readonly ActPosition[],
  anchorY: number,
  fallbackId: LandingActId = 'top',
): LandingActId {
  if (positions.length === 0) return fallbackId;
  const first = positions[0];
  let current = first ? first.id : fallbackId;

  for (const item of positions) {
    if (Number.isFinite(item.top) && item.top <= anchorY) {
      current = item.id;
    }
  }

  return current;
}
