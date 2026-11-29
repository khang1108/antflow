import { useMemo, useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { CampaignDialog } from '@/features/campaigns/components/CampaignDialog';
import { parseBenchmarkReport } from '../model/benchmarkReport';
import { DEMO_BENCHMARK_REPORT } from '../data/demoBenchmarkReport';
import { DiscoveryAdvisoryReport } from './DiscoveryAdvisoryReport';
import { OracleFixFeedbackReport } from './OracleFixFeedbackReport';
import { BenchmarkProvenance } from './BenchmarkProvenance';

export function BenchmarkReportViewer({ open, onClose, reportInput }: { open: boolean; onClose: () => void; reportInput?: unknown }) {
  const [demo, setDemo] = useState(false);
  const parsed = useMemo(() => reportInput === undefined && !demo ? null : parseBenchmarkReport(demo ? DEMO_BENCHMARK_REPORT : reportInput), [reportInput, demo]);
  const report = parsed?.report;
  return <CampaignDialog open={open} title="Benchmark reports · read-only" onClose={onClose}>
    <p>No benchmark run/job is started by opening this renderer. Reports never change operational verdicts/KPIs.</p>
    <Button size="xs" variant="secondary" onClick={() => setDemo((value) => !value)}>{demo ? 'Hide synthetic report' : 'Inspect synthetic report'}</Button>
    {!parsed ? <p role="status">Real report unavailable. No authorized report source is connected.</p> : !report ? <p role="alert">{parsed.error}</p> : <>
      <h3>{report.mode === 'demo' ? 'DEMO · NOT BENCHMARK EVIDENCE' : 'Recorded report (server authorization still required)'}</h3><p>{report.id} · {report.suiteId}</p><p>{report.limitation}</p>
      <DiscoveryAdvisoryReport report={report} />
      <OracleFixFeedbackReport report={report} />
      <BenchmarkProvenance report={report} />
    </>}
  </CampaignDialog>;
}
