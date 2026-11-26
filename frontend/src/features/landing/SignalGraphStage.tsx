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
  detail: string;
}

interface StageLocaleCopy {
  headerBar: string;
  tablistLabel: string;
  stepLabels: readonly string[];
  step0: {
    heading: string;
    subtitle: string;
    sources: readonly SignalSourceCard[];
    convergeLabel: string;
    subjectTitle: string;
    subjectMeta: string;
    subjectBadges: readonly string[];
  };
  step1: {
    heading: string;
    subtitle: string;
    imageAlt: string;
    imageCaption: string;
    pathLabel: string;
    pathDetail: string;
    decoyLabel: string;
    decoyDetail: string;
  };
  step2: {
    heading: string;
    subtitle: string;
    imageAlt: string;
    imageCaption: string;
    traceLabel: string;
    traceDetail: string;
    oracleLabel: string;
    oracleDetail: string;
  };
  traceTitle: string;
  eventsSuffix: string;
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
      heading: '3 Signal Sources Converge into ExploitSubject',
      subtitle:
        'Every advisory, scheduled or diff audit, and Gateway traffic anomaly normalizes into one strict org-scoped ExploitSubject.',
      sources: [
        {
          id: 'osv',
          label: 'OSV / CVE Watchdog',
          badge: 'GHSA-49q2-7m8x',
          detail: 'Matched dependency digest in finledger-pay (CVSS 8.8)',
        },
        {
          id: 'audit',
          label: 'Diff / Scheduled Audit',
          badge: 'full_service (TT-77)',
          detail: 'Bound antflow.target.json + synthetic .env.sandbox',
        },
        {
          id: 'traffic',
          label: 'Shield :4330 Cluster',
          badge: '14 concurrent hits',
          detail: 'Redacted POST /v1/transfers burst clustered for triage',
        },
      ],
      convergeLabel: 'Normalized Intake Artifact',
      subjectTitle: 'ExploitSubject (subj-9a2f)',
      subjectMeta: 'Target: finledger-pay | Scope: org-isolated | Default-deny IAM armed',
      subjectBadges: ['CWE-362 Saga Race', '0 real secrets exposed', 'WorkSession queued'],
    },
    step1: {
      heading: 'Security Graphify & FleetKnowledgeGraph (0 LLM Tokens)',
      subtitle:
        'Deterministic TS and Python AST extraction traces cross-repo call paths and prunes guarded decoys before any model runs.',
      imageAlt:
        'AntFlow Fleet Knowledge Graph linking finledger-pay and minibank-mobile across HTTP and Kafka channels',
      imageCaption: 'FleetKnowledgeGraph across HTTP and Kafka channels (0 LLM tokens)',
      pathLabel: 'Reachable Attack Path',
      pathDetail: 'ENTRY_HTTP (POST /v1/mini/transfer) -> Kafka (transfer.saga) -> SINK_LEDGER (debitWallet)',
      decoyLabel: 'False-Positive Decoy Pruned',
      decoyDetail: 'GUARDED_BY(requireOrgScope) on POST /v1/internal/reconcile eliminated 2 decoys',
    },
    step2: {
      heading: 'Hardened --network=none Docker PoC Proof',
      subtitle:
        'Red Team executes the full app inside an offline container and locks the immutable FrozenImpactOracle SHA-256 baseline.',
      imageAlt:
        'AntFlow 3D response floor executing isolated verification across product departments',
      imageCaption: 'Red Team verified exploit inside hardened --network=none sandbox',
      traceLabel: 'CONFIRMED_EXPLOITABLE (RED)',
      traceDetail: '2/2 concurrent saga debit race reproduced on HEAD (--cap-drop=ALL, read-only, uid 65534)',
      oracleLabel: 'FrozenImpactOracle SHA-256 Lock',
      oracleDetail: 'sha256:9f4c8b1e...e21b locked before Blue touches any worktree',
    },
    traceTitle: 'Execution Trace',
    eventsSuffix: 'events',
    stageMetaById: {
      signals: {
        title: 'Signal Intake & Correlation',
        ownerRole: 'Threat Intel & Triage',
        telemetryLabels: ['Signal Sources', 'Audit Scope', 'Secrets'],
      },
      graphify: {
        title: 'Native Security Graphify',
        ownerRole: 'Recon & Threat Modeler',
        telemetryLabels: ['Reachable', 'Engine', 'LLM Cost'],
      },
      'red-exploit': {
        title: 'Isolated Docker Exploit Proof',
        ownerRole: 'Red Team Operator',
        telemetryLabels: ['Isolation', 'Oracle State', 'Container Cap'],
      },
    },
  },
  vi: {
    headerBar: 'antflow / hoi-01 / tin-hieu-den-chung-minh-red',
    tablistLabel: 'Các bước tiếp nhận tín hiệu và chứng minh ở Hồi 1',
    stepLabels: ['Tiếp Nhận Tín Hiệu', 'Security Graphify', 'PoC Docker (RED)'],
    step0: {
      heading: '3 Nguồn Tín Hiệu Hội Tụ Thành ExploitSubject',
      subtitle:
        'Cảnh báo CVE/OSV, kiểm toán theo lịch hoặc diff PR, và cụm lưu lượng Shield :4330 được chuẩn hóa thành một ExploitSubject cô lập theo org.',
      sources: [
        {
          id: 'osv',
          label: 'OSV / CVE Watchdog',
          badge: 'GHSA-49q2-7m8x',
          detail: 'Khớp gói phụ thuộc trên finledger-pay (CVSS 8.8)',
        },
        {
          id: 'audit',
          label: 'Kiểm Toán Diff / Định Kỳ',
          badge: 'full_service (TT-77)',
          detail: 'Gắn antflow.target.json + biến giả lập .env.sandbox',
        },
        {
          id: 'traffic',
          label: 'Cụm Lưu Lượng Shield :4330',
          badge: '14 yêu cầu đồng thời',
          detail: 'Gom cụm truy vấn bất thường POST /v1/transfers đã che PII',
        },
      ],
      convergeLabel: 'Hồ Sơ Đầu Vào Hợp Nhất',
      subjectTitle: 'ExploitSubject (subj-9a2f)',
      subjectMeta: 'Mục tiêu: finledger-pay | Phạm vi: cô lập org | IAM mặc định từ chối',
      subjectBadges: ['CWE-362 Saga Race', 'Không lộ bí mật thật', 'Đã mở WorkSession'],
    },
    step1: {
      heading: 'Security Graphify & FleetKnowledgeGraph (0 Token LLM)',
      subtitle:
        'Trích xuất AST TypeScript và Python tất định vẽ đường gọi liên repo và loại bỏ mồi nhử có guard trước khi gọi mô hình.',
      imageAlt:
        'Đồ thị tri thức FleetKnowledgeGraph liên kết finledger-pay và minibank-mobile qua HTTP và Kafka',
      imageCaption: 'FleetKnowledgeGraph liên kết kênh HTTP và Kafka (0 token LLM)',
      pathLabel: 'Đường Tấn Công Chạm Tới Sink',
      pathDetail: 'ENTRY_HTTP (POST /v1/mini/transfer) -> Kafka (transfer.saga) -> SINK_LEDGER (debitWallet)',
      decoyLabel: 'Mồi Nhử Đã Được Loại Bỏ',
      decoyDetail: 'GUARDED_BY(requireOrgScope) trên POST /v1/internal/reconcile loại bỏ 2 cảnh báo giả',
    },
    step2: {
      heading: 'Chứng Minh PoC Trong Docker --network=none',
      subtitle:
        'Red Team chạy toàn bộ ứng dụng trong container ngoại tuyến và khóa dấu vân tay SHA-256 FrozenImpactOracle bất biến.',
      imageAlt:
        'Sàn vận hành 3D AntFlow đang chạy xác minh cô lập trên các khối sản phẩm',
      imageCaption: 'Red Team tái hiện thành công lỗ hổng trong sandbox --network=none',
      traceLabel: 'CONFIRMED_EXPLOITABLE (RED)',
      traceDetail: 'Tái hiện 2/2 giao dịch saga trừ tiền kép trên HEAD (--cap-drop=ALL, read-only, uid 65534)',
      oracleLabel: 'Khóa SHA-256 FrozenImpactOracle',
      oracleDetail: 'sha256:9f4c8b1e...e21b khóa cứng trước khi Blue sửa bất kỳ dòng mã nào',
    },
    traceTitle: 'Nhật Ký Thực Thi',
    eventsSuffix: 'sự kiện',
    stageMetaById: {
      signals: {
        title: 'Tiếp Nhận & Đối Chiếu Tín Hiệu',
        ownerRole: 'Threat Intel & Triage',
        telemetryLabels: ['Nguồn Tín Hiệu', 'Phạm Vi Kiểm Toán', 'Bí Mật'],
      },
      graphify: {
        title: 'Native Security Graphify',
        ownerRole: 'Recon & Threat Modeler',
        telemetryLabels: ['Đường Khả Dụng', 'Bộ Phân Tích', 'Chi Phí LLM'],
      },
      'red-exploit': {
        title: 'Chứng Minh Khai Thác Docker Cô Lập',
        ownerRole: 'Red Team Operator',
        telemetryLabels: ['Cô Lập', 'Trạng Thái Oracle', 'Giới Hạn Container'],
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
              <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">{copy.step0.subtitle}</p>

              <div className="mt-3.5 grid gap-2.5 sm:grid-cols-3">
                {copy.step0.sources.map((src) => (
                  <div key={src.id} className="rounded-xl bg-[#17171b] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#f4f4f5]">{src.label}</span>
                      <Activity className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                    </div>
                    <div className="mt-1 font-mono text-[11px] font-medium text-[#fb923c]">
                      {src.badge}
                    </div>
                    <p className="mt-1 text-xs leading-snug text-[#a1a1aa]">{src.detail}</p>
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
                <div className="mt-1 text-sm font-bold text-[#f4f4f5]">
                  {copy.step0.subjectTitle}
                </div>
                <div className="mt-0.5 text-xs text-[#a1a1aa]">{copy.step0.subjectMeta}</div>
              </div>
              <div className="flex flex-wrap gap-1.5 sm:justify-end">
                {copy.step0.subjectBadges.map((badge) => (
                  <span
                    key={badge}
                    className="rounded-full bg-[#17171b] px-2.5 py-1 text-[11px] font-medium text-[#e4e4e7]"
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
            <div className="rounded-2xl bg-[#111114] p-4">
              <div className="text-sm font-semibold text-[#f4f4f5]">{copy.step1.heading}</div>
              <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">{copy.step1.subtitle}</p>
            </div>

            <div className="grid gap-3 lg:grid-cols-12">
              <figure className="rounded-2xl bg-[#111114] p-2.5 lg:col-span-6">
                <img
                  src={consoleFleetGraphImg}
                  alt={copy.step1.imageAlt}
                  width={1440}
                  height={1325}
                  loading="lazy"
                  decoding="async"
                  className="h-44 w-full rounded-xl bg-[#09090b] object-cover"
                />
                <figcaption className="mt-2 px-1 text-xs text-[#a1a1aa]">
                  {copy.step1.imageCaption}
                </figcaption>
              </figure>

              <div className="flex flex-col justify-between gap-2.5 lg:col-span-6">
                <div className="rounded-2xl bg-[#111114] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#fb923c]">
                    <ArrowRight className="h-3.5 w-3.5" />
                    <span>{copy.step1.pathLabel}</span>
                  </div>
                  <p className="mt-1.5 font-mono text-xs leading-relaxed text-[#f4f4f5]">
                    {copy.step1.pathDetail}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#111114] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#34d399]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{copy.step1.decoyLabel}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#e4e4e7]">
                    {copy.step1.decoyDetail}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {safeStep === 2 && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#111114] p-4">
              <div className="text-sm font-semibold text-[#f4f4f5]">{copy.step2.heading}</div>
              <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">{copy.step2.subtitle}</p>
            </div>

            <div className="grid gap-3 lg:grid-cols-12">
              <figure className="rounded-2xl bg-[#111114] p-2.5 lg:col-span-6">
                <img
                  src={console3dCampusImg}
                  alt={copy.step2.imageAlt}
                  width={1440}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  className="h-44 w-full rounded-xl bg-[#09090b] object-cover"
                />
                <figcaption className="mt-2 px-1 text-xs text-[#a1a1aa]">
                  {copy.step2.imageCaption}
                </figcaption>
              </figure>

              <div className="flex flex-col justify-between gap-2.5 lg:col-span-6">
                <div className="rounded-2xl bg-[#111114] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#fb7185]">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>{copy.step2.traceLabel}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#e4e4e7]">
                    {copy.step2.traceDetail}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#111114] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#fb923c]">
                    <Lock className="h-3.5 w-3.5" />
                    <span>{copy.step2.oracleLabel}</span>
                  </div>
                  <p className="mt-1.5 font-mono text-xs leading-relaxed text-[#f4f4f5]">
                    {copy.step2.oracleDetail}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl bg-[#09090b] p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs text-[#a1a1aa]">
            <span>{copy.traceTitle}</span>
            <span className="tabular-nums">
              {stage.logs.length} {copy.eventsSuffix}
            </span>
          </div>
          <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[#e4e4e7]">
            <code>
              {stage.logs
                .map((line) => `${line.time}  [${line.tag}]  ${line.message}`)
                .join('\n')}
            </code>
          </pre>
        </div>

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
