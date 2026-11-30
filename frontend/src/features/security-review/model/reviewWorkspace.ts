import { z } from 'zod';
import type { CampaignRead } from '@/features/campaigns/model/campaignReadModel';

export const PREVIEW_TARGET_ID = 'preview-review-service';
export const PREVIEW_INCIDENT_ID = 'preview-review-incident';
export const REVIEW_NOTICE = 'Marked review panels use synthetic session memory only. Their actions execute no backend, agent, verifier, or real approval. Existing operational panels are unchanged.';
const text = (max: number) => z.string().trim().min(1).max(max).refine((value) => !containsCredential(value), 'Remove credentials, tokens, or private keys before continuing.');
export function containsCredential(value: string) {
  return /-----BEGIN [\w ]*PRIVATE KEY-----|\bBearer\s+[\w.+/=-]{8,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b(?:api[_-]?key|password|secret|authorization)\s*[:=]\s*\S+/i.test(value);
}
const id = z.string().min(1).max(160);
const version = z.number().int().positive();
const context = { targetId: id };
const subject = { ...context, id, expectedRevision: version };
export const feedbackVerdictSchema = z.enum(['true_positive', 'false_positive', 'accepted_risk', 'duplicate']);
export type FeedbackVerdict = z.infer<typeof feedbackVerdictSchema>;
export const reviewCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('invariant_declare'), ...context, statement: text(1000) }),
  z.object({ type: z.literal('invariant_edit'), ...subject, statement: text(1000) }),
  z.object({ type: z.literal('invariant_remove'), ...subject }),
  z.object({ type: z.literal('invariant_operationalize'), ...subject }),
  z.object({ type: z.literal('invariant_complete'), ...subject, outcome: z.enum(['frozen', 'failed']) }),
  z.object({ type: z.literal('invariant_review'), ...subject, acknowledged: z.boolean(), reason: text(1000) }),
  z.object({ type: z.literal('missed_bug'), ...context, title: text(240), vulnClass: text(80), route: z.string().trim().max(240).refine((value) => !containsCredential(value), 'Remove credentials from the route.'), description: text(2000) }),
  z.object({ type: z.literal('feedback'), ...context, incidentId: id, verdict: feedbackVerdictSchema, reason: text(1000), duplicateIncidentId: id.optional() }),
  z.object({ type: z.literal('vex_review'), ...subject, acknowledged: z.boolean(), reason: text(1000) }),
  z.object({ type: z.literal('skill_regression'), ...subject }),
  z.object({ type: z.literal('skill_regression_complete'), ...subject, outcome: z.enum(['passed', 'failed', 'error']) }),
  z.object({ type: z.literal('skill_decide'), ...subject, decision: z.enum(['approved', 'rejected']), acknowledged: z.boolean(), reason: text(1000) }),
]);
export type ReviewCommand = z.infer<typeof reviewCommandSchema>;
export interface PreviewInvariant {
  id: string; targetId: string; statement: string; contentVersion: number; revision: number;
  status: 'declared' | 'operationalizing' | 'awaiting_review' | 'reviewed' | 'failed';
  explanation: string | null; reviewedBy: string | null; reviewedVersion: number | null; reviewReason: string | null;
}
export interface PreviewMissedBug { id: string; targetId: string; title: string; vulnClass: string; route: string; description: string; reportedAt: string }
export interface PreviewFeedback { id: string; targetId: string; incidentId: string; verdict: FeedbackVerdict; reason: string; duplicateIncidentId?: string; actor: string; recordedAt: string }
export type VexStatus = 'not_present' | 'present_not_reachable' | 'reachable_not_triggerable' | 'exploitable' | 'under_investigation';
export interface PreviewVex {
  id: string; targetId: string; advisoryId: string; status: VexStatus; revision: number;
  evidence: readonly { step: string; detail: string }[]; reviewedBy: string | null; reviewReason: string | null;
}
export interface PreviewSkill {
  id: string; targetId: string; name: string; version: number; revision: number;
  trigger: 'finding_confirmed' | 'held_out_bypass' | 'missed_bug';
  status: 'proposed' | 'approved' | 'rejected' | 'superseded';
  before: string; after: string;
  regression: 'not_run' | 'running' | 'passed' | 'failed' | 'error';
  regressionVersion: number | null; decidedBy: string | null; decisionReason: string | null;
}
export interface ReviewWorkspace {
  origin: 'synthetic'; nextId: number;
  target: { id: string; name: string; language: string; branch: string; description: string };
  campaigns: CampaignRead[];
  incidents: { id: string; targetId: string; title: string; confirmed: boolean }[];
  invariants: PreviewInvariant[]; missedBugs: PreviewMissedBug[]; feedback: PreviewFeedback[];
  vex: PreviewVex[]; skills: PreviewSkill[];
}
export interface ReviewResult { state: ReviewWorkspace | null; error: string | null; message: string | null }

