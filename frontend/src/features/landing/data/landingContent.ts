/** Static copy and links for the public landing page (ported from the reference page). */

export const REPO_URL = 'https://github.com/khang1108/digital-workers-studio';
export const repoDoc = (path: string): string => `${REPO_URL}/blob/main/${path}`;
export const BENCHMARK_REPORT_URL = repoDoc('docs/benchmarks/agent-harness-v2/BENCHMARK_REPORT.md');

/** Resolves a file under public/landing/ against the app's base URL. */
export const landingAsset = (path: string): string =>
  `${import.meta.env.BASE_URL}landing/${path}`;

export const HERO_VIDEO_SRC = landingAsset('video/hero.mp4');
export const MARK_SRC = landingAsset('img/mark.png');

export const NAV_LINKS: readonly { href: string; label: string }[] = [
  { href: '#product', label: 'Product' },
  { href: '#how', label: 'How it works' },
  { href: '#meet', label: 'Incident' },
  { href: '#sign', label: 'Approve' },
];

/** A sample of the shipped markdown agents, by team (red, blue, arbiter, intel). */
export const CORE_ROLES: readonly string[] = [
  'red-lead',
  'surface-mapper',
  'authz-prober',
  'exploit-author',
  'arbiter-judge',
  'root-cause-analyst',
  'patch-author',
  'regression-writer',
  'threat-intel-digest',
  'anomaly-triage',
];

export interface HowItWorksCell {
  label: string;
  title: string;
  body: string;
}

export const HOW_IT_WORKS_CELLS: readonly HowItWorksCell[] = [
  { label: 'Signal', title: 'Three sources, one queue', body: 'OSV advisories against your lockfiles, scheduled code audits, and runtime anomalies from the Shield Gateway.' },
  { label: 'Proof', title: 'Exploited, or it did not happen', body: 'Red writes an exploit; the Arbiter runs it in a Docker sandbox with no network until the oracle flips.' },
  { label: 'Adversarial', title: 'Red against Blue', body: 'Blue patches in its own worktree, Red attacks with variants, and seven deterministic gates score the result.' },
  { label: 'Containment', title: 'Blocks you approve', body: 'A rule with its false-positive rate on 500 real requests. Armed by a person, gone after seven days.' },
  { label: 'Canary', title: 'Staged before it ships', body: '5% to 25% to 50% to 100% on staging replicas, with automatic rollback in under five seconds.' },
  { label: 'Hand-off', title: 'Draft PR, full record', body: 'A GitHub draft PR with the trust report attached. Merge and deploy stay with your engineers.' },
];

/** Animation clip names baked into DWS_Ant_Tall_MultiJoint.glb. */
export type AntClip = 'Idle' | 'Wave' | 'Error' | 'Thinking' | 'Working' | 'NeedsApproval' | 'Celebrate';

export interface MascotBeat {
  clip: AntClip;
  /** Status colour for the timeline fill, log highlight and stage light. */
  color: string;
  tag: string;
  who: string;
  title: string;
  body: string;
  log: { before: string; bold: string; after: string };
}

export const MASCOT_BEATS: readonly MascotBeat[] = [
  { clip: 'Wave', color: '#a1a1aa', tag: 'On shift', who: 'threat-intel-digest · Intel team', title: 'Hi. I’m one of the team.', body: 'Every AntFlow agent is a markdown file: what it does, which tools it may use, and nothing more. This one reads security advisories all night.', log: { before: 'status · ', bold: 'on shift', after: '' } },
  { clip: 'Error', color: '#fb7185', tag: 'Signal', who: '02:14 · svc-payments', title: 'Something doesn’t add up.', body: 'A new OSV advisory matches a package in the svc-payments lockfile. An incident opens and the response team is paged.', log: { before: 'intake · ', bold: 'advisory matched', after: ' · package-lock.json' } },
  { clip: 'Thinking', color: '#fb7185', tag: 'Proof', who: 'Red team · arbiter-judge', title: 'Is it real? Prove it.', body: 'Red writes an exploit. The Arbiter runs it in a Docker sandbox with no network. Only when the impact oracle flips is the finding confirmed.', log: { before: 'arbiter · oracle ', bold: 'false → true', after: ' · frozen' } },
  { clip: 'Working', color: '#fbbf24', tag: 'Red vs Blue', who: 'Blue team · own worktree', title: 'Patch, attack, repeat.', body: 'Blue upgrades the dependency first and patches if it must. Red attacks again with variants. The arbiter-judge re-attacks the patched system and must rule it fixed.', log: { before: 'patch verification · ', bold: 'judge: fixed', after: '' } },
  { clip: 'NeedsApproval', color: '#fbbf24', tag: 'Your call', who: 'containment-reviewer · waiting for you', title: 'I need a human here.', body: 'A blocking rule is ready, with its false-positive rate on 500 real requests. Nothing arms until you approve, and it expires within seven days.', log: { before: 'containment · ', bold: 'pending approval', after: '' } },
  { clip: 'Celebrate', color: '#34d399', tag: 'Hand-off', who: '02:31 · seventeen minutes later', title: 'Contained. Your PR is waiting.', body: 'The staging canary reached 100% with no rollback. A draft pull request with the trust report is ready. Merge when you’re happy.', log: { before: 'scm · ', bold: 'draft PR opened', after: ' · merge stays with you' } },
];

export const OFFICE_HOTSPOTS = [
  { x: 33.4, y: 10.4, title: 'The response team', body: 'Four teams of agents. Every running agent takes a desk in its team’s room, with a live status.' },
  { x: 27, y: 46, title: 'Live status', body: 'Idle, working, collaborating or waiting on you. Nothing hides in a log file.' },
  { x: 74, y: 31, title: 'One floor per repository', body: 'Departments map to the services you onboard: fleet command plus each repo.', side: 'left' },
  { x: 57, y: 50.5, title: 'Live conduits', body: 'Lines light up when agents in different teams hand work to each other.', side: 'left' },
] as const;

export const GRAPH_HOTSPOTS = [
  { x: 43, y: 18.2, title: 'Package lookup', body: 'Type a vulnerable package and symbol. AntFlow finds every service that reaches it.' },
  { x: 66.7, y: 24.7, title: 'Dispatch plan', body: 'Affected services and shared channels, ready to send to the teams that own them.' },
  { x: 39.3, y: 36.8, title: 'Service map', body: 'Files, entry points and sinks per service, linked over HTTP and Kafka.' },
  { x: 89.6, y: 65.3, title: 'Attack paths', body: 'Cross-service routes from a public endpoint to a ledger write, with guard status.', side: 'left' },
] as const;
