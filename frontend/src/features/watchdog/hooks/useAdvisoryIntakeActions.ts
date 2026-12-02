import type { ImportAdvisoryResponse } from '@/shared/api/incidentsApi';
import {
  incidentsApi
} from '@/shared/api/incidentsApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseAdvisoryIntakeActionsProps {
  setSelectedTargetIds: Dispatch<SetStateAction<string[]>>;
  lookupAdvisoryId: string;
  setError: Dispatch<SetStateAction<string | null>>;
  setResult: Dispatch<SetStateAction<ImportAdvisoryResponse | null>>;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  selectedTargetIds: string[];
  loadAdvisories: () => Promise<void>;
  loadCoverageAndHistory: () => Promise<void>;
  showToast: (message: string) => void;
  rawJson: string;
}

export function useAdvisoryIntakeActions({
  setSelectedTargetIds,
  lookupAdvisoryId,
  setError,
  setResult,
  setSubmitting,
  selectedTargetIds,
  loadAdvisories,
  loadCoverageAndHistory,
  showToast,
  rawJson,
}: UseAdvisoryIntakeActionsProps) {
  const toggleTargetSelection = (targetId: string) => {
    setSelectedTargetIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
    );
  };

  const handleLookupAdvisory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = lookupAdvisoryId.trim();
    if(!trimmed) {
      setError('Enter a CVE or GHSA advisory ID (for example GHSA-jf85-cpcp-j695).');
      return;
    }
    setError(null);
    setResult(null);
    setSubmitting(true);
    try {
      const response = await incidentsApi.lookupAdvisory(
        trimmed,
        selectedTargetIds.length > 0 ? selectedTargetIds : undefined,
      );
      setResult(response);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `Looked up ${response.advisory.advisoryId}: ${response.results.length} target(s) evaluated.`,
      );
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Failed to look up advisory');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRawOsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      setError('Invalid JSON format. Paste a valid OSV advisory JSON object.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await incidentsApi.importAdvisory(
        parsed,
        selectedTargetIds.length > 0 ? selectedTargetIds : undefined,
      );
      setResult(response);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Failed to import advisory');
    } finally {
      setSubmitting(false);
    }
  };

  return { toggleTargetSelection, handleLookupAdvisory, handleSubmitRawOsv };
}
