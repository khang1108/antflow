export const DROP_PHYSICS_CONFIG = {
  hoverHeight: 2.35,
  gravity: 24,
  bounceRestitution: 0.24,
  squashDurationSec: 0.16,
  squashScaleY: 0.76,
  squashScaleXZ: 1.18,
  dustDurationSec: 0.3,
} as const;

export interface DropFallState {
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  x: number;
  y: number;
  z: number;
  vy: number;
  phase: 'falling' | 'squashing' | 'done';
  squashElapsed: number;
  hasBounced: boolean;
  justLanded: boolean;
}

export function createDropFallState(
  from: { x: number; y: number; z: number },
  to: { x: number; z: number },
): DropFallState {
  return {
    startX: from.x,
    startZ: from.z,
    targetX: to.x,
    targetZ: to.z,
    x: from.x,
    y: Math.max(0.1, from.y),
    z: from.z,
    vy: 0,
    phase: 'falling',
    squashElapsed: 0,
    hasBounced: false,
    justLanded: false,
  };
}

export function stepDropFall(
  state: DropFallState,
  delta: number,
  reducedMotion: boolean,
): {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  justLanded: boolean;
  done: boolean;
} {
  state.justLanded = false;

  if (state.phase === 'done') {
    return {
      x: state.targetX,
      y: 0,
      z: state.targetZ,
      scaleXZ: 1,
      scaleY: 1,
      justLanded: false,
      done: true,
    };
  }

  if (reducedMotion) {
    state.y = Math.max(0, state.y - delta * 8);
    const t = Math.min(1, delta * 12);
    state.x = state.x + (state.targetX - state.x) * t;
    state.z = state.z + (state.targetZ - state.z) * t;
    if (state.y <= 0.01) {
      state.x = state.targetX;
      state.y = 0;
      state.z = state.targetZ;
      state.phase = 'done';
      state.justLanded = true;
    }
    return {
      x: state.x,
      y: state.y,
      z: state.z,
      scaleXZ: 1,
      scaleY: 1,
      justLanded: state.justLanded,
      done: state.phase === 'done',
    };
  }

  if (state.phase === 'falling') {
    state.vy -= DROP_PHYSICS_CONFIG.gravity * delta;
    state.y += state.vy * delta;

    // Guide XZ smoothly into the target seat while descending
    const xzLerp = Math.min(1, delta * 9.5);
    state.x += (state.targetX - state.x) * xzLerp;
    state.z += (state.targetZ - state.z) * xzLerp;

    if (state.y <= 0) {
      state.y = 0;
      state.x = state.targetX;
      state.z = state.targetZ;

      if (!state.hasBounced && Math.abs(state.vy) > 1.2) {
        state.hasBounced = true;
        state.justLanded = true;
        state.vy = Math.abs(state.vy) * DROP_PHYSICS_CONFIG.bounceRestitution;
      } else {
        state.vy = 0;
        state.phase = 'squashing';
        state.squashElapsed = 0;
      }
    }

    // Slight vertical stretch while falling fast
    const fallStretch = Math.min(0.14, Math.abs(state.vy) * 0.012);
    return {
      x: state.x,
      y: state.y,
      z: state.z,
      scaleXZ: 1 - fallStretch * 0.45,
      scaleY: 1 + fallStretch,
      justLanded: state.justLanded,
      done: false,
    };
  }

  // phase === 'squashing'
  state.squashElapsed += delta;
  const p = Math.min(1, state.squashElapsed / DROP_PHYSICS_CONFIG.squashDurationSec);
  // Ease out back to (1, 1)
  const ease = 1 - Math.pow(1 - p, 2);
  const scaleY =
    DROP_PHYSICS_CONFIG.squashScaleY +
    (1 - DROP_PHYSICS_CONFIG.squashScaleY) * ease;
  const scaleXZ =
    DROP_PHYSICS_CONFIG.squashScaleXZ +
    (1 - DROP_PHYSICS_CONFIG.squashScaleXZ) * ease;

  if (p >= 1) {
    state.phase = 'done';
  }

  return {
    x: state.targetX,
    y: 0,
    z: state.targetZ,
    scaleXZ: p >= 1 ? 1 : scaleXZ,
    scaleY: p >= 1 ? 1 : scaleY,
    justLanded: false,
    done: state.phase === 'done',
  };
}
