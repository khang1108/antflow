import { ValidationError } from '../../core/errors';
import type { JobDescriptionInput } from './workers.schemas';
import { LLM_REASONING_EFFORTS, type LlmReasoningEffort } from '../../integrations/llm/modelRegistry';
import { loadSkillPacks, type SkillPackId } from '../../workforce/harness/definitions/skills';

/**
 * A worker's pick from the admin-curated model catalog. Absent means "org default provider,
 * its default model, provider-default effort". Only the backend writes this (after checking the
 * pick against the config's allowed models); client-supplied refs keep only their skillPacks.
 */
export interface WorkerModelSelection {
  providerConfigId: string;
  modelId: string;
  effort?: LlmReasoningEffort;
}

export interface RuntimeBinding {
  model?: WorkerModelSelection;
  skillPacks: SkillPackId[];
}

/** Opaque digital_workers.runtime_binding_ref payload (compact JSON). */
export function encodeRuntimeBindingRef(binding: RuntimeBinding): string {
  return JSON.stringify(binding);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Returns null for anything malformed. Fields of older payloads (`tier`, `provider`, a flat
 * `providerConfigId`/`modelId`) are ignored, so those workers fall back to the org default.
 */
export function decodeRuntimeBindingRef(ref: string | null | undefined): RuntimeBinding | null {
  if (!ref) return null;
  try {
    const parsed = JSON.parse(ref) as { model?: unknown; skillPacks?: unknown } | null;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.skillPacks)) {
      return null;
    }
    if (!parsed.skillPacks.every((pack): pack is SkillPackId => typeof pack === 'string')) {
      return null;
    }

    let model: WorkerModelSelection | undefined;
    if (parsed.model !== undefined) {
      const raw = parsed.model as Partial<Record<keyof WorkerModelSelection, unknown>> | null;
      if (!raw || typeof raw !== 'object') return null;
      if (!nonEmptyString(raw.providerConfigId) || !nonEmptyString(raw.modelId)) return null;
      if (
        raw.effort !== undefined &&
        !(LLM_REASONING_EFFORTS as readonly unknown[]).includes(raw.effort)
      ) {
        return null;
      }
      model = {
        providerConfigId: raw.providerConfigId,
        modelId: raw.modelId,
        ...(raw.effort !== undefined ? { effort: raw.effort as LlmReasoningEffort } : {}),
      };
    }

    return { ...(model ? { model } : {}), skillPacks: parsed.skillPacks };
  } catch {
    return null;
  }
}

/**
 * Compiles a Worker's versioned JD + runtimeBindingRef + Skill Packs into the
 * single system prompt string handed to the model at session start.
 */
export function compileSystemPrompt(input: {
  displayName: string;
  roleTitle: string;
  jd: JobDescriptionInput;
  runtimeBindingRef?: string | null;
}): string {
  const binding = decodeRuntimeBindingRef(input.runtimeBindingRef);
  if (input.runtimeBindingRef && !binding) {
    throw new ValidationError(`Malformed runtimeBindingRef: '${input.runtimeBindingRef}'`);
  }

  const sections = [
    `# ${input.displayName} — ${input.roleTitle}`,
    `## Mission\n${input.jd.mission}`,
    `## Responsibilities\n${input.jd.responsibilities.map((item) => `- ${item}`).join('\n')}`,
    `## Permitted Outcomes\n${input.jd.permittedOutcomes.map((item) => `- ${item}`).join('\n')}`,
    `## IAM Capabilities\nYou may only take the actions your IAM grants allow; attempting anything else will be denied and audited. Declared capabilities: ${input.jd.capabilities.join(', ') || '(none declared)'}.`,
    `## Escalation Policy\n${input.jd.escalationPolicy}`,
    `## KPIs\n${input.jd.kpis.map((item) => `- ${item}`).join('\n')}`,
    `## Policy References\n${input.jd.policyRefs.map((item) => `- ${item}`).join('\n')}`,
  ];

  if (binding) {
    if (binding.skillPacks.length > 0) {
      const packs = loadSkillPacks(binding.skillPacks);
      for (const [index, content] of packs.entries()) {
        sections.push(`## Skill Pack: ${binding.skillPacks[index]}\n${content}`);
      }
    }
  }

  return sections.join('\n\n');
}
