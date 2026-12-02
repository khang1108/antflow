import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { RequestContext } from '../../core/context';
import type { Clock } from '../../core/security/ports';
import { toOpenVexDocument, type VexStatement } from '../../contracts/vex';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { VexRepository } from './vex.repository';

export const vexListQuerySchema = z
  .object({
    targetId: z.string().trim().min(1).max(120).optional(),
    advisoryId: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type VexListQuery = z.infer<typeof vexListQuerySchema>;

export const reviewVexBodySchema = z.object({ note: z.string().trim().max(1000).optional() }).strict();

export interface VexService {
  list(ctx: RequestContext, query: VexListQuery): Promise<VexStatement[]>;
  /** A human signs off a negative chain result; only then is it exported as `not_affected`. */
  review(ctx: RequestContext, id: string, note: string | undefined): Promise<VexStatement>;
  exportOpenVex(ctx: RequestContext, query: VexListQuery): Promise<Record<string, unknown>>;
}

export const OPENVEX_AUTHOR = 'AntFlow ShieldOps';

export function createVexService(deps: {
  repo: VexRepository;
  clock: Clock;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
}): VexService {
  return {
    list(ctx, query) {
      return deps.repo.list(ctx.orgId, query);
    },

    async review(ctx, id, note) {
      const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
      return deps.repo.review(ctx.orgId, id, {
        reviewedBy: ctx.actorId,
        note: note ? redactor.redact(note) : null,
        nowIso: deps.clock.now().toISOString(),
      });
    },

    async exportOpenVex(ctx, query) {
      return toOpenVexDocument({
        documentId: `urn:antflow:vex:${randomUUID()}`,
        author: OPENVEX_AUTHOR,
        timestamp: deps.clock.now().toISOString(),
        statements: await deps.repo.list(ctx.orgId, query),
      });
    },
  };
}
