import { useRef } from 'react';
import { Button } from '@/shared/ui/Button';

export function CampaignContextTools({ onReport, onSettings, onPlaybooks, onBenchmarks }: { onReport: () => void; onSettings: () => void; onPlaybooks: () => void; onBenchmarks: () => void }) {
  const root = useRef<HTMLDetailsElement>(null);
  const select = (action: () => void) => {
    if (root.current) root.current.open = false;
    root.current?.querySelector<HTMLElement>('summary')?.focus();
    action();
  };
  return <details ref={root} className="campaign-context-tools" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); if (root.current) root.current.open = false; root.current?.querySelector<HTMLElement>('summary')?.focus(); }
  }}><summary>Target tools</summary><div>
    <Button size="xs" variant="ghost" onClick={() => select(onReport)}>Report missed bug</Button>
    <Button size="xs" variant="ghost" onClick={() => select(onSettings)}>Target security settings</Button>
    <Button size="xs" variant="ghost" onClick={() => select(onPlaybooks)}>Playbooks & Skills</Button>
    <Button size="xs" variant="ghost" onClick={() => select(onBenchmarks)}>Benchmark reports</Button>
  </div></details>;
}
