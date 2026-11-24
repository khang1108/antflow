import { Brain } from 'lucide-react';
import type { AgentTrace } from './agentTrace';

export function AgentTraceBlock({ traces }: { traces: readonly AgentTrace[] }) {
  if (traces.length === 0) return null;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#0c1424]/90 p-5 shadow-lg shadow-black/20">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 ring-1 ring-rose-500/25">
          <Brain className="h-4 w-4 text-rose-400" />
        </div>
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">Agent Decision Trace</h2>
          <p className="text-[11px] text-slate-400">What the model returned in each attempt and how the Arbiter judged it</p>
        </div>
      </div>

      {traces.map((trace, index) => (
        <div
          key={`${trace.role}-${trace.attempt}-${index}`}
          className="flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#080e1a]/80 p-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <span className="font-semibold text-white">
              {trace.role} · attempt {trace.attempt}
            </span>
            {trace.modelId && <span className="text-slate-400">{trace.modelId}</span>}
            <span className="rounded border border-white/10 px-1.5 py-0.5 font-mono">
              finish={trace.finishReason}
              {trace.rawFinishReason ? ` (${trace.rawFinishReason})` : ''}
            </span>
            {trace.responseModelId && trace.responseModelId !== trace.modelId && (
              <span className="text-amber-300">served by {trace.responseModelId}</span>
            )}
          </div>

          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-2 text-amber-200">
            <span className="font-semibold">Verdict: </span>
            {trace.verdict}
          </div>

          {trace.warnings.length > 0 && (
            <div className="text-amber-300">Warnings: {trace.warnings.join(' | ')}</div>
          )}

          {trace.steps.map((step, stepIndex) => (
            <details key={stepIndex} className="rounded-lg border border-white/[0.06] p-2" open={trace.steps.length <= 2}>
              <summary className="cursor-pointer text-[11px] text-slate-400">
                Step {stepIndex + 1} · finish={step.finishReason} · {step.toolCalls.length} tool call(s)
                {step.toolErrors.length > 0 ? ` · ${step.toolErrors.length} tool error(s)` : ''}
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                {step.text.trim() ? (
                  <pre className="whitespace-pre-wrap break-words font-mono text-[11px] text-slate-200">{step.text}</pre>
                ) : (
                  <div className="italic text-slate-500">(no text)</div>
                )}
                {step.toolCalls.map((call, callIndex) => (
                  <div key={callIndex} className="font-mono text-[11px]">
                    <span className="text-sky-300">{call.toolName}</span>
                    <pre className="mt-1 whitespace-pre-wrap break-all text-slate-400">{call.input}</pre>
                  </div>
                ))}
                {step.toolErrors.map((toolError, errorIndex) => (
                  <div key={errorIndex} className="font-mono text-[11px] text-rose-300">
                    {toolError.toolName}: {toolError.error}
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      ))}
    </section>
  );
}