/** A local UI simulation boundary, never server authorization or a transport adapter. */
export function applyReviewCommand(state: ReviewWorkspace | null, input: unknown, actor: { canWrite: boolean; id: string; nowIso: string }): ReviewResult {
  const fail = (error: string): ReviewResult => ({ state, error, message: null });
  if (!state) return fail('Enable the synthetic review workspace first. Backend integration is not connected.');
  if (!actor.canWrite || !actor.id) return fail('org_admin is required for this simulated write action.');
  const parsed = reviewCommandSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues.map((issue) => issue.message).join(' '));
  const command = parsed.data;
  if (command.targetId !== state.target.id || !command.targetId.startsWith('preview-')) return fail('Only the current synthetic target may be changed.');
  const next = structuredClone(state);
  const newId = (prefix: string) => `preview-${prefix}-${next.nextId++}`;
  try {
    if (command.type.startsWith('invariant_') && command.type !== 'invariant_declare') {
      if (!('id' in command)) throw new Error('Invariant identity missing.');
      const item = next.invariants.find((row) => row.id === command.id && row.targetId === command.targetId);
      if (!item || !('expectedRevision' in command) || item.revision !== command.expectedRevision) throw new Error('Invariant changed or is unavailable. Reload the current version.');
      if (command.type === 'invariant_edit') {
        if (item.status === 'operationalizing') throw new Error('Complete or fail the sample operation before editing.');
        item.statement = command.statement; item.contentVersion++; item.status = 'declared';
        item.explanation = null; item.reviewedBy = null; item.reviewedVersion = null; item.reviewReason = null;
      } else if (command.type === 'invariant_remove') {
        next.invariants = next.invariants.filter((row) => row.id !== item.id);
      } else if (command.type === 'invariant_operationalize') {
        if (!['declared', 'failed'].includes(item.status)) throw new Error('Only a declared or failed invariant can start sample operationalization.');
        item.status = 'operationalizing'; item.reviewedBy = null; item.reviewedVersion = null; item.reviewReason = null;
      } else if (command.type === 'invariant_complete') {
        if (item.status !== 'operationalizing') throw new Error('No sample operationalization is pending.');
        item.status = command.outcome === 'failed' ? 'failed' : 'awaiting_review';
        item.explanation = command.outcome === 'failed' ? null : `Synthetic check for statement v${item.contentVersion}: “${item.statement}”. Compare a normal-use example with a violating example. The sample says the normal case is distinguishable; no scenario or Arbiter was executed.`;
      } else if (command.type === 'invariant_review') {
        if (item.status !== 'awaiting_review' || !item.explanation || !command.acknowledged) throw new Error('Review the frozen sample explanation and acknowledge this exact version first.');
        item.status = 'reviewed'; item.reviewedBy = actor.id; item.reviewedVersion = item.contentVersion; item.reviewReason = command.reason;
      }
      item.revision++;
    } else switch (command.type) {
      case 'invariant_declare':
        next.invariants.push({ id: newId('invariant'), targetId: command.targetId, statement: command.statement, contentVersion: 1, revision: 1, status: 'declared', explanation: null, reviewedBy: null, reviewedVersion: null, reviewReason: null });
        break;
      case 'missed_bug':
        next.missedBugs.unshift({ id: newId('miss'), targetId: command.targetId, title: command.title, vulnClass: command.vulnClass, route: command.route, description: command.description, reportedAt: actor.nowIso });
        break;
      case 'feedback': {
        const incident = next.incidents.find((row) => row.id === command.incidentId && row.targetId === command.targetId && row.confirmed);
        if (!incident) throw new Error('Feedback requires a confirmed sample incident in this target.');
        if (command.verdict === 'duplicate' && !next.incidents.some((row) => row.id === command.duplicateIncidentId && row.id !== incident.id && row.targetId === command.targetId && row.confirmed)) throw new Error('Choose a different confirmed sample incident as the duplicate destination.');
        next.feedback.unshift({ id: newId('feedback'), targetId: command.targetId, incidentId: incident.id, verdict: command.verdict, reason: command.reason, ...(command.verdict === 'duplicate' ? { duplicateIncidentId: command.duplicateIncidentId } : {}), actor: actor.id, recordedAt: actor.nowIso });
        break;
      }
      case 'vex_review': {
        const item = next.vex.find((row) => row.id === command.id && row.targetId === command.targetId);
        if (!item || item.revision !== command.expectedRevision) throw new Error('VEX statement changed or is unavailable. Reload before reviewing.');
        if (item.reviewedBy || !command.acknowledged) throw new Error('Review the supplied evidence and acknowledge this statement first.');
        item.reviewedBy = actor.id; item.reviewReason = command.reason; item.revision++;
        break;
      }
      case 'skill_regression':
      case 'skill_regression_complete':
      case 'skill_decide': {
        const item = next.skills.find((row) => row.id === command.id && row.targetId === command.targetId);
        if (!item || item.revision !== command.expectedRevision) throw new Error('Skill proposal changed or is unavailable. Reload the current revision.');
        if (item.status !== 'proposed') throw new Error('This skill proposal already has a terminal decision.');
        if (command.type === 'skill_regression') {
          if (item.regression === 'running') throw new Error('Sample regression is already pending.');
          item.regression = 'running'; item.regressionVersion = null;
        } else if (command.type === 'skill_regression_complete') {
          if (item.regression !== 'running') throw new Error('Start a sample regression before completing it.');
          item.regression = command.outcome; item.regressionVersion = item.version;
        } else {
          if (!command.acknowledged) throw new Error('Acknowledge the exact proposal and its sample report first.');
          if (command.decision === 'approved' && (item.regression !== 'passed' || item.regressionVersion !== item.version)) throw new Error('Approval requires a passed sample regression for this exact skill version.');
          item.status = command.decision; item.decidedBy = actor.id; item.decisionReason = command.reason;
        }
        item.revision++;
        break;
      }
    }
    return { state: next, error: null, message: 'Saved in this synthetic session only. No backend or real worker changed.' };
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Unable to apply the sample action.');
  }
}

