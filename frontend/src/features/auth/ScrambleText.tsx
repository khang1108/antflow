import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+';
const TOTAL_STEPS = 5;
const STEP_MS = 35;

interface ScrambleTextProps {
  text: string;
  className?: string;
}

export function ScrambleText({ text, className }: ScrambleTextProps) {
  const chars = Array.from(text);
  const [displayChars, setDisplayChars] = useState<string[]>(chars);
  const [renderedText, setRenderedText] = useState(text);
  // Per-glyph widths captured on first hover, so scrambling never reflows the line.
  const [lockedWidths, setLockedWidths] = useState<ReadonlyMap<number, number>>(() => new Map());
  const rafMapRef = useRef<Map<number, number>>(new Map());

  // Reset the scrambled glyphs when the text prop changes (state adjusted during render).
  if (renderedText !== text) {
    setRenderedText(text);
    setDisplayChars(chars);
  }

  useEffect(() => {
    const map = rafMapRef.current;
    return () => {
      for (const id of map.values()) {
        cancelAnimationFrame(id);
      }
      map.clear();
    };
  }, []);

  const handleCharEnter = useCallback(
    (index: number, originalChar: string, target: HTMLSpanElement, pointerType: string) => {
      if (originalChar === ' ' || pointerType === 'touch') return;
      if (
        typeof window !== 'undefined' &&
        (window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
          !window.matchMedia('(hover: hover) and (pointer: fine)').matches)
      ) {
        return;
      }

      const measured = target.getBoundingClientRect().width;
      setLockedWidths((prev) => {
        if (prev.has(index) || measured <= 0) return prev;
        return new Map(prev).set(index, measured);
      });

      const existingRaf = rafMapRef.current.get(index);
      if (existingRaf !== undefined) {
        cancelAnimationFrame(existingRaf);
      }

      const startTime = performance.now();
      let lastStep = -1;

      const tick = (now: number) => {
        const step = Math.floor((now - startTime) / STEP_MS);
        if (step >= TOTAL_STEPS) {
          setDisplayChars((prev) => {
            if (prev[index] === originalChar) return prev;
            const next = [...prev];
            next[index] = originalChar;
            return next;
          });
          rafMapRef.current.delete(index);
          return;
        }

        if (step !== lastStep) {
          lastStep = step;
          const randomGlyph = GLYPHS[Math.floor(Math.random() * GLYPHS.length)] ?? originalChar;
          setDisplayChars((prev) => {
            const next = [...prev];
            next[index] = randomGlyph;
            return next;
          });
        }

        const nextId = requestAnimationFrame(tick);
        rafMapRef.current.set(index, nextId);
      };

      const rafId = requestAnimationFrame(tick);
      rafMapRef.current.set(index, rafId);
    },
    [],
  );

  return (
    <span aria-label={text} className={cn('inline-block', className)}>
      {chars.map((char, index) => {
        if (char === ' ') {
          return (
            <span key={index} aria-hidden="true" className="inline-block w-[0.28em]">
              &nbsp;
            </span>
          );
        }

        const lockedWidth = lockedWidths.get(index);
        const shown = displayChars[index] ?? char;

        return (
          <span
            key={index}
            aria-hidden="true"
            onPointerEnter={(e) =>
              handleCharEnter(index, char, e.currentTarget, e.pointerType)
            }
            style={lockedWidth ? { width: `${lockedWidth}px` } : undefined}
            className="inline-block cursor-default text-center tabular-nums"
          >
            {shown}
          </span>
        );
      })}
    </span>
  );
}
