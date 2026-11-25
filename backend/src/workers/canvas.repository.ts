import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client';
import { canvasGraphs } from '../db/schema';
import type { RequestContext } from '../core/context';

export interface CanvasGraphRecord {
  orgId: string;
  nodes: unknown[];
  edges: unknown[];
  version: number;
  updatedBy: string;
  updatedAt: string;
}

export interface CanvasRepository {
  getByOrg(orgId: string): Promise<CanvasGraphRecord | null>;
  save(
    ctx: RequestContext,
    input: { nodes: unknown[]; edges: unknown[] },
  ): Promise<CanvasGraphRecord>;
}

export function createCanvasRepository(client: DatabaseClient): CanvasRepository {
  return {
    async getByOrg(orgId) {
      const row = await client.db
        .select()
        .from(canvasGraphs)
        .where(eq(canvasGraphs.orgId, orgId))
        .get();
      if (!row) return null;
      return {
        orgId: row.orgId,
        nodes: JSON.parse(row.nodesJson) as unknown[],
        edges: JSON.parse(row.edgesJson) as unknown[],
        version: row.version,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt,
      };
    },

    async save(ctx, input) {
      const existing = await this.getByOrg(ctx.orgId);
      const now = new Date().toISOString();
      const nodesJson = JSON.stringify(input.nodes);
      const edgesJson = JSON.stringify(input.edges);

      if (!existing) {
        await client.db.insert(canvasGraphs).values({
          orgId: ctx.orgId,
          nodesJson,
          edgesJson,
          version: 1,
          updatedBy: ctx.actorId,
          updatedAt: now,
        });
        return {
          orgId: ctx.orgId,
          nodes: input.nodes,
          edges: input.edges,
          version: 1,
          updatedBy: ctx.actorId,
          updatedAt: now,
        };
      }

      const nextVersion = existing.version + 1;
      await client.db
        .update(canvasGraphs)
        .set({
          nodesJson,
          edgesJson,
          version: nextVersion,
          updatedBy: ctx.actorId,
          updatedAt: now,
        })
        .where(eq(canvasGraphs.orgId, ctx.orgId));

      return {
        orgId: ctx.orgId,
        nodes: input.nodes,
        edges: input.edges,
        version: nextVersion,
        updatedBy: ctx.actorId,
        updatedAt: now,
      };
    },
  };
}
