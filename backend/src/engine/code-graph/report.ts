import type { SecurityCodeGraph } from './types';

export function renderCodeGraphReport(graph: SecurityCodeGraph): string {
  const { artifact } = graph;
  const lines = [
    `# Security Graphify Report — ${artifact.targetId}`,
    `Scope: ${artifact.auditScope} | Files: ${artifact.stats.files} | Symbols: ${artifact.stats.symbols} | Entrypoints: ${artifact.stats.entrypoints} | Sinks: ${artifact.stats.sinks}`,
    '',
    '## God Nodes (File Hubs Excluded)',
    ...artifact.godNodes.map((g) => `- ${g.label} (${g.edges} edges)`),
    '',
    '## Shared State Contention',
    ...artifact.sharedStateContention.map(
      (c) =>
        `- Store \`${c.storeName}\`: ${c.writers.map((w) => `${w.entrypoint} [${w.file}:${w.line}, lock=${w.hasAtomicLockHint}]`).join(' vs ')}`,
    ),
    '',
    '## Prioritized Attack Paths',
    ...artifact.attackPaths
      .slice(0, 15)
      .map(
        (p) =>
          `- ${p.entrypoint} -> ${p.sink} | Guards: [${p.guards.join(', ') || 'NONE'}] | Files: ${p.filesInPath.join(' -> ')}`,
      ),
  ];

  if (artifact.diffBlastRadiusFiles.length > 0) {
    lines.push('', '## Diff Blast Radius Files', ...artifact.diffBlastRadiusFiles.map((f) => `- ${f}`));
  }

  return lines.join('\n');
}
