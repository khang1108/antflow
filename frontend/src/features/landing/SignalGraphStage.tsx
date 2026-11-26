import {
  Activity,
  ArrowRight,
  Cpu,
  Lock,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import console3dCampusImg from '../../assets/landing/console-3d-campus.png';
import consoleFleetGraphImg from '../../assets/landing/console-fleet-graph.png';
import { PIPELINE_STAGES, type PipelineTelemetryTone } from './landingData';

export interface SignalGraphStageProps {
  activeStep: number;
  onSelectStep?: (step: number) => void;
  locale?: 'en' | 'vi';
}

const TONE_STYLES: Record<PipelineTelemetryTone, string> = {
  default: 'text-[#f4f4f5]',
  orange: 'text-[#fb923c]',
  emerald: 'text-[#34d399]',
  amber: 'text-[#fbbf24]',
  cyan: 'text-[#38bdf8]',
  rose: 'text-[#fb7185]',
};

interface SignalSourceCard {
  id: string;
  label: string;
  badge: string;
  tag: string;
}

interface StageLocaleCopy {
  headerBar: string;
  tablistLabel: string;
  stepLabels: readonly string[];
  step0: {
    heading: string;
    sources: readonly SignalSourceCard[];
    convergeLabel: string;
    subjectTitle: string;
    subjectBadges: readonly string[];
  };
  step1: {
    heading: string;
    imageAlt: string;
    chips: readonly string[];
    pathLabel: string;
    pathDetail: string;
    decoyLabel: string;
    decoyDetail: string;
  };
  step2: {
    heading: string;
    imageAlt: string;
    chips: readonly string[];
    traceLabel: string;
    traceDetail: string;
    oracleLabel: string;
    oracleDetail: string;
  };
  stageMetaById: Record<
    string,
    {
      title: string;
      ownerRole: string;
      telemetryLabels: readonly string[];
    }
  >;
}

const STAGE_COPY: Record<'en' | 'vi', StageLocaleCopy> = {
  en: {
    headerBar: 'antflow / act-01 / signal-to-red-proof',
    tablistLabel: 'Act 1 signal and verification steps',
    stepLabels: ['Signal Intake', 'Security Graphify', 'Docker PoC (RED)'],
    step0: {
      heading: '3 Feeds -> ExploitSubject',
      sources: [
        {
          id: 'osv',
          label: 'OSV / CVE',
          badge: 'GHSA-49q2',
          tag: 'CVSS 8.8',
        },
        {
          id: 'audit',
          label: 'Code Audit',
          badge: 'TT-77',
          tag: '.env.sandbox',
        },
        {
          id: 'traffic',
          label: 'Shield :4330',
          badge: '14x Burst',
          tag: 'PII Masked',
        },
      ],
      convergeLabel: 'Unified Subject',
      subjectTitle: 'ExploitSubject (subj-9a2f)',
      subjectBadges: ['CWE-362', '.env.sandbox', 'Default-Deny IAM'],
    },
    step1: {
      heading: 'FleetKnowledgeGraph · 0 LLM Tokens',
      imageAlt:
        'AntFlow Fleet Knowledge Graph linking finledger-pay and minibank-mobile across HTTP and Kafka channels',
      chips: [
        'ENTRY_HTTP -> Kafka -> SINK_LEDGER',
        '2x GUARDED_BY Pruned',
        '0 LLM Tokens',
      ],
      pathLabel: 'Attack Path',
      pathDetail: 'POST /v1/mini/transfer -> transfer.saga -> debitWallet()',
      decoyLabel: 'Decoys Pruned',
      decoyDetail: 'GUARDED_BY(requireOrgScope) · /reconcile',
    },
    step2: {
      heading: '--network=none Docker PoC',
      imageAlt:
        'AntFlow 3D response floor executing isolated verification across product departments',
      chips: [
        'CONFIRMED_EXPLOITABLE',
        '--network=none · ro',
        'SHA-256 FrozenOracle',
      ],
      traceLabel: 'HEAD Exploit (RED)',
      traceDetail: '2/2 Saga Double-Debit · uid 65534',
      oracleLabel: 'FrozenImpactOracle',
      oracleDetail: 'sha256:9f4c8b1e...e21b',
    },
    stageMetaById: {
      signals: {
        title: 'Signal Intake',
        ownerRole: 'Threat Intel & Triage',
        telemetryLabels: ['Feeds', 'Scope', 'Secrets'],
      },
      graphify: {
        title: 'Security Graphify',
        ownerRole: 'Recon & Modeler',
        telemetryLabels: ['Reachable', 'Engine', 'LLM Cost'],
      },
      'red-exploit': {
        title: 'Docker PoC Proof',
        ownerRole: 'Red Team',
        telemetryLabels: ['Isolation', 'Oracle', 'Cap'],
      },
    },
  },
  vi: {
    headerBar: 'antflow / hoi-01 / tin-hieu-den-chung-minh-red',
    tablistLabel: 'Các bước tiếp nhận tín hiệu và chứng minh ở Hồi 1',
    stepLabels: ['Tín Hiệu', 'Security Graphify', 'PoC Docker (RED)'],
    step0: {
      heading: '3 Nguồn -> ExploitSubject',
      sources: [
        {
          id: 'osv',
          label: 'OSV / CVE',
          badge: 'GHSA-49q2',
          tag: 'CVSS 8.8',
        },
        {
          id: 'audit',
          label: 'Code Audit',
          badge: 'TT-77',
          tag: '.env.sandbox',
        },
        {
          id: 'traffic',
          label: 'Shield :4330',
          badge: '14x Đột Biến',
          tag: 'Ẩn PII',
        },
      ],
      convergeLabel: 'Hồ Sơ Thống Nhất',
      subjectTitle: 'ExploitSubject (subj-9a2f)',
      subjectBadges: ['CWE-362', '.env.sandbox', 'IAM Mặc Định Chặn'],
    },
    step1: {
      heading: 'FleetKnowledgeGraph · 0 Token LLM',
      imageAlt:
        'Đồ thị tri thức FleetKnowledgeGraph liên kết finledger-pay và minibank-mobile qua HTTP và Kafka',
      chips: [
        'ENTRY_HTTP -> Kafka -> SINK_LEDGER',
        'Loại 2x GUARDED_BY',
        '0 Token LLM',
      ],
      pathLabel: 'Đường Khai Thác',
      pathDetail: 'POST /v1/mini/transfer -> transfer.saga -> debitWallet()',
      decoyLabel: 'Loại Mồi Nhử',
      decoyDetail: 'GUARDED_BY(requireOrgScope) · /reconcile',
    },
    step2: {
      heading: 'PoC Docker --network=none',
      imageAlt:
        'Sàn vận hành 3D AntFlow đang chạy xác minh cô lập trên các khối sản phẩm',
      chips: [
        'CONFIRMED_EXPLOITABLE',
        '--network=none · ro',
        'Khóa SHA-256 Oracle',
      ],
      traceLabel: 'Khai Thác HEAD (RED)',
      traceDetail: '2/2 Trừ Tiền Kép · uid 65534',
      oracleLabel: 'FrozenImpactOracle',
      oracleDetail: 'sha256:9f4c8b1e...e21b',
    },
    stageMetaById: {
      signals: {
        title: 'Tiếp Nhận Tín Hiệu',
        ownerRole: 'Threat Intel & Triage',
        telemetryLabels: ['Nguồn', 'Phạm Vi', 'Bí Mật'],
      },
      graphify: {
        title: 'Security Graphify',
        ownerRole: 'Recon & Modeler',
        telemetryLabels: ['Đường Chạm', 'Bộ Quét', 'Chi Phí LLM'],
      },
      'red-exploit': {
        title: 'PoC Docker Cô Lập',
        ownerRole: 'Red Team',
        telemetryLabels: ['Cô Lập', 'Oracle', 'Giới Hạn'],
      },
    },
  },
};

export function SignalGraphStage({
  activeStep,
  onSelectStep,
  locale = 'en',
}: SignalGraphStageProps) {
  const safeStep = activeStep >= 2 ? 2 : activeStep <= 0 ? 0 : 1;
  const stage = PIPELINE_STAGES[safeStep] ?? PIPELINE_STAGES[0];
  if (!stage) return null;

  const copy = STAGE_COPY[locale];
  const localizedMeta = copy.stageMetaById[stage.id];
  const stageTitle = localizedMeta?.title ?? stage.title;
  const stageOwner = localizedMeta?.ownerRole ?? stage.ownerRole;

  return (
    <div data-ui className="landing-glass overflow-hidden rounded-3xl">
      <div className="landing-glass-bar flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[#e4e4e7]">
          <Terminal className="h-4 w-4 shrink-0" style={{ color: stage.accentHex }} />
          <span className="truncate font-mono">{copy.headerBar}</span>
        </div>

        <div
          role="tablist"
          aria-label={copy.tablistLabel}
          className="flex flex-wrap items-center gap-1.5"
        >
          {[0, 1, 2].map((stepIdx) => {
            const tabStage = PIPELINE_STAGES[stepIdx];
            const isActive = safeStep === stepIdx;
            const stepLabel = copy.stepLabels[stepIdx] ?? tabStage?.shortTitle ?? '';
            return (
              <button
                key={tabStage?.id ?? stepIdx}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectStep?.(stepIdx)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none ${
                  isActive
                    ? 'bg-[#1f1f24] text-[#fb923c]'
                    : 'bg-[#111114] text-[#a1a1aa] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#17171b] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]'
                }`}
              >
                <span className="font-mono text-[11px]">{tabStage?.code}</span>
                <span className="hidden sm:inline">{stepLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div key={stage.id} className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-lg font-semibold text-[#f4f4f5]">
              {safeStep === 0 && <Radar className="h-4 w-4 text-[#38bdf8]" />}
              {safeStep === 1 && <Cpu className="h-4 w-4 text-[#38bdf8]" />}
              {safeStep === 2 && <ShieldAlert className="h-4 w-4 text-[#fb7185]" />}
              <span>{stageTitle}</span>
            </div>
            <div className="mt-1 text-xs text-[#a1a1aa]">
              {stageOwner} | {stage.sandbox} | Bedrock {stage.tier === 'strong' ? 'Strong' : 'Fast'}
            </div>
          </div>

          <span
            className="rounded-md px-2.5 py-1 text-xs font-semibold"
            style={{
              backgroundColor: `${stage.accentHex}1f`,
              color: stage.accentHex,
            }}
          >
            {stage.verdict}
          </span>
        </div>

        {safeStep === 0 && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#111114] p-4">
              <div className="text-sm font-semibold text-[#f4f4f5]">{copy.step0.heading}</div>

              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {copy.step0.sources.map((src) => (
                  <div key={src.id} className="rounded-xl bg-[#17171b] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#f4f4f5]">{src.label}</span>
                      <Activity className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                    </div>
                    <div className="mt-1.5 font-mono text-xs font-semibold text-[#fb923c]">
                      {src.badge}
                    </div>
                    <div className="mt-2 inline-flex rounded-md bg-[#111114] px-2 py-0.5 font-mono text-[11px] text-[#a1a1aa]">
                      {src.tag}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl bg-[#111114] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#38bdf8]">
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>{copy.step0.convergeLabel}</span>
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-[#f4f4f5]">
                  {copy.step0.subjectTitle}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 sm:justify-end">
                {copy.step0.subjectBadges.map((badge) => (
                  <span
                    key={badge}
                    className="rounded-full bg-[#17171b] px-2.5 py-1 font-mono text-[11px] font-medium text-[#e4e4e7]"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {safeStep === 1 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#111114] px-4 py-3">
              <div className="text-sm font-semibold text-[#f4f4f5]">{copy.step1.heading}</div>
              <div className="flex flex-wrap gap-1.5">
                {copy.step1.chips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-full bg-[#17171b] px-2.5 py-1 font-mono text-[11px] text-[#38bdf8]"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-[#111114] p-2.5">
              <img
                src={consoleFleetGraphImg}
                alt={copy.step1.imageAlt}
                width={1440}
                height={1325}
                loading="lazy"
                decoding="async"
                className="h-52 w-full rounded-xl bg-[#09090b] object-cover sm:h-60"
              />
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-2xl bg-[#111114] p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#fb923c]">
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>{copy.step1.pathLabel}</span>
                </div>
                <p className="mt-1.5 font-mono text-xs text-[#f4f4f5]">{copy.step1.pathDetail}</p>
              </div>

              <div className="rounded-2xl bg-[#111114] p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#34d399]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{copy.step1.decoyLabel}</span>
                </div>
                <p className="mt-1.5 font-mono text-xs text-[#e4e4e7]">
                  {copy.step1.decoyDetail}
                </p>
              </div>
            </div>
          </div>
        )}

        {safeStep === 2 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#111114] px-4 py-3">
              <div className="text-sm font-semibold text-[#f4f4f5]">{copy.step2.heading}</div>
              <div className="flex flex-wrap gap-1.5">
                {copy.step2.chips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-full bg-[#17171b] px-2.5 py-1 font-mono text-[11px] text-[#fb7185]"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-[#111114] p-2.5">
              <img
                src={console3dCampusImg}
                alt={copy.step2.imageAlt}
                width={1440}
                height={900}
                loading="lazy"
                decoding="async"
                className="h-52 w-full rounded-xl bg-[#09090b] object-cover sm:h-60"
              />
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-2xl bg-[#111114] p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#fb7185]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>{copy.step2.traceLabel}</span>
                </div>
                <p className="mt-1.5 font-mono text-xs text-[#e4e4e7]">
                  {copy.step2.traceDetail}
                </p>
              </div>

              <div className="rounded-2xl bg-[#111114] p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#fb923c]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>{copy.step2.oracleLabel}</span>
                </div>
                <p className="mt-1.5 font-mono text-xs text-[#f4f4f5]">
                  {copy.step2.oracleDetail}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {stage.telemetry.map((metric, idx) => {
            const label = localizedMeta?.telemetryLabels[idx] ?? metric.label;
            return (
              <div key={metric.label} className="rounded-xl bg-[#111114] px-3.5 py-2.5">
                <div className="text-xs text-[#a1a1aa]">{label}</div>
                <div
                  className={`mt-0.5 text-xs font-semibold ${
                    TONE_STYLES[metric.tone ?? 'default']
                  }`}
                >
                  {metric.value}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
