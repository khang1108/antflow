import {
  type SnippetRequest
} from '@/features/fleet/components/snippetRequest';
import {
  type TargetCodeSnippetResponse
} from '@/shared/api/fleetGraphApi';
import { Code2, Lock } from 'lucide-react';

interface RedactedCodePeekProps {
  snippetRequest: SnippetRequest | null;
  loadingSnippet: boolean;
  activeSnippetError: string | null;
  activeSnippet: TargetCodeSnippetResponse | null;
}

export function RedactedCodePeek({
  snippetRequest,
  loadingSnippet,
  activeSnippetError,
  activeSnippet,
}: RedactedCodePeekProps) {
  return (
    <>
      {snippetRequest && (
        <div className="space-y-2" data-testid="redacted-code-peek">
          <div className="flex items-center justify-between font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
            <span className="inline-flex items-center gap-1">
              <Code2 className="h-3.5 w-3.5" />
              Redacted Read-Only Peek
            </span>
            <span className="inline-flex items-center gap-1 text-zinc-400">
              <Lock className="h-3 w-3" />
              ≤ 25 lines
            </span>
          </div>

          {loadingSnippet ? (
            <div className="af-subcard p-3 font-mono text-[0.76rem] text-zinc-400">
              Loading contained source slice…
            </div>
          ) : activeSnippetError ? (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-[0.76rem] text-rose-300">
              {activeSnippetError}
            </div>
          ) : activeSnippet ? (
            <div className="af-subcard overflow-x-auto py-2 font-mono text-[0.76rem]">
              {activeSnippet.lines.map((ln) => {
                const isFocus = ln.lineNumber === activeSnippet.focusLine;
                return (
                  <div
                    key={ln.lineNumber}
                    className={`flex gap-3 px-3 py-0.5 leading-5 ${isFocus ? 'bg-[#fb923c]/15 text-zinc-100' : 'text-zinc-400'
                      }`}
                  >
                    <span className="w-8 shrink-0 text-right text-zinc-400 select-none tabular-nums">
                      {ln.lineNumber}
                    </span>
                    <span className="whitespace-pre">{ln.text || ' '}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}
