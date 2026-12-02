import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { notificationOutbox } from '../../db/schema';
import { NotFoundError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { NotificationOutboxWriter } from '../../workflow/incident/incidents.service';
import type { SecurityTargetsRepository } from '../targets/targets.repository';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import { notificationChannelKindSchema, notificationSchema, type Notification, type NotificationChannelKind, type NotificationEventKind } from '../../contracts/incident';

export type NotificationMessage = Pick<Notification, 'id' | 'orgId' | 'incidentId' | 'eventKind' | 'channelId' | 'channelKind' | 'severity' | 'title' | 'summary' | 'deepLink'>;
export interface NotificationChannel {
  id: string;
  kind: NotificationChannelKind;
  send(msg: NotificationMessage): Promise<void>;
}
const ranks = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };
/** Shield events that always reach the org-wide Slack channel, whatever the severity. */
const ALWAYS_SLACK_EVENTS: ReadonlySet<NotificationEventKind> = new Set([
  'containment_activated', 'containment_expiring', 'containment_expired', 'hunt_hit_before_disclosure',
  'rollout_rolled_back',
]);
export function createNotificationOutboxWriter(deps: {
  dbClient: DatabaseClient; securityTargetsRepo: SecurityTargetsRepository; clock: Clock;
  /** ANTFLOW_SLACK_WEBHOOK_URL is set: HIGH/CRITICAL and containment/rollback events also go to `slack`. */
  orgSlack?: boolean;
}) {
  const { dbClient, securityTargetsRepo, clock } = deps;
  const table = notificationOutbox;
  const redactor = createSecretRedactor();
  const writer: NotificationOutboxWriter = {
    async enqueue(ctx, input) {
      await dbClient.withTransaction(async () => {
        const target = await securityTargetsRepo.getByTargetId(ctx.orgId, input.targetId);
        const channels = new Set(['in_app']);
        if (deps.orgSlack && (ranks[input.severity] >= ranks.HIGH || ALWAYS_SLACK_EVENTS.has(input.eventKind))) {
          channels.add('slack');
        }
        for (const route of target?.manifest.notificationRoutes ?? []) {
          if (ranks[input.severity] >= ranks[route.minSeverity]) {
            for (const id of route.channelIds) channels.add(id);
          }
        }
        for (const channelId of channels) {
          const prefix = /^(in_app|slack|teams|jira|github)(?:$|[:_\-/.])/i.exec(channelId)?.[1]?.toLowerCase();
          const parsedKind = notificationChannelKindSchema.safeParse(prefix);
          // The manifest schema rejects unknown kinds; a legacy row must not masquerade as in_app.
          if (!parsedKind.success) continue;
          const channelKind: NotificationChannelKind = parsedKind.data;
          await dbClient.db.insert(table).values({
            id: `ntf_${randomUUID()}`, orgId: ctx.orgId, incidentId: input.incidentId,
            eventKind: input.eventKind, dedupeKey: input.dedupeKey ?? '', channelId, channelKind, severity: input.severity,
            title: redactor.redact(input.title).trim().slice(0, 200) || 'Security incident',
            summary: redactor.redact(input.summary).trim().slice(0, 1000) || 'Incident status updated',
            deepLink: `/incidents/${input.incidentId}`, createdAt: clock.now().toISOString(),
          }).onConflictDoNothing({ target: [table.orgId, table.incidentId, table.eventKind, table.channelId, table.dedupeKey] });
        }
      });
    },
  };
  return {
    ...writer,
    async listInAppNotifications(orgId: string, options: { unreadOnly?: boolean; limit?: number } = {}) {
      return dbClient.withTransaction(async () => {
        const rows = await dbClient.db.select().from(table).where(and(
          eq(table.orgId, orgId), eq(table.channelId, 'in_app'), eq(table.channelKind, 'in_app'), eq(table.status, 'sent'),
          options.unreadOnly ? isNull(table.readAt) : undefined,
        )).orderBy(desc(table.createdAt), desc(table.id)).limit(Math.max(1, Math.min(options.limit ?? 20, 100)));
        return rows.map(row => notificationSchema.parse(row));
      });
    },
    async markNotificationRead(orgId: string, notificationId: string, nowIso: string) {
      return dbClient.withTransaction(async () => {
        const scope = and(eq(table.orgId, orgId), eq(table.id, notificationId), eq(table.channelId, 'in_app'), eq(table.channelKind, 'in_app'), eq(table.status, 'sent'));
        const row = await dbClient.db.select().from(table).where(scope).get();
        if (!row) throw new NotFoundError('Notification not found');
        if (!row.readAt) await dbClient.db.update(table).set({ readAt: nowIso }).where(scope);
        return notificationSchema.parse({ ...row, readAt: row.readAt ?? nowIso });
      });
    },
  };
}
export type NotificationOutbox = ReturnType<typeof createNotificationOutboxWriter>;
