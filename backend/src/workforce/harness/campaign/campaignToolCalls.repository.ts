import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { campaignToolCalls } from '../../../db/schema';

/** One tool call of a campaign agent run, as stored: redacted, masked, truncated display excerpts. */
export interface CampaignToolCall {
  id: string;
  runId: string;
  step: number;
  seq: number;
  toolName: string;
  inputExcerpt: string;
  outputExcerpt: string;
  isError: boolean;
  recordedAt: string;
}

/** A tool call as the harness saw it, before anything is stored. */
export interface RawToolCall {
  toolName: string;
  input: unknown;
  output: unknown;
  isError: boolean;
}

export interface AppendToolCalls {
  orgId: string;
  campaignId: string;
  runId: string;
  step: number;
  calls: readonly RawToolCall[];
  recordedAt: string;
  /**
   * Secret redaction and test-principal masking. Required: nothing reaches the table without it,
   * because tool inputs and outputs can carry credentials the sandbox handed back.
   */
  sanitize: <T>(value: T) => T;
}

export interface CampaignToolCallRepository {
  append(input: AppendToolCalls): Promise<void>;
  listByRun(orgId: string, campaignId: string, runId: string): Promise<CampaignToolCall[]>;
}

export const MAX_TOOL_EXCERPT_CHARS = 4_000;
const TRUNCATED_MARK = '\n… (truncated)';

/** Readable text for a tool input or output, capped at MAX_TOOL_EXCERPT_CHARS. */
export function toolExcerpt(value: unknown): string {
  let text: string;
  if (typeof value === 'string') text = value;
  else if (value instanceof Error) text = value.message;
  else if (value === undefined) text = '';
  else {
    try {
      text = JSON.stringify(value, null, 2) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  return text.length > MAX_TOOL_EXCERPT_CHARS ? text.slice(0, MAX_TOOL_EXCERPT_CHARS - TRUNCATED_MARK.length) + TRUNCATED_MARK : text;
}

export function createCampaignToolCallRepository(dbClient: DatabaseClient): CampaignToolCallRepository {
  return {
    async append({ orgId, campaignId, runId, step, calls, recordedAt, sanitize }) {
      if (calls.length === 0) return;
      await dbClient.db.insert(campaignToolCalls).values(
        calls.map((call, seq) => {
          // An Error loses its message through structured redaction; reduce it to text first.
          const output = call.output instanceof Error ? call.output.message : call.output;
          return {
            id: `ctc_${randomUUID()}`,
            orgId,
            campaignId,
            runId,
            step,
            seq,
            toolName: call.toolName,
            inputExcerpt: toolExcerpt(sanitize(call.input)),
            outputExcerpt: toolExcerpt(sanitize(output)),
            isError: call.isError,
            recordedAt,
          };
        }),
      );
    },
    async listByRun(orgId, campaignId, runId) {
      const rows = await dbClient.db
        .select()
        .from(campaignToolCalls)
        .where(and(eq(campaignToolCalls.orgId, orgId), eq(campaignToolCalls.campaignId, campaignId), eq(campaignToolCalls.runId, runId)))
        .orderBy(asc(campaignToolCalls.step), asc(campaignToolCalls.seq))
        .all();
      return rows.map((row) => ({
        id: row.id,
        runId: row.runId,
        step: row.step,
        seq: row.seq,
        toolName: row.toolName,
        inputExcerpt: row.inputExcerpt,
        outputExcerpt: row.outputExcerpt,
        isError: row.isError,
        recordedAt: row.recordedAt,
      }));
    },
  };
}
