import { useWorkforceStore } from '@/store/useWorkforceStore';

export function Toast() {
  const toastMessage = useWorkforceStore((s) => s.toastMessage);
  if (!toastMessage) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="toast-enter fixed right-5 bottom-5 z-50 max-w-sm rounded-lg border border-zinc-700/90 bg-[#17171b] px-3.5 py-2.5 text-xs text-zinc-100 shadow-2xl shadow-black/60"
    >
      {toastMessage}
    </div>
  );
}
