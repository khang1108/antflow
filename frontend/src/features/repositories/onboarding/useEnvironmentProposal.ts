import { buildProposedLiteralEnvLines } from '@/features/repositories/onboarding/environmentDiff';
import { dispatchTargetsUpdated } from '@/features/repositories/repositories.utils';
import {
  securityApi,
  type EnvironmentProposalResponseDto,
  type EnvironmentProposalStateDto,
  type EnvironmentSetupStatusDto,
} from '@/shared/api/securityApi';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

export const ENVIRONMENT_PROPOSAL_STATUS_LABELS: Record<EnvironmentSetupStatusDto, string> = {
  running: 'Setting up environment…',
  ready: 'Environment ready to review',
  failed: 'Environment needs a human',
  applied: 'Proposed environment saved',
};

export function getEnvironmentProposalStatusLabel(status: EnvironmentSetupStatusDto): string {
  return ENVIRONMENT_PROPOSAL_STATUS_LABELS[status];
}

export function sanitizeEnvironmentLog(raw: string | null): string {
  if (!raw) return '';
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 27 && raw[i + 1] === '[') {
      i += 2;
      while (i < raw.length && (raw.charCodeAt(i) < 64 || raw.charCodeAt(i) > 126)) i += 1;
      continue;
    }
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) {
      out += raw[i] ?? '';
    }
  }
  return out.trim();
}

export interface ApplyProposalDraftInput {
  proposal: EnvironmentProposalStateDto;
  existingEnvKeys: readonly string[];
  envText: string;
  setPipelineYaml: (yaml: string) => void;
  setYamlTouched: (touched: boolean) => void;
  setEnvText: (text: string) => void;
}

export interface ApplyProposalDraftResult {
  stagedYaml: boolean;
  stagedEnv: boolean;
  missingEnvKeys: string[];
}

export function applyProposalDraft({
  proposal,
  existingEnvKeys,
  envText,
  setPipelineYaml,
  setYamlTouched,
  setEnvText,
}: ApplyProposalDraftInput): ApplyProposalDraftResult {
  let stagedYaml = false;
  let stagedEnv = false;
  if (proposal.proposedPipelineYaml) {
    setPipelineYaml(proposal.proposedPipelineYaml);
    setYamlTouched(true);
    stagedYaml = true;
  }
  if (!envText.trim() && proposal.plan) {
    const lines = buildProposedLiteralEnvLines(proposal.plan, existingEnvKeys);
    if (lines) {
      setEnvText(lines);
      stagedEnv = true;
    }
  }
  return { stagedYaml, stagedEnv, missingEnvKeys: proposal.missingEnvKeys };
}

export interface UseEnvironmentProposalOptions {
  editTargetId: string | null;
  existingEnvKeys: string[];
  envText: string;
  setPipelineYaml: Dispatch<SetStateAction<string>>;
  setYamlTouched: Dispatch<SetStateAction<boolean>>;
  setEnvText: Dispatch<SetStateAction<string>>;
}

export function useEnvironmentProposal(options: UseEnvironmentProposalOptions) {
  const { editTargetId, existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText } = options;
  const [data, setData] = useState<EnvironmentProposalResponseDto | null>(null);
  const [errorState, setErrorState] = useState<{ targetId: string; message: string } | null>(null);
  const [showingTarget, setShowingTarget] = useState<string | null>(null);
  const [rerunning, setRerunning] = useState(false);

  const stagedTargetRef = useRef<string | null>(null);
  const draftRef = useRef({ existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText });

  useEffect(() => {
    draftRef.current = { existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText };
  }, [existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText]);

  const applyResponse = useCallback((targetId: string, res: EnvironmentProposalResponseDto) => {
    setData(res);
    setErrorState(null);
    if (res.proposal?.status === 'ready' && res.proposal.proposedPipelineYaml && stagedTargetRef.current !== targetId) {
      stagedTargetRef.current = targetId;
      applyProposalDraft({ proposal: res.proposal, ...draftRef.current });
      setShowingTarget(targetId);
    }
  }, []);

  useEffect(() => {
    if (!editTargetId) return;
    let cancelled = false;
    void securityApi
      .getEnvironmentProposal(editTargetId)
      .then((res) => { if (!cancelled) applyResponse(editTargetId, res); })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorState({ targetId: editTargetId, message: err instanceof Error ? err.message : 'Failed to load environment proposal.' });
        }
      });
    return () => { cancelled = true; };
  }, [editTargetId, applyResponse]);

  const currentData = editTargetId && data?.targetId === editTargetId ? data : null;
  const isRunning = currentData?.proposal?.status === 'running';

  useEffect(() => {
    if (!editTargetId || !isRunning) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void securityApi
        .getEnvironmentProposal(editTargetId)
        .then((res) => { if (!cancelled) applyResponse(editTargetId, res); })
        .catch(() => undefined);
    }, 3000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [editTargetId, isRunning, applyResponse]);

  const applyProposed = useCallback(() => {
    if (!editTargetId || !currentData?.proposal?.proposedPipelineYaml) return;
    applyProposalDraft({ proposal: currentData.proposal, existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText });
    setShowingTarget(editTargetId);
  }, [editTargetId, currentData, existingEnvKeys, envText, setPipelineYaml, setYamlTouched, setEnvText]);

  const keepSaved = useCallback(() => {
    if (!currentData) return;
    setPipelineYaml(currentData.savedPipelineYaml);
    setYamlTouched(true);
    setShowingTarget(null);
  }, [currentData, setPipelineYaml, setYamlTouched]);

  const rerunSetup = useCallback(async () => {
    if (!editTargetId || rerunning) return;
    setRerunning(true);
    setErrorState(null);
    try {
      const res = await securityApi.rerunEnvironmentAgent(editTargetId);
      stagedTargetRef.current = null;
      setShowingTarget(null);
      setData((prev) =>
        prev && prev.targetId === editTargetId
          ? { ...prev, proposal: res.proposal }
          : { targetId: res.targetId, proposal: res.proposal, savedPipelineYaml: '', savedEnvKeys: [...existingEnvKeys] },
      );
      dispatchTargetsUpdated('updated', editTargetId);
    } catch (err: unknown) {
      setErrorState({ targetId: editTargetId, message: err instanceof Error ? err.message : 'Failed to re-run environment setup.' });
    } finally {
      setRerunning(false);
    }
  }, [editTargetId, rerunning, existingEnvKeys]);

  const error = editTargetId && errorState?.targetId === editTargetId ? errorState.message : null;
  const loading = Boolean(editTargetId) && currentData === null && error === null;
  const showingProposal = Boolean(editTargetId) && showingTarget === editTargetId;

  return { data: currentData, loading, error, rerunning, showingProposal, applyProposed, keepSaved, rerunSetup };
}
