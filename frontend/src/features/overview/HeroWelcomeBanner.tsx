import { Activity, Box, Radar, Shield } from 'lucide-react';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { extractFirstName, getGreetingForHour } from './telemetryFormatters';

interface HeroWelcomeBannerProps {
  displayName: string | null | undefined;
  subsystems: TelemetryDashboardResponse['subsystems'] | null;
  loading: boolean;
}

export function HeroWelcomeBanner({
  displayName,
  subsystems,
  loading,
}: HeroWelcomeBannerProps) {
  const firstName = extractFirstName(displayName);
  const greeting = getGreetingForHour(new Date().getHours());

  const gateway = subsystems?.gateway;
  const watchdog = subsystems?.watchdog;
  const anomaly = subsystems?.anomalyDetector;
  const sandbox = subsystems?.sandbox;

  const gatewayUp = Boolean(gateway && gateway.servingTargetsCount > 0);
  const watchdogUp = Boolean(watchdog?.enabled);
  const anomalyClusters = anomaly?.openClustersCount ?? 0;
  const anomalyUp = Boolean(anomaly?.enabled);
  const sandboxActive = Boolean(sandbox && sandbox.runsInWindow > 0);

  const pills = [
    {
      id: 'gateway',
      label: 'Gateway',
      value: gateway ? `${gateway.currentRps.toFixed(1)} rps` : loading ? '…' : 'Off',
      dotClass: gatewayUp ? 'bg-emerald-400' : 'bg-zinc-500',
      Icon: Shield,
    },
    {
      id: 'watchdog',
      label: 'Watchdog',
      value: watchdog
        ? watchdog.enabled
          ? `${watchdog.trackedAdvisoriesCount} adv`
          : 'Paused'
        : loading
          ? '…'
          : 'Off',
      dotClass: watchdogUp ? 'bg-emerald-400' : 'bg-zinc-500',
      Icon: Radar,
    },
    {
      id: 'anomaly',
      label: 'Anomaly',
      value: anomaly
        ? anomalyClusters > 0
          ? `${anomalyClusters} alert${anomalyClusters === 1 ? '' : 's'}`
          : anomalyUp
            ? 'Clear'
            : 'Off'
        : loading
          ? '…'
          : 'Off',
      dotClass:
        anomalyClusters > 0
          ? 'bg-amber-400'
          : anomalyUp
            ? 'bg-emerald-400'
            : 'bg-zinc-500',
      Icon: Activity,
    },
    {
      id: 'sandbox',
      label: 'Sandbox',
      value: sandbox ? `${sandbox.runsInWindow} run${sandbox.runsInWindow === 1 ? '' : 's'}` : loading ? '…' : '—',
      dotClass: sandboxActive ? 'bg-emerald-400' : 'bg-zinc-500',
      Icon: Box,
    },
  ];

  return (
    <section
      aria-label="Workspace overview banner"
      className="relative overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br from-[#16161a] via-[#111114] to-[#0c0c0e] px-6 py-6 sm:px-8 sm:py-7"
    >
      {/* Subtle neutral architectural glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-[36%] h-72 w-72 rounded-full bg-white/[0.03] blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-[18%] h-72 w-72 rounded-full bg-emerald-500/[0.04] blur-3xl"
      />

      {/* Monochrome Platinum/Zinc ribbon waves & 3D Isometric Shield Prism */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 240"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="hero-ribbon-1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#3f3f46" stopOpacity="0" />
            <stop offset="45%" stopColor="#71717a" stopOpacity="0.14" />
            <stop offset="75%" stopColor="#e4e4e7" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#3f3f46" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hero-ribbon-2" x1="15%" y1="100%" x2="95%" y2="0%">
            <stop offset="0%" stopColor="#3f3f46" stopOpacity="0" />
            <stop offset="50%" stopColor="#71717a" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#e4e4e7" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="prism-top" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f4f4f5" stopOpacity="0.7" />
            <stop offset="55%" stopColor="#e4e4e7" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#71717a" stopOpacity="0.18" />
          </linearGradient>
          <linearGradient id="prism-left" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#27272a" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#18181b" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="prism-right" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#3f3f46" stopOpacity="0.72" />
            <stop offset="65%" stopColor="#27272a" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#18181b" stopOpacity="0.45" />
          </linearGradient>
          <radialGradient id="prism-core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#34d399" stopOpacity="0.28" />
            <stop offset="45%" stopColor="#e4e4e7" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#18181b" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Sweeping monochrome platinum ribbons */}
        <path
          d="M 240 240 C 390 135, 560 190, 740 75 C 885 -18, 1020 40, 1200 10 L 1200 120 C 1020 140, 895 75, 745 165 C 580 260, 410 215, 290 240 Z"
          fill="url(#hero-ribbon-1)"
        />
        <path
          d="M 390 240 C 540 165, 680 95, 860 115 C 990 130, 1090 195, 1200 155 L 1200 240 Z"
          fill="url(#hero-ribbon-2)"
        />

        {/* Center-right Monochrome Zinc & Platinum 3D Isometric Shield Prism */}
        <svg x={620} y={118} className="hidden overflow-visible md:block">
          {/* Outer soft halo */}
          <circle cx="0" cy="0" r="102" fill="url(#prism-core-glow)" opacity="0.55" />

          {/* Back outer architectural cube */}
          <g opacity="0.58">
            <polygon
              points="0,-90 78,-45 0,0 -78,-45"
              fill="url(#prism-top)"
              stroke="#f4f4f5"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
            <polygon
              points="-78,-45 0,0 0,90 -78,45"
              fill="url(#prism-left)"
              stroke="#71717a"
              strokeOpacity="0.35"
              strokeWidth="1"
            />
            <polygon
              points="78,-45 0,0 0,90 78,45"
              fill="url(#prism-right)"
              stroke="#a1a1aa"
              strokeOpacity="0.35"
              strokeWidth="1"
            />
          </g>

          {/* Mid overlapping platinum prism */}
          <svg x={-14} y={12} className="overflow-visible">
            <polygon
              points="0,-64 56,-32 0,0 -56,-32"
              fill="url(#prism-top)"
              stroke="#f4f4f5"
              strokeOpacity="0.45"
              strokeWidth="1.1"
            />
            <polygon
              points="-56,-32 0,0 0,64 -56,32"
              fill="url(#prism-left)"
              stroke="#71717a"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <polygon
              points="56,-32 0,0 0,64 56,32"
              fill="url(#prism-right)"
              stroke="#a1a1aa"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
          </svg>

          {/* Inner faceted shield-core prism with subtle emerald core */}
          <svg x={8} y={-6} className="overflow-visible">
            <polygon
              points="0,-42 36,-21 0,0 -36,-21"
              fill="#e4e4e7"
              fillOpacity="0.5"
              stroke="#f4f4f5"
              strokeOpacity="0.8"
              strokeWidth="1.2"
            />
            <polygon
              points="-36,-21 0,0 0,42 -36,21"
              fill="#27272a"
              fillOpacity="0.88"
              stroke="#a1a1aa"
              strokeOpacity="0.55"
              strokeWidth="1"
            />
            <polygon
              points="36,-21 0,0 0,42 36,21"
              fill="#18181b"
              fillOpacity="0.9"
              stroke="#d4d4d8"
              strokeOpacity="0.6"
              strokeWidth="1"
            />
            {/* Subtle emerald security core */}
            <circle cx="0" cy="-2" r="7.5" fill="#34d399" fillOpacity="0.22" />
            <circle cx="0" cy="-2" r="3" fill="#34d399" fillOpacity="0.85" />
            {/* Specular highlight lines */}
            <line x1="0" y1="0" x2="0" y2="42" stroke="#f4f4f5" strokeOpacity="0.85" strokeWidth="1.25" />
            <line x1="0" y1="0" x2="-36" y2="-21" stroke="#f4f4f5" strokeOpacity="0.7" strokeWidth="1.1" />
            <line x1="0" y1="0" x2="36" y2="-21" stroke="#f4f4f5" strokeOpacity="0.7" strokeWidth="1.1" />
          </svg>
        </svg>
      </svg>

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
        <div className="max-w-xl space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            {greeting}, {firstName} <span aria-hidden="true">👋</span>
          </div>
          <h1 className="text-2xl leading-[1.15] font-bold tracking-tight text-zinc-100 sm:text-[1.85rem]">
            Guard every release.
            <br />
            Prove every patch.
          </h1>
          <p className="text-xs text-zinc-400 sm:text-[0.84rem]">
            Here&apos;s what&apos;s happening across your registered targets &amp; AI workforce.
          </p>
        </div>

        <div className="flex flex-col items-start gap-3.5 lg:max-w-[360px] lg:items-end">
          <div className="space-y-2 lg:text-right">
            <p className="max-w-xs text-xs leading-relaxed text-zinc-300 italic">
              &ldquo;Zero trust in verification. Human authority in production.&rdquo;
            </p>
            <div className="h-px w-10 bg-zinc-700 lg:ml-auto" />
          </div>

          <div
            aria-label="Live subsystem posture"
            className="flex flex-wrap items-center gap-2 lg:justify-end"
          >
            {pills.map(({ id, label, value, dotClass, Icon }) => (
              <div
                key={id}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#17171b]/90 px-2.5 py-1 text-[0.72rem] text-zinc-300"
              >
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                <Icon className="h-3 w-3 text-zinc-300" />
                <span className="font-medium text-zinc-300">{label}</span>
                <span className="font-mono text-zinc-100 tabular-nums">{value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
