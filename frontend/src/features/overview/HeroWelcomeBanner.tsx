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
      dotClass: gatewayUp ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]' : 'bg-zinc-500',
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
      dotClass: watchdogUp ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.75)]' : 'bg-zinc-500',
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
          ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]'
          : anomalyUp
            ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
            : 'bg-zinc-500',
      Icon: Activity,
    },
    {
      id: 'sandbox',
      label: 'Sandbox',
      value: sandbox ? `${sandbox.runsInWindow} run${sandbox.runsInWindow === 1 ? '' : 's'}` : loading ? '…' : '—',
      dotClass: sandboxActive ? 'bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.75)]' : 'bg-zinc-500',
      Icon: Box,
    },
  ];

  return (
    <section
      aria-label="Workspace overview banner"
      className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#101326] via-[#171a36] to-[#111320] px-6 py-6 shadow-[0_24px_60px_-24px_rgba(79,70,229,0.35)] sm:px-8 sm:py-7"
    >
      {/* Ambient radial glows matching reference */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-[36%] h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 right-[18%] h-72 w-72 rounded-full bg-violet-500/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-4 right-[28%] h-44 w-44 rounded-full bg-cyan-400/15 blur-3xl"
      />

      {/* Flowing translucent ribbon waves & 3D Isometric Shield Prism */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1200 240"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="hero-ribbon-1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0" />
            <stop offset="45%" stopColor="#818cf8" stopOpacity="0.16" />
            <stop offset="75%" stopColor="#c4b5fd" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hero-ribbon-2" x1="15%" y1="100%" x2="95%" y2="0%">
            <stop offset="0%" stopColor="#4f46e5" stopOpacity="0" />
            <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="prism-top" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e0e7ff" stopOpacity="0.88" />
            <stop offset="55%" stopColor="#a5b4fc" stopOpacity="0.58" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.38" />
          </linearGradient>
          <linearGradient id="prism-left" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#818cf8" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#4338ca" stopOpacity="0.35" />
          </linearGradient>
          <linearGradient id="prism-right" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#c4b5fd" stopOpacity="0.65" />
            <stop offset="55%" stopColor="#7c3aed" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.35" />
          </linearGradient>
          <radialGradient id="prism-core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="40%" stopColor="#a5b4fc" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Sweeping translucent ribbons */}
        <path
          d="M 240 240 C 390 135, 560 190, 740 75 C 885 -18, 1020 40, 1200 10 L 1200 120 C 1020 140, 895 75, 745 165 C 580 260, 410 215, 290 240 Z"
          fill="url(#hero-ribbon-1)"
        />
        <path
          d="M 390 240 C 540 165, 680 95, 860 115 C 990 130, 1090 195, 1200 155 L 1200 240 Z"
          fill="url(#hero-ribbon-2)"
        />

        {/* Center-right multi-faceted glowing 3D Isometric Shield Prism */}
        <g transform="translate(620, 118)" className="hidden md:block">
          {/* Outer soft halo */}
          <circle cx="0" cy="0" r="102" fill="url(#prism-core-glow)" opacity="0.48" />

          {/* Back outer translucent wireframe cube */}
          <g opacity="0.55">
            <polygon
              points="0,-90 78,-45 0,0 -78,-45"
              fill="url(#prism-top)"
              stroke="#e0e7ff"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <polygon
              points="-78,-45 0,0 0,90 -78,45"
              fill="url(#prism-left)"
              stroke="#c7d2fe"
              strokeOpacity="0.35"
              strokeWidth="1"
            />
            <polygon
              points="78,-45 0,0 0,90 78,45"
              fill="url(#prism-right)"
              stroke="#e9d5ff"
              strokeOpacity="0.4"
              strokeWidth="1"
            />
          </g>

          {/* Mid overlapping crystal layer */}
          <g transform="translate(-14, 12)">
            <polygon
              points="0,-64 56,-32 0,0 -56,-32"
              fill="url(#prism-top)"
              stroke="#ffffff"
              strokeOpacity="0.55"
              strokeWidth="1.1"
            />
            <polygon
              points="-56,-32 0,0 0,64 -56,32"
              fill="url(#prism-left)"
              stroke="#a5b4fc"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
            <polygon
              points="56,-32 0,0 0,64 56,32"
              fill="url(#prism-right)"
              stroke="#ddd6fe"
              strokeOpacity="0.45"
              strokeWidth="1"
            />
          </g>

          {/* Inner bright faceted shield-core prism */}
          <g transform="translate(8, -6)">
            <polygon
              points="0,-42 36,-21 0,0 -36,-21"
              fill="#e0e7ff"
              fillOpacity="0.72"
              stroke="#ffffff"
              strokeOpacity="0.85"
              strokeWidth="1.2"
            />
            <polygon
              points="-36,-21 0,0 0,42 -36,21"
              fill="#818cf8"
              fillOpacity="0.58"
              stroke="#e0e7ff"
              strokeOpacity="0.6"
              strokeWidth="1"
            />
            <polygon
              points="36,-21 0,0 0,42 36,21"
              fill="#c4b5fd"
              fillOpacity="0.62"
              stroke="#f5f3ff"
              strokeOpacity="0.65"
              strokeWidth="1"
            />
            {/* Specular highlight lines */}
            <line x1="0" y1="0" x2="0" y2="42" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1.25" />
            <line x1="0" y1="0" x2="-36" y2="-21" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.1" />
            <line x1="0" y1="0" x2="36" y2="-21" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.1" />
          </g>
        </g>
      </svg>

      {/* Foreground Content */}
      <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
        <div className="max-w-xl space-y-2">
          <div className="text-xs font-medium text-indigo-200/80">
            {greeting}, {firstName} <span aria-hidden="true">👋</span>
          </div>
          <h1 className="text-2xl leading-[1.15] font-bold tracking-tight text-white sm:text-[1.85rem]">
            Guard every release.
            <br />
            Prove every patch.
          </h1>
          <p className="text-xs text-slate-300/80 sm:text-[0.84rem]">
            Here&apos;s what&apos;s happening across your registered targets &amp; AI workforce.
          </p>
        </div>

        <div className="flex flex-col items-start gap-3.5 lg:max-w-[360px] lg:items-end">
          <div className="space-y-2 lg:text-right">
            <p className="max-w-xs text-xs leading-relaxed text-slate-200/85 italic">
              &ldquo;Zero trust in verification. Human authority in production.&rdquo;
            </p>
            <div className="h-px w-10 bg-white/25 lg:ml-auto" />
          </div>

          <div
            aria-label="Live subsystem posture"
            className="flex flex-wrap items-center gap-2 lg:justify-end"
          >
            {pills.map(({ id, label, value, dotClass, Icon }) => (
              <div
                key={id}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0d1020]/70 px-2.5 py-1 text-[0.72rem] text-slate-200 backdrop-blur-md"
              >
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                <Icon className="h-3 w-3 text-indigo-300/85" />
                <span className="font-medium text-slate-300">{label}</span>
                <span className="font-mono text-white/90 tabular-nums">{value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
