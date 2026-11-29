import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { CountUp } from '../components/CountUp';
import { useInView } from '../motion/useInView';
import {
  formatPct,
  type BenchPoint,
  type BenchRow,
  type LandingBenchmarks,
} from '../data/landingBenchmarks';
import { BENCHMARK_REPORT_URL } from '../data/landingContent';

const AXES = [0, 25, 50, 75, 100] as const;
const DATASETS = [
  'SecBench.js · ICSE 2023',
  'CVE-Bench · ICML 2025',
  'Meta CyberSecEval v2',
  'SWE-bench Lite · ICLR 2024',
] as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const pctLeft = (v: number) => ({ left: `${v}%` });

function ConfidenceBar({ point, arm }: { point: BenchPoint; arm: 'a' | 'b' }) {
  if (point.ciLow === null || point.ciHigh === null) return null;
  return (
    <span
      className={`ci ${arm}`}
      style={{ left: `${point.ciLow}%`, width: `${Math.max(0.6, point.ciHigh - point.ciLow)}%` }}
    />
  );
}

function pLabel(row: BenchRow): string {
  if (row.p === null) return `${row.v1Count} → ${row.v2Count}`;
  return `${row.pIsBound ? 'p ' : 'p = '}${row.p}`;
}

function deltaLabel(row: BenchRow): string {
  const delta = Math.round((row.v2.value - row.v1.value) * 10) / 10;
  return `${delta > 0 ? '+' : ''}${delta} pp`;
}

function TooltipBody({ row }: { row: BenchRow }) {
  const ci = (point: BenchPoint) =>
    point.ciLow === null ? null : (
      <>
        {' '}
        <span>
          (95% CI {point.ciLow}–{point.ciHigh}%)
        </span>
      </>
    );
  return (
    <>
      <b>{row.measure}</b>
      <br />
      {row.dataset}
      <br />
      Without harness: <b>{formatPct(row.v1.value)}</b> {row.v1Count}
      {ci(row.v1)}
      <br />
      AntFlow harness: <b>{formatPct(row.v2.value)}</b> {row.v2Count}
      {ci(row.v2)}
      {row.p !== null && (
        <>
          <br />
          McNemar exact p {row.pIsBound ? '' : '= '}
          {row.p}
        </>
      )}
    </>
  );
}

export function Benchmarks({ data }: { data: LandingBenchmarks }) {
  const tipRef = useRef<HTMLDivElement>(null);
  const [tipRow, setTipRow] = useState<number | null>(null);
  const [tipVisible, setTipVisible] = useState(false);
  const [liveA, liveB] = data.caveat.liveTaskCounts;
  const [plotRef, plotIn] = useInView<HTMLDivElement>();
  const [factsRef, factsIn] = useInView<HTMLDivElement>();

  const moveTip = (index: number, e: PointerEvent<HTMLDivElement>) => {
    if (tipRow !== index) setTipRow(index);
    if (!tipVisible) setTipVisible(true);
    const tip = tipRef.current;
    if (!tip) return;
    const x = Math.min(window.innerWidth - 320, e.clientX + 16);
    const y = Math.min(window.innerHeight - tip.offsetHeight - 10, e.clientY + 16);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };

  const hoveredRow = tipRow === null ? undefined : data.rows[tipRow];

  return (
    <section className="section" id="bench">
      <div className="wrap">
        <div className="bench-head">
          <div>
            <p className="pill">Benchmarks · paired A/B</p>
            <h2 className="big bench-title">
              Tested on public <span className="silver">security datasets.</span>
            </h2>
          </div>
          <div>
            <p className="lede">
              The same tasks, prompts and step limits, run without and with the AntFlow worker
              harness (Blueprint v2). Every figure comes from{' '}
              <code className="inline-code">npm run bench:ab</code> in the repo.
            </p>
            <div className="datasets">
              {DATASETS.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="legend" aria-hidden="true">
          <span>
            <i className="k1" />
            Without harness (v1)
          </span>
          <span>
            <i className="k2" />
            AntFlow harness (v2)
          </span>
          <span>Lines show 95% confidence intervals</span>
        </div>
        <div className={plotIn ? 'bench in' : 'bench'} role="list" ref={plotRef}>
          {data.rows.map((row, i) => {
            const a = row.v1.value;
            const b = row.v2.value;
            const lo = Math.min(a, b);
            const hi = Math.max(a, b);
            return (
              <div
                className="brow"
                role="listitem"
                key={row.measure}
                style={{ '--i': i } as CSSProperties}
                onPointerMove={(e) => moveTip(i, e)}
                onPointerLeave={() => setTipVisible(false)}
              >
                <div>
                  <h3>{row.measure}</h3>
                  <small>{row.dataset}</small>
                </div>
                <div
                  className="plot"
                  aria-label={`${row.measure}: ${formatPct(a)} without the harness, ${formatPct(b)} with it`}
                >
                  {AXES.map((x) => (
                    <span className="ax" style={pctLeft(x)} key={x} />
                  ))}
                  <ConfidenceBar point={row.v1} arm="a" />
                  <ConfidenceBar point={row.v2} arm="b" />
                  <span className="link" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
                  <span className="d a" style={pctLeft(a)} />
                  <span className="d b" style={pctLeft(b)} />
                  <span className="v a" style={pctLeft(clamp(a, 4, 96))}>
                    {formatPct(a)}
                  </span>
                  <span className="v b" style={pctLeft(clamp(b, 5, 95))}>
                    {formatPct(b)}
                  </span>
                </div>
                <p className="pv">
                  <b>{deltaLabel(row)}</b>
                  {pLabel(row)}
                </p>
              </div>
            );
          })}
        </div>
        <div className="ticks" aria-hidden="true">
          <span />
          <div>
            {AXES.map((x) => (
              <span key={x}>{x}%</span>
            ))}
          </div>
          <span />
        </div>
        <details className="tbl">
          <summary>Show as a table</summary>
          <table>
            <thead>
              <tr>
                <th>Measure</th>
                <th>Dataset and sample</th>
                <th>v1</th>
                <th>v2</th>
                <th>p</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.measure}>
                  <td>{row.measure}</td>
                  <td>{row.dataset}</td>
                  <td className="n">
                    {formatPct(row.v1.value)} ({row.v1Count})
                  </td>
                  <td className="n">
                    {formatPct(row.v2.value)} ({row.v2Count})
                  </td>
                  <td className="n">{row.p ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <div className="facts" ref={factsRef}>
          {data.facts.map((fact) => (
            <div className="fact" key={fact.value}>
              <b>
                <CountUp value={fact.value} start={factsIn} />
              </b>
              <p>{fact.text}</p>
            </div>
          ))}
        </div>
        <p className="caveat">
          Live-model tracks use small samples ({liveA} and {liveB} paired tasks), so confidence
          intervals are wide and the fix-rate gain is not statistically significant (p ={' '}
          {data.caveat.fixRateP}). Docker was unavailable on the benchmark host, so sandboxed runs
          used an isolated local process instead of a{' '}
          <code className="inline-code">--network=none</code> container.{' '}
          <a href={BENCHMARK_REPORT_URL}>Read the full benchmark report</a>.
        </p>
      </div>
      <div className="tip" ref={tipRef} role="tooltip" style={{ opacity: tipVisible ? 1 : 0 }}>
        {hoveredRow && <TooltipBody row={hoveredRow} />}
      </div>
    </section>
  );
}
