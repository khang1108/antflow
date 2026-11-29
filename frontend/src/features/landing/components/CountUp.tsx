import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../motion/landingMotion';

const NUMBER = /\d+(?:\.\d+)?/g;
const decimalsOf = (n: string): number => n.split('.')[1]?.length ?? 0;
const zeroed = (value: string): string => value.replace(NUMBER, (m) => (0).toFixed(decimalsOf(m)));

/**
 * Renders `value` (e.g. "−49.7%", "251/251", "96.7% → 0%") and, once `start`
 * is true, counts every number in it up from zero, keeping the surrounding
 * text and each number's decimal places intact. Screen readers get the final
 * value only.
 */
export function CountUp({ value, start, duration = 1400 }: { value: string; start: boolean; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const animate = !prefersReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || !start || !animate) return;
    const targets = [...value.matchAll(NUMBER)].map((m) => ({ n: Number(m[0]), d: decimalsOf(m[0]) }));
    let frame = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      let i = 0;
      el.textContent = value.replace(NUMBER, () => {
        const t = targets[i++];
        return t ? (t.n * eased).toFixed(t.d) : '';
      });
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [start, value, duration, animate]);

  return (
    <>
      <span ref={ref} aria-hidden="true">
        {animate && !start ? zeroed(value) : value}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}
