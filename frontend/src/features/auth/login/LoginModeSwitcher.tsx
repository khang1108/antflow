import { cn } from '@/shared/lib/cn';
import { LogIn, UserPlus } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface LoginModeSwitcherProps {
  mode: "signin" | "signup";
  setMode: Dispatch<SetStateAction<"signin" | "signup">>;
  setError: Dispatch<SetStateAction<string | null>>;
  setOauthNotice: Dispatch<SetStateAction<string | null>>;
}

export function LoginModeSwitcher({ mode, setMode, setError, setOauthNotice }: LoginModeSwitcherProps) {
  return (
    <div className="relative my-5 grid grid-cols-2 rounded-full border border-[#26262e] bg-[#15151a] p-1">
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-zinc-100 shadow-[0_4px_14px_rgba(244,244,245,0.18)] transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transition-none',
          mode === 'signup' ? 'translate-x-full' : 'translate-x-0',
        )}
      />
      <button
        type="button"
        onClick={() => {
          setMode('signin');
          setError(null);
          setOauthNotice(null);
        }}
        className={cn(
          'relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs transition-colors duration-150',
          mode === 'signin'
            ? 'font-semibold text-zinc-950'
            : 'font-medium text-zinc-400 hover:text-zinc-100',
        )}
      >
        <LogIn className="h-3.5 w-3.5" />
        Sign In
      </button>
      <button
        type="button"
        onClick={() => {
          setMode('signup');
          setError(null);
          setOauthNotice(null);
        }}
        className={cn(
          'relative z-10 inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs transition-colors duration-150',
          mode === 'signup'
            ? 'font-semibold text-zinc-950'
            : 'font-medium text-zinc-400 hover:text-zinc-100',
        )}
      >
        <UserPlus className="h-3.5 w-3.5" />
        Sign Up
      </button>
    </div>
  );
}
