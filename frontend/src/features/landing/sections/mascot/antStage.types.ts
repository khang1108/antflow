import type { AntClip } from '../../data/landingContent';

/** Scroll position inside the pinned story: `f` runs 0…beats, `active` is floor(f). */
export interface AntStoryState {
  f: number;
  active: number;
}

export interface AntStageOptions {
  canvas: HTMLCanvasElement;
  beats: readonly { clip: AntClip; color: string }[];
  getState: () => AntStoryState;
  reducedMotion: boolean;
  /** Called when WebGL or the model is unavailable; the caller should drop the canvas. */
  onUnavailable: () => void;
}
