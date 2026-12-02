import { Button } from '@/shared/ui/Button';
import type { Dispatch, SetStateAction } from 'react';

interface CloseIncidentFormProps {
  handleClose: (e: React.FormEvent) => Promise<void>;
  closeReason: string;
  setCloseReason: Dispatch<SetStateAction<string>>;
  setClosing: Dispatch<SetStateAction<boolean>>;
  busyAction: boolean;
}

export function CloseIncidentForm({ handleClose, closeReason, setCloseReason, setClosing, busyAction }: CloseIncidentFormProps) {
  return (
    <form
      onSubmit={(e) => void handleClose(e)}
      className="disclosure-enter af-island flex flex-wrap items-center gap-2 border-rose-500/35 p-3.5"
    >
      <input
        type="text"
        value={closeReason}
        onChange={(e) => setCloseReason(e.target.value)}
        placeholder="Reason for closing incident (required)"
        className="af-capsule-input min-w-60 flex-1"
      />
      <Button type="button" variant="ghost" onClick={() => setClosing(false)}>
        Cancel
      </Button>
      <Button type="submit" variant="danger-solid" disabled={busyAction || !closeReason.trim()}>
        Confirm Close
      </Button>
    </form>
  );
}
