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
    { id: 'global.anthropic.claude-fable-5-1', label: 'Claude Fable 5.1' },
    { id: 'global.anthropic.claude-fable-5', label: 'Claude Fable 5' },
    { id: 'apac.anthropic.claude-3-5-sonnet-20241022-v2:0', label: 'Claude 3.5 Sonnet v2' },
    { id: 'apac.anthropic.claude-3-5-sonnet-20240620-v1:0', label: 'Claude 3.5 Sonnet' },
    { id: 'apac.anthropic.claude-3-sonnet-20240229-v1:0', label: 'Claude 3 Sonnet' },
    { id: 'apac.anthropic.claude-3-haiku-20240307-v1:0', label: 'Claude 3 Haiku' },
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
