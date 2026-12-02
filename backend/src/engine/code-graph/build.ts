import { codeGraphArtifactSchema } from '../../contracts/types';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import {
  computeAttackPaths,
  computeDiffBlastRadius,
  computeGodNodes,
  computeSharedStateContention,
  computeSurprisingConnections,
} from './analyze/analyze';
import { mergeAndEnrichExtractions } from './analyze/securityEnricher';
import { detectRepositoryFiles } from './detect/detect';
import { loadSandboxEnv } from './detect/envResolver';
import { extractPythonFiles } from './extract/extractPy';
import { extractTypeScriptFile } from './extract/extractTs';
import type { BuildCodeGraphOptions, FileExtraction, SecurityCodeGraph } from './types';

export function buildSecurityCodeGraph(options: BuildCodeGraphOptions): SecurityCodeGraph {
  const detected = detectRepositoryFiles({
    workspaceRoot: options.workspaceRoot,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
    diffChangedFiles: options.diffChangedFiles,
    includeTests: options.includeTests,
    sourceRoots: options.sourceRoots,
  });

  const diskEnvMap = loadSandboxEnv(detected.workspaceRootReal, options.envFile);
  const envMap: Record<string, string> = { ...diskEnvMap };
  if (options.envOverrides) {
    const redactor = createSecretRedactor();
    for (const [key, value] of Object.entries(options.envOverrides)) {
      if (key && typeof value === 'string') {
        envMap[key] = redactor.redact(value);
      }
    }
  }
  const extractions: FileExtraction[] = [];
  const pyFiles = [];

  for (const file of detected.files) {
    if (file.language === 'ts_js') {
      extractions.push(extractTypeScriptFile(file.absolutePath, file.relativePath, envMap));
    } else if (file.language === 'python') {
      pyFiles.push(file);
    }
  }

  if (pyFiles.length > 0) {
    extractions.push(...extractPythonFiles(detected.workspaceRootReal, pyFiles, envMap));
  }

  const { nodes, edges } = mergeAndEnrichExtractions(extractions, {
    workspaceRoot: detected.workspaceRootReal,
  });
  const sharedStateContention = computeSharedStateContention(nodes, edges);
  const attackPaths = computeAttackPaths(nodes, edges, sharedStateContention);
  const godNodes = computeGodNodes(nodes, edges);
  const surprisingConnections = computeSurprisingConnections(nodes, edges);
  const diffBlastRadiusFiles =
    options.auditScope === 'diff_scoped'
      ? computeDiffBlastRadius(nodes, edges, detected.diffChangedFiles)
      : [];

  const entryCount = nodes.filter((n) => n.kind.startsWith('entry_')).length;
  const sinkCount = nodes.filter((n) => n.kind === 'sink').length;
  const symbolCount = nodes.filter((n) => n.kind === 'function' || n.kind === 'class').length;

  const artifact = codeGraphArtifactSchema.parse({
    targetId: options.targetId,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
    stats: {
      files: detected.files.length,
      symbols: symbolCount,
      entrypoints: entryCount,
      sinks: sinkCount,
      attackPaths: attackPaths.length,
      sharedStateContentions: sharedStateContention.length,
    },
    godNodes,
    attackPaths,
    sharedStateContention,
    surprisingConnections,
    diffBlastRadiusFiles,
  });

  return {
    artifact,
    nodes,
    edges,
    externalCalls: extractions.flatMap((e) => e.externalCalls ?? []),
  };
}
