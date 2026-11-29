import { useEffect } from 'react';
import { useReactFlow, useStore } from '@xyflow/react';

export function CampaignGraphFit({ itemCount }: { itemCount: number }) {
  const { fitView } = useReactFlow();
  const width = useStore((store) => store.width);
  const height = useStore((store) => store.height);
  useEffect(() => {
    if (width <= 0 || height <= 0) return;
    const frame = requestAnimationFrame(() => { void fitView({ padding: 0.18, maxZoom: 1 }); });
    return () => cancelAnimationFrame(frame);
  }, [fitView, width, height, itemCount]);
  return null;
}
