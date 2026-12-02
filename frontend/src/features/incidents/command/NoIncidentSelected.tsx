import { Button } from '@/shared/ui/Button';
import type { AppRoute } from '@/store/useAppStore';
import { ArrowLeft } from 'lucide-react';

interface NoIncidentSelectedProps {
  setRoute: (route: AppRoute) => void;
}

export function NoIncidentSelected({ setRoute }: NoIncidentSelectedProps) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-zinc-400">
        No incident selected. Choose an incident from the Incidents queue.
      </p>
      <Button variant="secondary" onClick={() => setRoute('incidents')}>
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Incidents
      </Button>
    </div>
  );
}
