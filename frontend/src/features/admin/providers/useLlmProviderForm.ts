import {
  type LlmProviderTypeDto
} from '@/shared/api/integrationsApi';
import { useState } from 'react';

export function useLlmProviderForm() {
  const [showLlmForm, setShowLlmForm] = useState(false);
  const [llmDisplayName, setLlmDisplayName] = useState('');
  const [llmProviderType, setLlmProviderType] = useState<LlmProviderTypeDto>('openai_compatible');
  const [llmBaseUrl, setLlmBaseUrl] = useState('');
  const [llmAwsRegion, setLlmAwsRegion] = useState('ap-southeast-1');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmModelsText, setLlmModelsText] = useState('');
  const [llmIsDefault, setLlmIsDefault] = useState(true);
  const [llmSaving, setLlmSaving] = useState(false);
  return {
    llmAwsRegion,
    llmProviderType,
    llmModelsText,
    setLlmSaving,
    llmDisplayName,
    llmBaseUrl,
    llmApiKey,
    llmIsDefault,
    setLlmApiKey,
    setLlmDisplayName,
    setLlmBaseUrl,
    setLlmModelsText,
    setShowLlmForm,
    showLlmForm,
    setLlmProviderType,
    setLlmAwsRegion,
    setLlmIsDefault,
    llmSaving,
  };
}
