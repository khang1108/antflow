import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useEffect } from 'react';

interface UseGraphHoverProps {
  hoverTimerRef: RefObject<number | null>;
  setHoveredL1NodeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL1EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL2NodeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL2EdgeId: Dispatch<SetStateAction<string | null>>;
}

export function useGraphHover({
  hoverTimerRef,
  setHoveredL1NodeId,
  setHoveredL1EdgeId,
  setHoveredL2NodeId,
  setHoveredL2EdgeId,
}: UseGraphHoverProps) {
  const scheduleHoverFocus = useCallback((apply: () => void) => {
    if(hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      apply();
    }, 500);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);

  const clearHoverFocus = useCallback(() => {
    if(hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredL1NodeId(null);
    setHoveredL1EdgeId(null);
    setHoveredL2NodeId(null);
    setHoveredL2EdgeId(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);

  useEffect(() => {
    return () => {
      if(hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);
  return { scheduleHoverFocus, clearHoverFocus };
}
