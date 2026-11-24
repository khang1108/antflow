import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-12 text-center">
      {icon && <div className="mb-2.5 flex justify-center text-zinc-500">{icon}</div>}
      <strong className="block text-sm font-medium text-zinc-200">{title}</strong>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
