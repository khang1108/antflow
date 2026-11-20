import type { OfficeActionDefinition } from '../../types';
import { applySitPose } from './animation';

export const sitAction: OfficeActionDefinition = {
  id: 'sit',
  clipKeywords: ['sit', 'chair', 'idle'],
  applyPose: applySitPose,
};
