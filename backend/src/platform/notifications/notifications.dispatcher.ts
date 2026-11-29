import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { notificationOutbox as table, organizations } from '../../db/schema';
import type { Clock } from '../../core/security';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type { IncidentService } from '../../workflow/incident/incidents.service';
import { notificationSchema } from '../../contracts/incident';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { NotificationChannel } from './notifications.outbox';

export function createNotificationDispatcher(deps: {
  dbClient: DatabaseClient; channels: NotificationChannel[]; incidents: IncidentService;
  audits: AuditRepository; clock: Clock;
}) {
  const { dbClient, channels, incidents, audits, clock } = deps;
  const redactor = createSecretRedactor();
  return {
    async dispatchPending(limit = 20) {
      // Phase 1: claim due rows. Reading through withTransaction waits for any open transaction,
      // so a row from a rolled-back incident transition is never delivered.
      const due = await dbClient.withTransaction(async () => {
        const orgs = await dbClient.db.select({ id: organizations.id }).from(organizations);
        const picked: (typeof table.$inferSelect)[] = [];
        let remaining = Math.max(1, Math.min(limit, 100));
        const nowIso = clock.now().toISOString();
        for (const org of orgs) {
          if (!remaining) break;
          const rows = await dbClient.db.select().from(table).where(and(
            eq(table.orgId, org.id), eq(table.status, 'pending'),
            or(isNull(table.nextAttemptAt), lte(table.nextAttemptAt, nowIso)),
          )).orderBy(asc(table.createdAt), asc(table.id)).limit(remaining);
          remaining -= rows.length;
          picked.push(...rows);
        }
        return picked;
      });

      for (const row of due) {
        // Phase 2: deliver with no transaction held (external adapters may be slow).
        const msg = notificationSchema.parse(row);
        // Exact (id, kind) first, then the kind's default adapter, so `slack` and `slack:alerts` both deliver.
        const namedForKind = new RegExp(`^${msg.channelKind}(?:$|[:_\\-/.])`, 'i').test(msg.channelId);
        const channel = channels.find(c => c.id === msg.channelId && c.kind === msg.channelKind)
          ?? (namedForKind ? channels.find(c => c.id === msg.channelKind && c.kind === msg.channelKind) : undefined);
        let lastError: string | null = null;
        try {
          if (!channel) {
            const registered = [...new Set(channels.map(c => c.kind))].join(', ');
            throw new Error(`No notification adapter configured for channel '${msg.channelId}' (configured: ${registered})`);
          }
          await channel.send(msg);
        } catch (error) {
          lastError = redactor.redact(error instanceof Error ? error.message : 'Notification delivery failed').slice(0, 1000);
        }
        // Phase 3: record the attempt; the attempts guard makes a concurrent double-record a no-op.
        await dbClient.withTransaction(async () => {
          const now = clock.now();
          const nowIso = now.toISOString();
          const attempts = row.attempts + 1;
          const failed = lastError !== null;
          const terminal = failed && (!channel || attempts >= 3);
          const scope = and(eq(table.orgId, row.orgId), eq(table.id, row.id), eq(table.status, 'pending'), eq(table.attempts, row.attempts));
          const current = await dbClient.db.select({ id: table.id }).from(table).where(scope).get();
          if (!current) return;
          await dbClient.db.update(table).set({
            attempts, status: failed ? (terminal ? 'failed' : 'pending') : 'sent',
            sentAt: failed ? null : nowIso, lastError,
            nextAttemptAt: failed && !terminal ? new Date(now.getTime() + (attempts === 1 ? 5000 : 20000)).toISOString() : null,
          }).where(scope);
          const ctx = { orgId: row.orgId, actorId: 'notification-dispatcher', correlationId: row.id };
          const eventType = failed ? 'NOTIFICATION_SENT_FAILED' : 'NOTIFICATION_SENT';
          const evidence = { notificationId: row.id, channelId: row.channelId, attempts, lastError };
          await incidents.emitEvent(ctx, row.incidentId, eventType, evidence);
          await audits.append(ctx, {
            action: failed ? 'notification.sent_failed' : 'notification.sent',
            targetType: 'notification', targetId: row.id, outcome: failed ? 'error' : 'success', evidence,
          });
        });
      }
    },
  };
}
