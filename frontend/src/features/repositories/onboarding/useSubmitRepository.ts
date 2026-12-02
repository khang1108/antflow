import {
  buildOnboardPayload,
  buildUpdateConfigPayload,
  dispatchTargetsUpdated
} from '@/features/repositories/repositories.utils';
import type { RegisteredTargetDto, SkillPackDto } from '@/shared/api/securityApi';
import {
  securityApi,
  type OnboardTargetResponseDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

interface UseSubmitRepositoryProps {
  displayName: string;
  baseBranch: string;
  githubRepo: string;
  pipelineYaml: string;
  envText: string;
  clearEnv: boolean;
  systemEnvText: string;
  clearSystemEnv: boolean;
  repoUrl: string;
  targetId: string;

  setSubmitError: Dispatch<SetStateAction<string | null>>;
  editTargetId: string | null;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  setSecurityTargets: (targets: RegisteredTargetDto[], skillPacks: SkillPackDto[]) => void;
  showToast: (message: string) => void;
  onOnboarded: ((response: OnboardTargetResponseDto) => void) | undefined;
  onClose: () => void;
  setCompleted: Dispatch<SetStateAction<OnboardTargetResponseDto | null>>;
  onCompletedChange: (completed: boolean) => void;
}

export function useSubmitRepository({
  displayName,
  baseBranch,
  githubRepo,
  pipelineYaml,
  envText,
  clearEnv,
  systemEnvText,
  clearSystemEnv,
  repoUrl,
  targetId,
  setSubmitError,
  editTargetId,
  setSubmitting,
  setSecurityTargets,
  showToast,
  onOnboarded,
  onClose,
  setCompleted,
  onCompletedChange,
}: UseSubmitRepositoryProps) {
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    if(editTargetId) {
      const built = buildUpdateConfigPayload({
        displayName,
        baseBranch,
        githubRepo,
        pipelineYaml,
        envText,
        clearEnv,
        systemEnvText,
        clearSystemEnv,
      });
      if(!built.ok) {
        setSubmitError(built.error);
        return;
      }

      setSubmitting(true);
      try {
        const res = await securityApi.updateTargetConfig(editTargetId, built.payload);
        const refreshed = await securityApi.listTargets().catch(() => null);
        if(refreshed) {
          setSecurityTargets(refreshed.targets, refreshed.skillPacks);
        }
        dispatchTargetsUpdated('updated', res.target.targetId);
        showToast(`Updated pipeline & configuration for "${res.target.displayName}"`);
        onOnboarded?.(res);
        onClose();
      } catch(err) {
        setSubmitError(
          err instanceof Error ? err.message : 'Failed to update target configuration.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const built = buildOnboardPayload({
      repoUrl,
      targetId,
      displayName,
      baseBranch,
      githubRepo,
      pipelineYaml,
      envText,
    });
    if(!built.ok) {
      setSubmitError(built.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await securityApi.onboardTarget(built.payload);
      const refreshed = await securityApi.listTargets().catch(() => null);
      if(refreshed) {
        setSecurityTargets(refreshed.targets, refreshed.skillPacks);
      }
      setCompleted(res);
      onCompletedChange(true);
      dispatchTargetsUpdated('onboarded', res.target.targetId);
      showToast(`Onboarded "${res.target.displayName}" & provisioned 3D service pod`);
      onOnboarded?.(res);
    } catch(err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to onboard repository.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return { handleSubmit };
}
