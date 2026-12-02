import { useState } from 'react';

export function useThreatBulletinDraft() {
  const [bulletinKey, setBulletinKey] = useState('');
  const [bulletinTitle, setBulletinTitle] = useState('');
  const [bulletinSeverity, setBulletinSeverity] = useState<
    'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'
  >('HIGH');
  const [bulletinCwe, setBulletinCwe] = useState('CWE-287');
  const [bulletinSummary, setBulletinSummary] = useState('');
  const [submittingBulletin, setSubmittingBulletin] = useState(false);
  const [bulletinError, setBulletinError] = useState<string | null>(null);


  return {
    bulletinKey,
    setBulletinKey,
    bulletinTitle,
    setBulletinTitle,
    bulletinSeverity,
    setBulletinSeverity,
    bulletinCwe,
    setBulletinCwe,
    bulletinSummary,
    setBulletinSummary,
    submittingBulletin,
    setSubmittingBulletin,
    bulletinError,
    setBulletinError,
  };
}
