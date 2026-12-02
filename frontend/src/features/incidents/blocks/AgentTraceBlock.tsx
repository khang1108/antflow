import type { AgentTrace } from './agentTrace';

export function AgentTraceBlock({ traces }: { traces: readonly AgentTrace[] }) {
  if (traces.length === 0) return null;
  return (
    <section className="af-island space-y-3 p-5">
      <div className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="text-xs font-semibold text-zinc-100">Agent Decision Trace</h2>
        <p className="mt-0.5 text-[0.75rem] text-zinc-400">
          Model outputs per attempt and Arbiter judgment
        </p>
      </div>

      <div className="space-y-3">
        {traces.map((trace, index) => (
          <div
            key={`${trace.role}-${trace.attempt}-${index}`}
            className="af-subcard space-y-2.5 p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-zinc-400">
              <span className="font-medium text-zinc-100">
                {trace.role} · attempt {trace.attempt}
              </span>
              {trace.modelId && <span className="font-mono text-zinc-400">{trace.modelId}</span>}
              <span className="font-mono text-zinc-400">
                finish={trace.finishReason}
                {trace.rawFinishReason ? ` (${trace.rawFinishReason})` : ''}
              </span>
              {trace.responseModelId && trace.responseModelId !== trace.modelId && (
                <span className="text-amber-400">served by {trace.responseModelId}</span>
              )}
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle-strong)] border-l-2 border-l-amber-400 bg-[#121217] px-3 py-2 text-[0.75rem] text-zinc-300">
              <span className="font-medium text-zinc-200">Verdict: </span>
              {trace.verdict}
            </div>

            {trace.warnings.length > 0 && (
              <div className="text-[0.75rem] text-amber-400">
                Warnings: {trace.warnings.join(' | ')}
              </div>
            )}

            {trace.steps.map((step, stepIndex) => (
              <details
                key={stepIndex}
                className="rounded-2xl border border-[var(--border-subtle-strong)] bg-[#121217] px-3 py-2"
                open={trace.steps.length <= 2}
              >
                <summary className="cursor-pointer font-mono text-[0.75rem] text-zinc-400 hover:text-zinc-200">
                  Step {stepIndex + 1} · finish={step.finishReason} · {step.toolCalls.length} tool call(s)
                  {step.toolErrors.length > 0 ? ` · ${step.toolErrors.length} error(s)` : ''}
                </summary>
                <div className="mt-2 space-y-2">
                  {step.text.trim() ? (
                    <pre className="whitespace-pre-wrap break-words font-mono text-[0.75rem] text-zinc-300">
                      {step.text}
                    </pre>
                  ) : (
                    <div className="italic text-zinc-400">(no text)</div>
                  )}
                  {step.toolCalls.map((call, callIndex) => (
                    <div key={callIndex} className="font-mono text-[0.75rem]">
                      <span className="text-zinc-200">{call.toolName}</span>
                      <pre className="mt-1 whitespace-pre-wrap break-all text-zinc-400">
                        {call.input}
                      </pre>
                    </div>
                  ))}
                  {step.toolErrors.map((toolError, errorIndex) => (
                    <div key={errorIndex} className="font-mono text-[0.75rem] text-rose-400">
                      {toolError.toolName}: {toolError.error}
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
