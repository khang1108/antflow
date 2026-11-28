import { useWorkforceStore } from '@/store/useWorkforceStore';

export function Toast() {
  const toastMessage = useWorkforceStore((s) => s.toastMessage);
  if (!toastMessage) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="toast-enter fixed right-5 bottom-5 z-50 max-w-sm rounded-full border border-[#2c2c35] bg-[#16161d]/95 px-4 py-2.5 text-xs text-zinc-100 shadow-[0_14px_32px_rgba(0,0,0,0.65)] backdrop-blur-md"
    >
      {toastMessage}
    </div>
  );
}
