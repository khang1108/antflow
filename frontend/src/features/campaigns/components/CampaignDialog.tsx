import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '@/shared/ui/Modal';

// Local focus trap/restore around the existing shared modal; no global modal rewrite.
export function CampaignDialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const focusable = () => [...(root.current?.querySelectorAll<HTMLElement>('button, input, select, textarea, summary, a[href], [tabindex="0"]') ?? [])]
      .filter((element) => !element.hasAttribute('disabled') && element.getClientRects().length > 0);
    const frame = requestAnimationFrame(() => focusable()[0]?.focus());
    const trap = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = focusable(); const first = items[0]; const last = items.at(-1);
      if (!items.length) { event.preventDefault(); return; }
      if (!root.current?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('keydown', trap); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [open]);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(<div ref={root} className="campaign-ui"><Modal open={open} title={title} onClose={onClose}><div className="campaign-command-panel">{children}</div></Modal></div>, document.body);
}
