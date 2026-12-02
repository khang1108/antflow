
export const SAMPLE_OSV_JSON = JSON.stringify(
  {
    id: 'GHSA-jf85-cpcp-j695',
    aliases: ['CVE-2019-10744'],
    summary: 'Prototype Pollution in lodash',
    published: '2019-07-10T19:45:23Z',
    database_specific: { severity: 'CRITICAL' },
    affected: [
      {
        package: { name: 'lodash', ecosystem: 'npm' },
        ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.12' }] }],
      },
    ],
  },
  null,
  2,
);

export const QUICK_ADVISORY_SAMPLES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'GHSA-jf85-cpcp-j695', label: 'GHSA-jf85-cpcp-j695 · lodash' },
  { id: 'GHSA-35jh-r3h4-6jhm', label: 'GHSA-35jh-r3h4-6jhm · lodash' },
  { id: 'CVE-2024-29041', label: 'CVE-2024-29041 · express' },
];

export const TEXTAREA_CLASS =
  'w-full rounded-2xl border border-[var(--border-input)] bg-[var(--bg-input)] p-3.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400';

export type SignalSourcesTab = 'watchdog' | 'advisories' | 'runtime';

export const SIGNAL_TABS: ReadonlyArray<{ id: SignalSourcesTab; label: string }> = [
  { id: 'watchdog', label: 'Watchdog & Coverage' },
  { id: 'advisories', label: 'Advisories & VEX' },
  { id: 'runtime', label: 'Gateway & Audits' },
];
