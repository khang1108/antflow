import {
  type ImportAdvisoryResponse
} from '@/shared/api/incidentsApi';
import { useState } from 'react';

export function useAdvisoryDraft(
  initialLookupAdvisoryId: string,
  initialRawDisclosureOpen: boolean,
  initialSelectedTargetIds: string[],
) {
  const [lookupAdvisoryId, setLookupAdvisoryId] = useState(initialLookupAdvisoryId);
  const [rawJson, setRawJson] = useState('');
  const [showRawOsvDisclosure, setShowRawOsvDisclosure] = useState(initialRawDisclosureOpen);
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>(initialSelectedTargetIds);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportAdvisoryResponse | null>(null);

  return {
    lookupAdvisoryId,
    setLookupAdvisoryId,
    rawJson,
    setRawJson,
    showRawOsvDisclosure,
    setShowRawOsvDisclosure,
    selectedTargetIds,
    setSelectedTargetIds,
    submitting,
    setSubmitting,
    error,
    setError,
    result,
    setResult,
  };
}
