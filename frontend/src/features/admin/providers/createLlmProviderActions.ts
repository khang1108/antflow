import {
  integrationsApi,
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto
} from '@/shared/api/integrationsApi';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

export function createLlmProviderActions(
  setLlmError: Dispatch<SetStateAction<string | null>>,
  setTestingProviderId: Dispatch<SetStateAction<string | null>>,
  testModelFor: Record<string, string>,
  setLlmTestResults: Dispatch<SetStateAction<Record<string, TestLlmConnectionResponseDto>>>,
  rotatedKeyValue: string,
  setRotatingKeySaving: Dispatch<SetStateAction<boolean>>,
  setLlmProviders: Dispatch<SetStateAction<PublicLlmProviderDto[]>>,
  setRotatedKeyValue: Dispatch<SetStateAction<string>>,
  setRotatingKeyFor: Dispatch<SetStateAction<string | null>>,
  showToast: (message: string) => void,
) {
  const handleTestLlmProvider = async (id: string) => {
    setLlmError(null);
    setTestingProviderId(id);
    try {
      const result = await integrationsApi.testLlmProvider(id, testModelFor[id]);
      setLlmTestResults((prev) => ({ ...prev, [id]: result }));
    } catch (err) {
      setLlmTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Connection test failed.',
        },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleRotateLlmKey = async (event: FormEvent, id: string) => {
    event.preventDefault();
    const nextKey = rotatedKeyValue.trim();
    if (!nextKey) return;
    setLlmError(null);
    setRotatingKeySaving(true);
    try {
      const res = await integrationsApi.updateLlmProvider(id, { apiKey: nextKey });
      setLlmProviders((prev) => prev.map((entry) => (entry.id === id ? res.provider : entry)));
      setLlmTestResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setRotatedKeyValue('');
      setRotatingKeyFor(null);
      showToast(`Updated key for "${res.provider.displayName}"`);
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to update the API key.');
    } finally {
      setRotatingKeySaving(false);
    }
  };

  const handleSetDefaultLlmProvider = async (id: string) => {
    try {
      await integrationsApi.updateLlmProvider(id, { isDefault: true });
      const listRes = await integrationsApi.listLlmProviders();
      setLlmProviders(listRes.providers);
      showToast('Updated default AI provider.');
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to update default provider.');
    }
  };

  const handleDeleteLlmProvider = async (id: string) => {
    try {
      await integrationsApi.deleteLlmProvider(id);
      setLlmProviders((prev) => prev.filter((p) => p.id !== id));
      showToast('Removed AI provider configuration.');
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to remove AI provider.');
    }
  };
  return { handleSetDefaultLlmProvider, handleDeleteLlmProvider, handleRotateLlmKey, handleTestLlmProvider };
}
