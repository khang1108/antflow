/**
 * Lightweight frame-budget coordinator between 2D hover/drawer transitions
 * and heavy background 3D WebGL composer render loops.
 *
 * When a UI rail starts expanding or collapsing, signaling a short motion window
 * lets Three.js pause expensive post-processing passes (~240ms) so the browser
 * compositor can hold locked 60-120fps on CSS clip-path and transform layers.
 */

let motionActiveUntil = 0;

function readNowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function markUiMotionActive(durationMs = 240): void {
  const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
  const deadline = readNowMs() + safeDuration;
  if (deadline > motionActiveUntil) {
    motionActiveUntil = deadline;
  }
}

export function isUiMotionActive(): boolean {
  return readNowMs() < motionActiveUntil;
}

export function resetUiMotionGateForTests(): void {
  motionActiveUntil = 0;
}
