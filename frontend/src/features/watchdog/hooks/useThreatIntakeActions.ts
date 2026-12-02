import {
  securityApi,
  type ThreatBulletinDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseThreatIntakeActionsProps {
  setBulletinError: Dispatch<SetStateAction<string | null>>;
  setSubmittingBulletin: Dispatch<SetStateAction<boolean>>;
  bulletinKey: string;
  bulletinTitle: string;
  bulletinSeverity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  bulletinCwe: string;
  bulletinSummary: string;
  setBulletins: Dispatch<SetStateAction<ThreatBulletinDto[]>>;
  showToast: (message: string) => void;
  setBulletinKey: Dispatch<SetStateAction<string>>;
  setBulletinTitle: Dispatch<SetStateAction<string>>;
  setBulletinSummary: Dispatch<SetStateAction<string>>;
}

export function useThreatIntakeActions({
  setBulletinError,
  setSubmittingBulletin,
  bulletinKey,
  bulletinTitle,
  bulletinSeverity,
  bulletinCwe,
  bulletinSummary,
  setBulletins,
  showToast,
  setBulletinKey,
  setBulletinTitle,
  setBulletinSummary,
}: UseThreatIntakeActionsProps) {
  const handleSubmitBulletin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulletinError(null);
    setSubmittingBulletin(true);
    try {
      const res = await securityApi.submitWatchdogBulletin({
        bulletinKey: bulletinKey.trim() || undefined,
        title: bulletinTitle.trim() || undefined,
        severity: bulletinSeverity,
        cweId: bulletinCwe.trim() || undefined,
        summary: bulletinSummary.trim() || undefined,
      });
      const bulRes = await securityApi.listWatchdogBulletins();
      setBulletins(bulRes.bulletins);
      const opened = res.huntRuns.filter((r) => r.outcome === 'incident_opened').length;
      const label = res.bulletin?.bulletinKey ?? (bulletinKey.trim() || 'bulletin');
      showToast(`Hunted ${label}: ${opened} incident(s) opened.`);
      setBulletinKey('');
      setBulletinTitle('');
      setBulletinSummary('');
    } catch(err) {
      setBulletinError(err instanceof Error ? err.message : 'Failed to submit threat bulletin');
    } finally {
      setSubmittingBulletin(false);
    }
  };

  const handleRunPreset = async (presetKey: string) => {
    setBulletinError(null);
    setSubmittingBulletin(true);
    try {
      const res = await securityApi.submitWatchdogBulletin({ presetKey });
      const bulRes = await securityApi.listWatchdogBulletins();
      setBulletins(bulRes.bulletins);
      const opened = res.huntRuns.filter((r) => r.outcome === 'incident_opened').length;
      const label = res.bulletin?.bulletinKey ?? presetKey;
      showToast(`Hunted ${label}: ${opened} incident(s) opened.`);
    } catch(err) {
      setBulletinError(err instanceof Error ? err.message : 'Failed to run preset');
    } finally {
      setSubmittingBulletin(false);
    }
  };

  return { handleSubmitBulletin, handleRunPreset };
}
