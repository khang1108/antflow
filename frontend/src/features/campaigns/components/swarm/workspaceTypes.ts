import type { Dispatch } from 'react';
import type {
  CampaignWorkspaceAction,
  CampaignWorkspaceState,
} from '../../model/campaignWorkspace';

export interface WorkspaceProps {
  state: CampaignWorkspaceState;
  dispatch: Dispatch<CampaignWorkspaceAction>;
}
