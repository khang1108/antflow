import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { z } from 'zod';

const traceSchema = z.object({
  role: z.string(),
  modelId: z.string().optional(),
  attempt: z.number(),
  finishReason: z.string(),
  rawFinishReason: z.string().optional(),
  responseModelId: z.string().optional(),
  warnings: z.array(z.string()).default([]),
  steps: z
    .array(
      z.object({
        finishReason: z.string(),
        text: z.string(),
        toolCalls: z.array(z.object({ toolName: z.string(), input: z.string() })),
        toolErrors: z.array(z.object({ toolName: z.string(), error: z.string() })),
      }),
    )
    .default([]),
  verdict: z.string(),
});
export type AgentTrace = z.infer<typeof traceSchema>;

export function parseAgentTraces(events: readonly IncidentStreamEvent[]): AgentTrace[] {
  const traces: AgentTrace[] = [];
  for (const event of events) {
    if (event.eventType !== 'AGENT_ATTEMPT_TRACE') continue;
    const parsed = traceSchema.safeParse(event.payload);
    if (parsed.success) traces.push(parsed.data);
  }
  return traces;
}
