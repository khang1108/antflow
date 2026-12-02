import type { LogicalAction } from '../../model/types';

export function resolveAnchorArrivalAction(
  anchorId: string,
  interactionType: string,
  fallbackAction: LogicalAction,
): LogicalAction {
  if (fallbackAction !== 'idle') return fallbackAction;
  if (
    anchorId.includes('sofa') ||
    anchorId.includes('armchair') ||
    anchorId.includes('beanbag')
  ) {
    return 'sit';
  }
  if (anchorId.includes('arcade')) return 'work';
  if (interactionType === 'collab') return 'talk';
  if (interactionType === 'seat') return 'sit';
  return 'idle';
}
