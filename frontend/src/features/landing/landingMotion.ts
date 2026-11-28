import { createContext, useContext, type RefObject } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

export { gsap, ScrollTrigger };

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Ref to the page's Lenis instance. `current` is null when smooth scrolling is
 * off (reduced motion) or before the page has mounted; read it at event time.
 */
export const LandingScrollContext = createContext<RefObject<Lenis | null>>({ current: null });

export function useLandingLenis(): RefObject<Lenis | null> {
  return useContext(LandingScrollContext);
}
