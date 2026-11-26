import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  computeActiveActFromPositions,
  computeActiveBeatFromCenters,
  computeActiveStepFromProgress,
  computePageScrollProgress,
  computeSectionProgress,
  resolveStepWithManualOverride,
  type ActPosition,
  type LandingActId,
} from './scrollMath';

function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface PageScrollProgressState {
  progressBarRef: RefObject<HTMLDivElement | null>;
  activeAct: LandingActId;
  prefersReducedMotion: boolean;
}

/**
 * Tracks page scroll progress directly onto a GPU-composited progress bar element
 * via scaleX(...) without per-frame React state updates, and updates activeAct
 * only when the active section changes.
 */
export function usePageScrollProgressAndAct(
  actIds: readonly LandingActId[],
): PageScrollProgressState {
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const [activeAct, setActiveAct] = useState<LandingActId>(actIds[0] ?? 'top');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(
    readPrefersReducedMotion,
  );

  const actIdsKey = actIds.join('|');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPreference = () => {
      setPrefersReducedMotion(mediaQuery.matches);
    };
    syncPreference();

    mediaQuery.addEventListener('change', syncPreference);
    return () => {
      mediaQuery.removeEventListener('change', syncPreference);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    let rafId = 0;
    let smoothedProgress = 0;
    let targetProgress = 0;
    let initialized = false;

    const measure = () => {
      rafId = 0;
      const scrollHeight = document.documentElement.scrollHeight;
      const innerHeight = window.innerHeight;
      const scrollY = window.scrollY;
      targetProgress = computePageScrollProgress(scrollY, scrollHeight, innerHeight);

      const reduceMotion = readPrefersReducedMotion();
      if (!initialized || reduceMotion) {
        smoothedProgress = targetProgress;
        initialized = true;
      } else {
        smoothedProgress += (targetProgress - smoothedProgress) * 0.18;
      }

      const settled = Math.abs(targetProgress - smoothedProgress) < 0.0008;
      if (settled) {
        smoothedProgress = targetProgress;
      }

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${smoothedProgress})`;
      }

      const ids = actIdsKey.length > 0 ? (actIdsKey.split('|') as LandingActId[]) : [];
      const positions: ActPosition[] = [];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el) {
          positions.push({ id, top: el.getBoundingClientRect().top });
        }
      }

      if (positions.length > 0) {
        const atBottom = scrollHeight > innerHeight && scrollY + innerHeight >= scrollHeight - 4;
        const lastPos = positions[positions.length - 1];
        const nextAct =
          atBottom && lastPos
            ? lastPos.id
            : computeActiveActFromPositions(positions, innerHeight * 0.35, ids[0] ?? 'top');

        setActiveAct((prev) => (prev === nextAct ? prev : nextAct));
      }

      if (!settled && !reduceMotion && typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(measure);
      }
    };

    const scheduleMeasure = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [actIdsKey]);

  return {
    progressBarRef,
    activeAct,
    prefersReducedMotion,
  };
}

export interface StickyBeatsState {
  containerRef: RefObject<HTMLDivElement | null>;
  setBeatRef: (index: number) => (el: HTMLElement | null) => void;
  activeStep: number;
  selectManualStep: (step: number) => void;
  scrollToStep: (step: number) => void;
}

/**
 * Coordinates a sticky scrollytelling stage with scrolling beat cards.
 * Uses rAF-throttled passive scroll listeners, supports click overrides that
 * hold until scroll moves into a different beat, and honors reduced motion.
 */
export function useStickyBeats(stepCount: number): StickyBeatsState {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const beatRefs = useRef<(HTMLElement | null)[]>([]);
  const lastScrollStepRef = useRef<number>(0);
  const manualStepRef = useRef<number | null>(null);

  const [activeStep, setActiveStep] = useState<number>(0);

  const maxIndex = Math.max(0, stepCount - 1);

  const setBeatRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      beatRefs.current[index] = el;
    },
    [],
  );

  const selectManualStep = useCallback(
    (step: number) => {
      const clamped = Math.max(0, Math.min(maxIndex, Math.floor(step)));
      manualStepRef.current = clamped;
      setActiveStep((prev) => (prev === clamped ? prev : clamped));
    },
    [maxIndex],
  );

  const scrollToStep = useCallback(
    (step: number) => {
      const clamped = Math.max(0, Math.min(maxIndex, Math.floor(step)));
      selectManualStep(clamped);

      if (typeof window === 'undefined') return;
      const targetEl = beatRefs.current[clamped];
      if (!targetEl) return;

      const rect = targetEl.getBoundingClientRect();
      if (rect.height === 0 || rect.width === 0 || targetEl.offsetParent === null) {
        return;
      }

      const targetCenterY = window.innerHeight * 0.45;
      const deltaY = rect.top + rect.height / 2 - targetCenterY;
      const destinationTop = Math.max(0, window.scrollY + deltaY);
      const reducedMotion = readPrefersReducedMotion();

      window.scrollTo({
        top: destinationTop,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    },
    [maxIndex, selectManualStep],
  );

  useEffect(() => {
    if (typeof window === 'undefined' || stepCount <= 0) {
      return;
    }

    let rafId = 0;

    const measure = () => {
      rafId = 0;
      const viewportHeight = window.innerHeight;
      const centers: number[] = [];

      for (let i = 0; i < stepCount; i += 1) {
        const el = beatRefs.current[i];
        if (el) {
          const rect = el.getBoundingClientRect();
          centers.push(rect.top + rect.height / 2);
        } else {
          centers.push(Number.NaN);
        }
      }

      const hasMountedBeats = centers.some((value) => Number.isFinite(value));
      let scrollStep = 0;

      if (hasMountedBeats) {
        scrollStep = computeActiveBeatFromCenters(centers, viewportHeight * 0.45);
      } else if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const sectionProgress = computeSectionProgress(rect.top, rect.height, viewportHeight);
        scrollStep = computeActiveStepFromProgress(sectionProgress, stepCount);
      }

      const resolved = resolveStepWithManualOverride(
        scrollStep,
        lastScrollStepRef.current,
        manualStepRef.current,
      );

      lastScrollStepRef.current = scrollStep;
      manualStepRef.current = resolved.manualStep;
      setActiveStep((prev) => (prev === resolved.activeStep ? prev : resolved.activeStep));
    };

    const scheduleMeasure = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [stepCount]);

  return {
    containerRef,
    setBeatRef,
    activeStep,
    selectManualStep,
    scrollToStep,
  };
}
