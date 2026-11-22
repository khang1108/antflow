import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { notificationOutbox as table, organizations } from '../../db/schema';
import type { Clock } from '../../core/security';
import type { AuditRepository } from '../../repositories/auditRepository';
import type { IncidentService } from '../incidents/incidents.service';
import { notificationSchema } from '../security-engine/contracts/incident';
import { createSecretRedactor } from '../security-engine/guardrails/secretRedactor';
import type { NotificationChannel } from './notifications.outbox';

export function createNotificationDispatcher(deps: {
  dbClient: DatabaseClient; channels: NotificationChannel[]; incidents: IncidentService;
  audits: AuditRepository; clock: Clock;
}) {
  const { dbClient, channels, incidents, audits, clock } = deps;
  const redactor = createSecretRedactor();
  return {
    async dispatchPending(limit = 20) {
      // Serialize with incident transitions: pending rows are never delivered before commit.
      return dbClient.withTransaction(async () => {
        const orgs = await dbClient.db.select({ id: organizations.id }).from(organizations);
        let remaining = Math.max(1, Math.min(limit, 100));
        for (const org of orgs) {
          if (!remaining) break;
          const nowIso = clock.now().toISOString();
          const rows = await dbClient.db.select().from(table).where(and(
            eq(table.orgId, org.id), eq(table.status, 'pending'),
            or(isNull(table.nextAttemptAt), lte(table.nextAttemptAt, nowIso)),
          )).orderBy(asc(table.createdAt), asc(table.id)).limit(remaining);
          remaining -= rows.length;
          for (const row of rows) {
            const msg = notificationSchema.parse(row);
            const channel = channels.find(c => c.id === msg.channelId && c.kind === msg.channelKind);
            let lastError: string | null = null;
            try {
              if (!channel) throw new Error(`No notification adapter registered for channel '${msg.channelId}' (P1 supports in_app only)`);
              await channel.send(msg);
            } catch (error) {
              lastError = redactor.redact(error instanceof Error ? error.message : 'Notification delivery failed').slice(0, 1000);
            }
            const attempts = row.attempts + 1;
            const failed = lastError !== null;
            const terminal = failed && (!channel || attempts >= 3);
            await dbClient.db.update(table).set({
              attempts, status: failed ? (terminal ? 'failed' : 'pending') : 'sent',
              sentAt: failed ? null : nowIso, lastError,
              nextAttemptAt: failed && !terminal ? new Date(clock.now().getTime() + (attempts === 1 ? 5000 : 20000)).toISOString() : null,
            }).where(and(eq(table.orgId, org.id), eq(table.id, row.id)));
            const ctx = { orgId: org.id, actorId: 'notification-dispatcher', correlationId: row.id };
            const eventType = failed ? 'NOTIFICATION_SENT_FAILED' : 'NOTIFICATION_SENT';
            const evidence = { notificationId: row.id, channelId: row.channelId, attempts, lastError };
            await incidents.emitEvent(ctx, row.incidentId, eventType, evidence);
            await audits.append(ctx, {
              action: failed ? 'notification.sent_failed' : 'notification.sent',
              targetType: 'notification', targetId: row.id, outcome: failed ? 'error' : 'success', evidence,
            });
          }
        }
      });
    },
  };
}
