import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClassName?: string;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidthClassName = 'max-w-[38rem]',
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-40 grid place-items-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'modal-dialog-enter max-h-[90dvh] w-full overflow-y-auto rounded-[24px] border border-[var(--border-input)] bg-[#121217] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.05)]',
          maxWidthClassName,
        )}
      >
        <div className="mb-4 flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
          <h2 className="text-sm font-semibold tracking-tight text-zinc-100">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="grid h-8 w-8 place-items-center rounded-full border border-[var(--border-input)] bg-[#18181f] text-zinc-400 transition-colors hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
