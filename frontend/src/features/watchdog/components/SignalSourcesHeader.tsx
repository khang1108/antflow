import { SAMPLE_OSV_JSON } from '@/features/watchdog/model/signalIntake';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import {
  ShieldCheck
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface SignalSourcesHeaderProps {
  setManualTab: Dispatch<SetStateAction<"osv" | "threat">>;
  setShowRawOsvDisclosure: Dispatch<SetStateAction<boolean>>;
  setRawJson: Dispatch<SetStateAction<string>>;
  isOrgAdmin: boolean;
  setAuditModalOpen: Dispatch<SetStateAction<boolean>>;
}

export function SignalSourcesHeader({
  setManualTab,
  setShowRawOsvDisclosure,
  setRawJson,
  isOrgAdmin,
  setAuditModalOpen,
}: SignalSourcesHeaderProps) {
  return (
    <PageHeader
      title="Signal Sources"
      subtitle="Contextual CVE lookup, autonomous lockfile watchdog, scheduled code audits, and live Shield Gateway monitoring."
      actions={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setManualTab('osv');
              setShowRawOsvDisclosure(true);
              setRawJson(SAMPLE_OSV_JSON);
            }}
          >
            Load Sample OSV
          </Button>
          <Button
            variant="primary"
            disabled={!isOrgAdmin}
            title={isOrgAdmin ? undefined : 'org_admin required'}
            onClick={() => setAuditModalOpen(true)}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            New Code Audit
          </Button>
        </>
      }
    />
  );
}
