import {
  type AdvisoryRecordSummary
} from '@/shared/api/incidentsApi';
import { type SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  type RuntimeStatusDto,
  type WatchdogConfigDto,
  type WatchdogCoverageDto,
  type WatchdogPollRunDto
} from '@/shared/api/securityApi';

export interface AdvisoryImportPageProps {
  initialCoverage?: WatchdogCoverageDto | null;
  initialHistory?: WatchdogPollRunDto[];
  initialTargets?: SecurityTargetSummary[];
  initialAdvisories?: AdvisoryRecordSummary[];
  initialRuntimeStatus?: RuntimeStatusDto | null;
  initialWatchdogConfig?: WatchdogConfigDto | null;
  initialRawDisclosureOpen?: boolean;
  initialSelectedTargetIds?: string[];
  initialLookupAdvisoryId?: string;
}
