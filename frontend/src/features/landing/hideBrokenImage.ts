import type { SyntheticEvent } from 'react';

/** Keeps the layout box but hides an image (or video) whose file failed to load. */
export function hideBrokenImage(event: SyntheticEvent<HTMLImageElement | HTMLVideoElement>): void {
  event.currentTarget.style.visibility = 'hidden';
}
