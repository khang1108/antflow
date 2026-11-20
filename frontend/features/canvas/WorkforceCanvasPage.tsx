import { useState } from 'react';
import { VirtualOfficePage } from '../office/VirtualOfficePage';
import { WorkforceFlowCanvas } from './WorkforceFlowCanvas';

export function WorkforceCanvasPage() {
  const [viewMode, setViewMode] = useState<'office' | 'flow'>('office');

  if (viewMode === 'flow') {
    return <WorkforceFlowCanvas onSwitchToOffice={() => setViewMode('office')} />;
  }

  return <VirtualOfficePage onSwitchToFlow={() => setViewMode('flow')} />;
}
