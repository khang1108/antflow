import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-xl border border-dashed border-[#37455f] px-6 py-16 text-center text-[#8fa0b8]">
      {icon && <div className="mb-3 flex justify-center text-[#9f8cff]">{icon}</div>}
      <strong className="mb-1.5 block text-[15px] text-[#e4ecfa]">{title}</strong>
      <p className="mx-auto max-w-md text-xs leading-relaxed">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
