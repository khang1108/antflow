interface IncidentQueueMetersProps {
  summary: {
    totalRaw: number;
    cveCount: number;
    cvePct: number;
    auditCount: number;
    auditPct: number;
    runtimeCount: number;
    runtimePct: number;
    actionCount: number;
    highCritCount: number;
    resolvedCount: number;
    resolvedPct: number;
  };
}

export function IncidentQueueMeters({ summary }: IncidentQueueMetersProps) {
  const metrics = [
    { label: 'Advisories', count: summary.cveCount },
    { label: 'Audits', count: summary.auditCount },
    { label: 'Runtime Alerts', count: summary.runtimeCount },
    { label: 'Closed', count: summary.resolvedCount },
  ];

  return (
    <dl className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
      {metrics.map(({ label, count }) => (
        <div key={label} className="af-subcard flex items-center justify-between gap-3 p-3.5">
          <dt className="text-xs font-medium text-zinc-300">{label}</dt>
          <dd className="font-mono text-sm text-zinc-100 tabular-nums">{count}</dd>
        </div>
      ))}
    </dl>
  );
}
