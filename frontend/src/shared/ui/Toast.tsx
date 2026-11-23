import { useWorkforceStore } from '@/store/useWorkforceStore';

export function Toast() {
  const toastMessage = useWorkforceStore((s) => s.toastMessage);
  if (!toastMessage) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-5 bottom-5 z-50 max-w-sm rounded-xl border border-[#506078] bg-[#24314a] px-4 py-3 text-xs text-[#eaf1ff] shadow-xl"
    >
      {toastMessage}
    </div>
  );
}
