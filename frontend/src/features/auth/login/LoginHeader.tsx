import { hideBrokenImage } from '@/features/landing/data/hideBrokenImage';
import { MARK_SRC } from '@/features/landing/data/landingContent';
import { Button } from '@/shared/ui/Button';
import { ArrowLeft } from 'lucide-react';

interface LoginHeaderProps {
  onBackToHome: (() => void) | undefined;
  isAdminContext: boolean;
}

export function LoginHeader({ onBackToHome, isAdminContext }: LoginHeaderProps) {
  return (
    <header className="relative z-20 px-4 pt-3.5 sm:px-6">
      <div className="mx-auto flex h-[54px] w-full max-w-[1040px] items-center justify-between gap-4 rounded-full border border-zinc-700/60 bg-[var(--bg-sidebar)]/75 px-3 pl-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md">
        <div className="flex items-center gap-3">
          {onBackToHome ? (
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-2.5 text-left transition-opacity hover:opacity-90"
            >
              <img
                src={MARK_SRC}
                alt=""
                width={15}
                height={24}
                onError={hideBrokenImage}
                className="h-6 w-auto object-contain"
              />
              <span className="text-[1.05rem] font-bold tracking-[-0.02em] text-zinc-100">
                AntFlow
              </span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2.5">
              <img
                src={MARK_SRC}
                alt=""
                width={15}
                height={24}
                onError={hideBrokenImage}
                className="h-6 w-auto object-contain"
              />
              <span className="text-[1.05rem] font-bold tracking-[-0.02em] text-zinc-100">
                AntFlow
              </span>
            </div>
          )}
          <span className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-[#141418] px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-zinc-400 sm:inline-flex">
            {isAdminContext ? 'Admin Portal' : 'Security Console'}
          </span>
        </div>

        {onBackToHome && (
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              size="xs"
              onClick={onBackToHome}
              className="h-8 px-3.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to home
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
