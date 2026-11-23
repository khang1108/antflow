import { useEffect, useMemo, useState } from 'react';
import { cn } from '@/shared/lib/cn';

export interface TypingSegment {
  text: string;
  className?: string;
}

interface TypingSegmentRange {
  chars: string[];
  start: number;
  className?: string;
}

interface TypingTextProps {
  segments: TypingSegment[];
  typeMs?: number;
  deleteMs?: number;
  holdMs?: number;
  pauseMs?: number;
  className?: string;
}

function buildSegmentRanges(segments: TypingSegment[]): TypingSegmentRange[] {
  const ranges: TypingSegmentRange[] = [];
  let offset = 0;
  for (const segment of segments) {
    const chars = Array.from(segment.text);
    ranges.push({
      chars,
      start: offset,
      className: segment.className,
    });
    offset += chars.length;
  }
  return ranges;
}

export function TypingText({
  segments,
  typeMs = 95,
  deleteMs = 48,
  holdMs = 2500,
  pauseMs = 500,
  className,
}: TypingTextProps) {
  const segmentRanges = useMemo(() => buildSegmentRanges(segments), [segments]);

  const totalLength = useMemo(
    () => segmentRanges.reduce((sum, seg) => sum + seg.chars.length, 0),
    [segmentRanges],
  );

  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [visibleCount, setVisibleCount] = useState(() =>
    reducedMotion ? totalLength : 0,
  );
  const [phase, setPhase] = useState<'typing' | 'holding' | 'deleting' | 'paused'>(
    'typing',
  );

  useEffect(() => {
    if (reducedMotion || totalLength === 0) return;

    let delay = typeMs;
    if (phase === 'holding') delay = holdMs;
    else if (phase === 'deleting') delay = deleteMs;
    else if (phase === 'paused') delay = pauseMs;

    const timer = window.setTimeout(() => {
      if (phase === 'typing') {
        if (visibleCount + 1 >= totalLength) {
          setVisibleCount(totalLength);
          setPhase('holding');
        } else {
          setVisibleCount((c) => c + 1);
        }
      } else if (phase === 'holding') {
        setPhase('deleting');
      } else if (phase === 'deleting') {
        if (visibleCount - 1 <= 0) {
          setVisibleCount(0);
          setPhase('paused');
        } else {
          setVisibleCount((c) => c - 1);
        }
      } else {
        setPhase('typing');
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [reducedMotion, phase, visibleCount, totalLength, typeMs, deleteMs, holdMs, pauseMs]);

  return (
    <span aria-hidden="true" className={cn('inline-flex items-center', className)}>
      {segmentRanges.map((segment, index) => {
        const sliceCount = Math.max(
          0,
          Math.min(segment.chars.length, visibleCount - segment.start),
        );
        if (sliceCount === 0) return null;
        return (
          <span key={index} className={cn('whitespace-pre', segment.className)}>
            {segment.chars.slice(0, sliceCount).join('')}
          </span>
        );
      })}
      {!reducedMotion && (
        <span
          className="ml-0.5 inline-block h-[1.05em] w-[2px] bg-[#fb923c] motion-reduce:hidden"
          style={{
            animation: 'antflow-caret-blink 800ms steps(2, start) infinite',
          }}
        />
      )}
    </span>
  );
}
