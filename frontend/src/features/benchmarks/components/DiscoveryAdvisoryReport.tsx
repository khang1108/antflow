import { formatBenchmarkRate, type BenchmarkReport } from '../model/benchmarkReport';
const STATES = ['not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable'] as const;
export function DiscoveryAdvisoryReport({ report }: { report: BenchmarkReport }) {
  return <>
    <h3>B1 · Discovery recall / precision</h3>
    {report.discovery.length === 0 ? <p>Discovery measurements unavailable; no passing/complete-coverage conclusion.</p> : <table className="campaign-benchmark-table"><thead><tr><th>Target / tier</th><th>Recall</th><th>Precision</th></tr></thead><tbody>{report.discovery.map((row, index) => <tr key={`${row.target}:${row.tier}:${index}`}><th>{row.target} / {row.tier}</th><td>{formatBenchmarkRate(row.recall)}</td><td>{formatBenchmarkRate(row.precision)}</td></tr>)}</tbody></table>}
    <h3>B2 · Advisory four-state confusion</h3>
    <p>Rows are actual labels; columns are recorded predictions. Missing cells are unknown, never zero. Missed exploitable is reported separately.</p>
    {!report.advisory ? <p>Advisory report unavailable.</p> : <><div className="campaign-benchmark-scroll"><table className="campaign-benchmark-table"><thead><tr><th>Actual / predicted</th>{STATES.map((state) => <th key={state}>{state}</th>)}</tr></thead><tbody>{STATES.map((actual) => <tr key={actual}><th>{actual}</th>{STATES.map((predicted) => <td key={predicted}>{report.advisory?.confusion.find((cell) => cell.actual === actual && cell.predicted === predicted)?.count ?? 'Unknown'}</td>)}</tr>)}</tbody></table></div><p>Missed exploitable: {formatBenchmarkRate(report.advisory.missedExploitable)}</p></>}
  </>;
}
