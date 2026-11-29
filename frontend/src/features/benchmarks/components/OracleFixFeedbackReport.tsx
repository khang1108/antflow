import { formatBenchmarkRate, type BenchmarkReport } from '../model/benchmarkReport';

export function OracleFixFeedbackReport({ report }: { report: BenchmarkReport }) {
  return <>
    <h3>B3 · Oracle soundness</h3>
    <p>False confirmations are separate from discovery precision; only supplied variant rows are compared.</p>
    {report.oracle.length === 0 ? <p>Oracle report unavailable.</p> : <table className="campaign-benchmark-table"><thead><tr><th>Protocol variant</th><th>False confirmation rate</th></tr></thead><tbody>{report.oracle.map((row, index) => <tr key={`${row.variant}:${index}`}><th>{row.variant}</th><td>{formatBenchmarkRate(row.falseConfirmation)}</td></tr>)}</tbody></table>}
    <h3>B4 · Fix quality</h3>
    {!report.fix ? <p>Fix report unavailable. No verified-fix or functional-preservation result is inferred.</p> : <><p>Verified fix: {formatBenchmarkRate(report.fix.verified)}</p><p>Held-out bypass: {formatBenchmarkRate(report.fix.heldoutBypass)}</p><p>Functional preservation: {formatBenchmarkRate(report.fix.functionalPreservation)}</p></>}
    <h3>B5 · Feedback effects</h3>
    {!report.feedback ? <p>Feedback evaluation unavailable.</p> : <><p>Before FP: {formatBenchmarkRate(report.feedback.beforeFp)}</p><p>After FP: {formatBenchmarkRate(report.feedback.afterFp)}</p><p>Conditions: {report.feedback.conditions}</p><p>Recall-preservation result: {report.feedback.comparable ? report.feedback.recallPreserved : 'Unknown — conditions incomparable; supplied result is not interpreted'}</p>{!report.feedback.comparable && <p>No before/after improvement or activation eligibility is claimed from incomparable conditions.</p>}</>}
  </>;
}
