import type { OfficeActionDefinition } from '../../types';
import { applyTalkPose } from './animation';

export const talkAction: OfficeActionDefinition = {
  id: 'talk',
  clipKeywords: ['talk', 'wave', 'interact', 'idle'],
  applyPose: applyTalkPose,
};