export function previewVexExportStatus(statement: PreviewVex) {
  if (!statement.reviewedBy && ['not_present', 'present_not_reachable', 'reachable_not_triggerable'].includes(statement.status)) return 'under_investigation' as const;
  return statement.status === 'exploitable' ? 'affected' as const : statement.status === 'under_investigation' ? 'under_investigation' as const : 'not_affected' as const;
}
export function buildPreviewOpenVex(state: ReviewWorkspace, nowIso: string) {
  const justifications = { not_present: 'component_not_present', present_not_reachable: 'vulnerable_code_not_in_execute_path', reachable_not_triggerable: 'vulnerable_code_cannot_be_controlled_by_adversary' } as const;
  return {
    '@context': 'https://openvex.dev/ns/v0.2.0', '@id': 'https://antflow.invalid/synthetic-review-vex',
    author: 'AntFlow — SYNTHETIC PREVIEW', role: 'tool', timestamp: nowIso, version: 1,
    'x-antflow-synthetic': true,
    statements: state.vex.map((statement) => {
      const status = previewVexExportStatus(statement);
      return {
        vulnerability: { name: statement.advisoryId },
        products: [{ '@id': `urn:antflow:synthetic:${statement.targetId}` }], status,
        ...(status === 'not_affected' && statement.status in justifications ? { justification: justifications[statement.status as keyof typeof justifications] } : {}),
        status_notes: `SYNTHETIC EXAMPLE ONLY. ${statement.reviewedBy ? 'Reviewed in the local preview.' : 'Not reviewed.'} No live security conclusion.`,
      };
    }),
  };
}

export function reviewCampaignMetrics(state: ReviewWorkspace) {
  const campaigns = state.campaigns;
  const closed = campaigns.filter((campaign) => campaign.status.startsWith('closed_'));
  const inconclusive = closed.filter((campaign) => campaign.status === 'closed_inconclusive').length;
  return {
    active: campaigns.filter((campaign) => ['planning', 'running', 'awaiting_confirmation'].includes(campaign.status)).length,
    confirmedCampaigns: campaigns.filter((campaign) => campaign.status === 'closed_confirmed').length,
    closed: closed.length, inconclusive,
    inconclusiveRate: closed.length ? inconclusive / closed.length * 100 : null,
  };
}
