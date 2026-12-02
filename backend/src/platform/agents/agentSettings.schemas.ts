import { z } from 'zod';
import { agentTeamSchema } from '../../contracts/playbook';
import { llmReasoningEffortSchema, modelSelectionSchema } from '../../integrations/llm/llmProvider.schemas';

const agentNameSchema = z.string().trim().regex(/^[a-z][a-z0-9-]*$/).max(80);

/** `PUT /security/agent-settings`: one team default or one agent override, written whole. */
export const updateAgentSettingSchema = z.discriminatedUnion('scopeKind', [
  z.object({
    scopeKind: z.literal('team'),
    scopeId: agentTeamSchema,
    model: modelSelectionSchema.nullable(),
    effort: llmReasoningEffortSchema.nullable(),
    enabled: z.boolean(),
  }).strict(),
  z.object({
    scopeKind: z.literal('agent'),
    scopeId: agentNameSchema,
    model: modelSelectionSchema.nullable(),
    effort: llmReasoningEffortSchema.nullable(),
    enabled: z.boolean(),
  }).strict(),
]);
export type UpdateAgentSettingInput = z.infer<typeof updateAgentSettingSchema>;
