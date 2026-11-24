export interface BedrockInferenceProfile {
  /** The ID passed as Bedrock `modelId` (system-defined cross-region inference profile). */
  id: string;
  label: string;
}

/**
 * System-defined inference profiles callable from each region, taken from the Bedrock console.
 * IDs are account-independent; ARNs and account IDs are deliberately not stored here.
 */
export const BEDROCK_INFERENCE_PROFILES_BY_REGION: Readonly<
  Record<string, readonly BedrockInferenceProfile[]>
> = {
  'ap-southeast-1': [
    { id: 'global.anthropic.claude-haiku-4-5-20251001-v1:0', label: 'Claude Haiku 4.5' },
    { id: 'global.amazon.nova-2-lite-v1:0', label: 'Nova 2 Lite' },
    { id: 'apac.amazon.nova-pro-v1:0', label: 'Nova Pro' },
    { id: 'apac.amazon.nova-lite-v1:0', label: 'Nova Lite' },
    { id: 'apac.amazon.nova-micro-v1:0', label: 'Nova Micro' },
  ],
};

export function bedrockProfilesForRegion(
  region: string | null | undefined,
): readonly BedrockInferenceProfile[] {
  return region ? (BEDROCK_INFERENCE_PROFILES_BY_REGION[region.trim()] ?? []) : [];
}
