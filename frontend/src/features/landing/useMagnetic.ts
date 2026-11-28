import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from './landingMotion';

const finePointer = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/**
 * Pulls an element a few pixels toward the cursor while hovered, then springs
 * back. Off for touch, coarse pointers and reduced motion.
 */
export function useMagnetic<T extends HTMLElement>(strength = 0.28, max = 10) {
  const ref = useRef<T>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || !finePointer()) return;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const dx = Math.max(-max, Math.min(max, (e.clientX - (r.left + r.width / 2)) * strength));
      const dy = Math.max(-max, Math.min(max, (e.clientY - (r.top + r.height / 2)) * strength));
      el.style.setProperty('--mx', `${dx.toFixed(2)}px`);
      el.style.setProperty('--my', `${dy.toFixed(2)}px`);
    };
    const onLeave = () => {
      el.style.setProperty('--mx', '0px');
      el.style.setProperty('--my', '0px');
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [strength, max]);

  return ref;
}
