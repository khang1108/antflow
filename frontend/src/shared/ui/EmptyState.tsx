import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-[20px] border border-dashed border-[var(--border-input)] bg-[#131318]/75 px-6 py-12 text-center">
      {icon && (
        <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full border border-[var(--border-input)] bg-[#18181f] text-zinc-400">
          {icon}
        </div>
      )}
      <strong className="block text-sm font-medium text-zinc-200">{title}</strong>
      {description && (
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
