import { OnboardRepositoryContent } from '@/features/repositories/onboarding/OnboardRepositoryContent';
import {
  type OnboardTargetResponseDto
} from '@/shared/api/securityApi';
import { Modal } from '@/shared/ui/Modal';
import { useState } from 'react';
import { BusinessInvariantsPanel } from './BusinessInvariantsPanel';
import { CampaignBlackboardPanel } from './CampaignBlackboardPanel';
import { MissedBugsPanel } from './MissedBugsPanel';
import { RulesOfEngagementPanel } from './RulesOfEngagementPanel';

interface OnboardRepositoryModalProps {
  open: boolean;
  editTargetId?: string | null;
  onClose: () => void;
  onOnboarded?: (response: OnboardTargetResponseDto) => void;
}

export function OnboardRepositoryModal({
  open,
  editTargetId = null,
  onClose,
  onOnboarded,
}: OnboardRepositoryModalProps) {
  const [completedTitle, setCompletedTitle] = useState(false);

  const handleClose = () => {
    setCompletedTitle(false);
    onClose();
  };

  const title = completedTitle
    ? 'Onboarding Complete'
    : editTargetId
      ? `Configure CI/CD Pipeline · ${editTargetId}`
      : 'Add Repository (CI/CD Pipeline & .env)';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      maxWidthClassName="max-w-[52rem]"
    >
      {open && (
        <>
          <OnboardRepositoryContent
            key={editTargetId ?? '__new__'}
            editTargetId={editTargetId}
            onClose={handleClose}
            onOnboarded={onOnboarded}
            onCompletedChange={setCompletedTitle}
          />
          {editTargetId && !completedTitle && (
            <>
              <RulesOfEngagementPanel targetId={editTargetId} />
              <BusinessInvariantsPanel targetId={editTargetId} />
              <CampaignBlackboardPanel targetId={editTargetId} />
              <MissedBugsPanel targetId={editTargetId} />
            </>
          )}
        </>
      )}
    </Modal>
  );
}
