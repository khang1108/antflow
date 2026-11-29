import type { BenchmarkRate, BenchmarkReport } from '../model/benchmarkReport';

export function benchmarkProtocolLimitations(report: BenchmarkReport): string[] {
  return [
    ...(report.mode === 'demo' ? ['Demo report is not official evaluation evidence.'] : []),
    ...(report.runs === null || report.runs < 3 ? ['Protocol requires at least three runs; condition not supplied/met.'] : []),
    ...(new Set(report.providers).size < 2 ? ['Protocol requires at least two providers; condition not supplied/met.'] : []),
    ...(!report.answerKeyHash || !report.commit || !report.model || !report.budget ? ['Answer-key hash/commit/model/budget provenance incomplete.'] : []),
    ...(report.split === 'unknown' ? ['Development/test split unknown.'] : []),
    ...(!report.providerConditions ? ['Provider comparison conditions unavailable.'] : []),
    ...(report.costUsd === null || report.durationMs === null ? ['Cost/time measurements incomplete; no efficiency claim.'] : []),
  ];
}
export function BenchmarkProvenance({ report }: { report: BenchmarkReport }) {
  const rates: { label: string; rate: BenchmarkRate }[] = [
    ...report.discovery.flatMap((row) => [{ label: `${row.target}/${row.tier} recall`, rate: row.recall }, { label: `${row.target}/${row.tier} precision`, rate: row.precision }]),
    ...(report.advisory ? [{ label: 'Missed exploitable', rate: report.advisory.missedExploitable }] : []),
    ...report.oracle.map((row) => ({ label: `${row.variant} false confirmation`, rate: row.falseConfirmation })),
    ...(report.fix ? [{ label: 'Verified fix', rate: report.fix.verified }, { label: 'Held-out bypass', rate: report.fix.heldoutBypass }, { label: 'Functional preservation', rate: report.fix.functionalPreservation }] : []),
    ...(report.feedback ? [{ label: 'Before FP', rate: report.feedback.beforeFp }, { label: 'After FP', rate: report.feedback.afterFp }] : []),
  ];
  const limitations = benchmarkProtocolLimitations(report);
  return <section aria-label="Report provenance and protocol limitations"><h3>Report provenance</h3>
    <dl className="campaign-evidence-meta">{Object.entries({ report: report.id, suite: report.suiteId, answerKeyHash: report.answerKeyHash, commit: report.commit, model: report.model, budget: report.budget, split: report.split, runs: report.runs, providers: report.providers.join(', ') || null, conditions: report.providerConditions, costUsd: report.costUsd, durationMs: report.durationMs }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value ?? 'Unavailable'}</dd></div>)}</dl>
    <h4>Protocol limitations</h4>{limitations.length ? <ul>{limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul> : <p>Supplied protocol fields meet the display requirements; this is not independent attestation or evidence of statistical significance.</p>}
    <h4>Supplied Wilson 95% confidence intervals</h4><p>No interval is computed or guessed by the frontend. Missing intervals and denominators remain unavailable.</p>
    {rates.map((row, index) => <p key={`${row.label}:${index}`}>{row.label}: {row.rate.denominator !== null && row.rate.wilson95 ? `${row.rate.wilson95[0]}–${row.rate.wilson95[1]} (proportions)` : 'Unavailable'}</p>)}
    <p>Naive/v1/v2/ablation rows only compare supplied observations under documented provider/model/budget/split conditions. No significance or generalization is inferred from visual differences; fixture results never become official headline evidence.</p>
  </section>;
}
