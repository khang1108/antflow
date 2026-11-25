import type {
  CrossServiceLink,
  FleetServiceSummary,
  ProjectedGraphEdge,
  ProjectedGraphNode,
} from '@/shared/api/fleetGraphApi';

export type InspectorSelection =
  | { kind: 'fleet_service'; service: FleetServiceSummary; relatedLinks: CrossServiceLink[] }
  | { kind: 'l2_node'; targetId: string; node: ProjectedGraphNode }
  | { kind: 'l2_edge'; targetId: string; edge: ProjectedGraphEdge };

export interface SnippetRequest {
  key: string;
  targetId: string;
  relativePath: string;
  line: number;
}

export function parseLocation(loc?: string): { relativePath: string; line: number } | null {
  if (!loc) return null;
  const idx = loc.lastIndexOf(':');
  if (idx <= 0) return null;
  const relativePath = loc.slice(0, idx);
  const line = Number(loc.slice(idx + 1));
  if (!relativePath || !Number.isFinite(line) || line < 1) return null;
  return { relativePath, line };
}

export function deriveSnippetRequest(selection: InspectorSelection | null): SnippetRequest | null {
  if (!selection) return null;
  if (selection.kind === 'l2_node' && selection.node.line > 0 && selection.node.sourceFile) {
    return {
      key: `${selection.targetId}:${selection.node.sourceFile}:${selection.node.line}`,
      targetId: selection.targetId,
      relativePath: selection.node.sourceFile,
      line: selection.node.line,
    };
  }
  if (selection.kind === 'l2_edge') {
    const loc = parseLocation(selection.edge.location);
    if (loc) {
      return {
        key: `${selection.targetId}:${loc.relativePath}:${loc.line}`,
        targetId: selection.targetId,
        relativePath: loc.relativePath,
        line: loc.line,
      };
    }
  }
  return null;
}
