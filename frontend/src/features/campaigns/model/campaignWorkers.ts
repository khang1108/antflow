import type { CampaignRecord } from './campaignWorkspace';

export interface CampaignWorkerIdentity { id: string; label: string }
// Exact persistent IDs only. Role/model/session labels never become worker identities.
export function campaignWorkerActivity(records: readonly CampaignRecord[], workers: readonly CampaignWorkerIdentity[]) {
  const known = new Set(workers.map((worker) => worker.id));
  const mapped = workers.map((worker) => ({ ...worker, sessions: records.flatMap((record) => record.sessions.filter((session) => session.ownerWorkerId === worker.id && session.startedAt < record.events.length).map((session) => ({
    campaignId: record.id, sessionId: session.id, task: session.task, role: session.role,
    active: record.status === 'Running' && (session.finishedAt === undefined || session.finishedAt >= record.events.length),
  }))) })).filter((worker) => worker.sessions.length > 0);
  const unmappedCount = records.reduce((count, record) => count + record.sessions.filter((session) => session.startedAt < record.events.length && (!session.ownerWorkerId || !known.has(session.ownerWorkerId))).length, 0);
  return { workers: mapped, unmappedCount };
}
