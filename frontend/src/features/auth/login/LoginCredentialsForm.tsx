import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Lock } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

interface LoginCredentialsFormProps {
  handleSubmit: (event: FormEvent) => Promise<void>;
  mode: "signin" | "signup";
  orgName: string;
  setOrgName: Dispatch<SetStateAction<string>>;
  displayName: string;
  setDisplayName: Dispatch<SetStateAction<string>>;
  email: string;
  setEmail: Dispatch<SetStateAction<string>>;
  password: string;
  setPassword: Dispatch<SetStateAction<string>>;
  error: string | null;
  submitting: boolean;
}

export function LoginCredentialsForm({
  handleSubmit,
  mode,
  orgName,
  setOrgName,
  displayName,
  setDisplayName,
  email,
  setEmail,
  password,
  setPassword,
  error,
  submitting,
}: LoginCredentialsFormProps) {
  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
      <div
        aria-hidden={mode !== 'signup'}
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[var(--ease-out)] motion-reduce:transition-none',
          mode === 'signup'
            ? 'grid-rows-[1fr] opacity-100'
            : 'pointer-events-none grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="-mx-0.5 space-y-3.5 overflow-hidden px-0.5">
          <label className="block space-y-1.5">
            <span className="block text-[0.76rem] font-medium text-zinc-300">
              Workspace / Organization
            </span>
            <input
              type="text"
              required={mode === 'signup'}
              disabled={mode !== 'signup'}
              tabIndex={mode === 'signup' ? 0 : -1}
              placeholder="Acme Engineering"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="af-capsule-input w-full"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="block text-[0.76rem] font-medium text-zinc-300">
              Your Name
            </span>
            <input
              type="text"
              required={mode === 'signup'}
              disabled={mode !== 'signup'}
              tabIndex={mode === 'signup' ? 0 : -1}
              placeholder="Alex Rivera"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="af-capsule-input w-full"
            />
          </label>
        </div>
      </div>

      <label className="block space-y-1.5">
        <span className="block text-[0.76rem] font-medium text-zinc-300">
          Email
        </span>
        <input
          type="email"
          required
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="af-capsule-input w-full"
        />
      </label>

      <label className="block space-y-1.5">
        <span className="block text-[0.76rem] font-medium text-zinc-300">
          Password
        </span>
        <input
          type="password"
          required
          minLength={mode === 'signup' ? 8 : 1}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="af-capsule-input w-full"
        />
      </label>

      {error && (
        <InlineAlert tone="danger">
          {error}
        </InlineAlert>
      )}

      <Button
        type="submit"
        variant="primary"
        size="md"
        disabled={submitting}
        className="mt-2 h-10 w-full text-[0.8125rem]"
      >
        <Lock className="h-3.5 w-3.5" />
        {submitting
          ? 'Authenticating…'
          : mode === 'signup'
            ? 'Create Account & Enter Workspace'
            : 'Sign In'}
      </Button>
    </form>
  );
}
