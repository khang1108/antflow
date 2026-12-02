import type { OAuthProviderId } from '@contracts/index';

interface LoginOAuthButtonsProps {
  submitting: boolean;
  handleOAuthClick: (providerId: OAuthProviderId, label: string) => Promise<void>;
  OAUTH_BUTTON_CLASS: "inline-flex h-9.5 items-center justify-center gap-2 rounded-full border border-[#2b2b34] bg-[#18181f] px-3 text-xs font-medium text-zinc-200 transition-[transform,background-color,border-color,color] duration-[140ms] ease-[var(--ease-out)] hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-50 active:not-disabled:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-45";
}

export function LoginOAuthButtons({ submitting, handleOAuthClick, OAUTH_BUTTON_CLASS }: LoginOAuthButtonsProps) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <button
        type="button"
        disabled={submitting}
        onClick={() => void handleOAuthClick('google', 'Google')}
        className={OAUTH_BUTTON_CLASS}
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12Z"
          />
          <path
            fill="#34A853"
            d="M3.5 7.4l3.2 2.3C7.6 7.8 9.6 6.4 12 6.4c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4Z"
          />
          <path
            fill="#FBBC05"
            d="M12 21.6c2.6 0 4.8-.9 6.4-2.4l-3-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.2 4.9 5.4 8.8 5.4Z"
          />
          <path
            fill="#4285F4"
            d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.4-2.1 3.1l3 2.4c1.8-1.6 2.8-4.1 2.8-7.8Z"
          />
        </svg>
        <span>Google</span>
      </button>

      <button
        type="button"
        disabled={submitting}
        onClick={() => void handleOAuthClick('github', 'GitHub')}
        className={OAUTH_BUTTON_CLASS}
      >
        <svg className="h-4 w-4 shrink-0 fill-zinc-100" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55v-1.95c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.04-.72.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.76 2.69 1.25 3.34.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.62 1.58.23 2.75.11 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
        </svg>
        <span>GitHub</span>
      </button>
    </div>
  );
}
