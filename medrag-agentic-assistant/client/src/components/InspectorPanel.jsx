import { useState } from 'react';
import { Activity, X, Brain, Wrench, FileSearch, CheckCircle2, ExternalLink, Gauge, Clock, Coins, Cpu, ChevronDown, ChevronRight, Server } from 'lucide-react';

const STEP_META = {
  thought: { icon: Brain, label: 'Thought', color: 'text-violet-300' },
  tool_call: { icon: Wrench, label: 'Action', color: 'text-sky-300' },
  tool_result: { icon: FileSearch, label: 'Observation', color: 'text-amber-300' },
  final: { icon: CheckCircle2, label: 'Final answer', color: 'text-emerald-300' },
};

function Stat({ icon: Icon, label, value, sub }) {
  return (
    <div className="rounded-lg border border-ink-700 bg-ink-850 p-2.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
        <Icon size={11} /> {label}
      </div>
      <div className="mt-0.5 font-mono text-sm text-slate-100">{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  );
}

function Step({ step }) {
  const [open, setOpen] = useState(step.type !== 'tool_result');
  const meta = STEP_META[step.type] ?? STEP_META.thought;
  const Icon = meta.icon;
  const body = step.type === 'tool_call' ? JSON.stringify(step.input, null, 2) : step.type === 'tool_result' ? step.output : step.content;
  return (
    <li className="relative ps-6">
      <span className={`absolute start-0 top-0.5 ${meta.color}`}>
        <Icon size={14} />
      </span>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 text-start text-xs" aria-expanded={open}>
        <span className={`font-semibold ${meta.color}`}>{meta.label}</span>
        {step.tool && <code className="truncate text-[11px] text-slate-400">{step.tool}</code>}
        {step.latencyMs != null && <span className="ms-auto shrink-0 font-mono text-[10px] text-slate-500">{step.latencyMs} ms</span>}
        {open ? <ChevronDown size={12} className="shrink-0 text-slate-600" /> : <ChevronRight size={12} className="shrink-0 text-slate-600" />}
      </button>
      {open && body && (
        <pre dir="auto" className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-ink-950 p-2 font-mono text-[10.5px] leading-relaxed text-slate-400">
          {body}
        </pre>
      )}
    </li>
  );
}

function HealthBlock({ health }) {
  if (!health) return <p className="text-xs text-red-300">The API is not reachable. Start it with npm run dev.</p>;
  const vecBackendLabel = health.vectorStore?.backend === 'local' ? 'Vector DB' : 'Pinecone';
  const rows = [
    ['LLM', `${health.llm.provider} / ${health.llm.model}`, health.llm.configured, health.llm.missingKey && `missing ${health.llm.missingKey}`],
    ['Embeddings', `${health.embeddings.model} (${health.embeddings.dimension}-d)`, health.embeddings.configured, null],
    [vecBackendLabel, `${health.pinecone.index}${health.pinecone.vectorCount != null ? ` · ${health.pinecone.vectorCount.toLocaleString()} vectors` : ''}`, health.pinecone.ready, health.pinecone.error],
    ['Memory', `${health.memory.backend === 'sqlite' ? 'SqliteSaver (persistent)' : 'MemorySaver (RAM)'}`, true, null],
    ['LangSmith', health.langsmith.enabled ? `tracing → ${health.langsmith.project}` : 'tracing off', health.langsmith.enabled, null],
  ];
  return (
    <ul className="space-y-1.5">
      {rows.map(([k, v, ok, err]) => (
        <li key={k} className="text-xs">
          <div className="flex items-center gap-2">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${ok ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className="w-20 shrink-0 text-slate-500">{k}</span>
            <span className="truncate text-slate-300" title={v}>{v}</span>
          </div>
          {err && <div className="ms-3.5 mt-0.5 text-[10px] text-amber-300/80">{err}</div>}
        </li>
      ))}
    </ul>
  );
}

export default function InspectorPanel({ message, health, session, onClose }) {
  const t = message?.telemetry;
  const ctx = t?.contextWindow;
  const pct = Math.min(100, ctx?.percent ?? 0);
  const barColor = pct > 85 ? 'bg-red-500' : pct > 60 ? 'bg-amber-400' : 'bg-teal-400';
  return (
    <aside className="flex w-96 shrink-0 flex-col border-l border-ink-700 bg-ink-900" aria-label="Observability and RAG Inspector">
      <div className="flex items-center gap-2 border-b border-ink-700 px-4 py-3.5">
        <Activity size={16} className="text-teal-400" />
        <h2 className="text-sm font-semibold text-slate-100">Observability &amp; RAG Inspector</h2>
        <button type="button" onClick={onClose} aria-label="Close inspector" className="ms-auto rounded p-1 text-slate-500 hover:text-slate-200">
          <X size={16} />
        </button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {!t ? (
          <p className="text-xs text-slate-500">Ask a question to see the ReAct trace, token usage, context-window usage, latency, cost and the LangSmith trace for that answer.</p>
        ) : (
          <>
            <section className="grid grid-cols-2 gap-2">
              <Stat icon={Cpu} label="Tokens" value={t.totalTokens.toLocaleString()} sub={`in ${t.inputTokens.toLocaleString()} · out ${t.outputTokens.toLocaleString()}`} />
              <Stat icon={Coins} label="Est. cost" value={`$${t.costUsd.toFixed(5)}`} sub={t.pricingKnown ? t.model : 'set LLM_PRICE_* for this model'} />
              <Stat icon={Clock} label="Latency" value={`${t.latencyMs.toLocaleString()} ms`} sub={`${t.llmCalls} LLM calls · ${t.toolCalls} tool calls`} />
              <Stat icon={Server} label="Knowledge base" value={`v${t.kbVersion}`} sub={t.staleHistoryRefreshed ? 'stale history refreshed' : t.embeddingModel} />
            </section>

            {ctx && (
              <section className="rounded-lg border border-ink-700 bg-ink-850 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
                  <Gauge size={11} /> Context window (peak model call)
                  <span className="ms-auto font-mono normal-case text-slate-300">{ctx.usedTokens.toLocaleString()} / {ctx.maxTokens.toLocaleString()}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-ink-700" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className={`h-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
                  <span>{pct}% used</span>
                  <span>budget {ctx.budgetTokens?.toLocaleString()}</span>
                  <span>compressed tool outputs: {ctx.compressedToolOutputs}</span>
                  <span>summarized turns: {ctx.summarizedTurns}{ctx.summarized ? ` (${ctx.summaryMode} now)` : ''}</span>
                  {ctx.truncatedToolOutputs > 0 && <span className="text-amber-300">truncated outputs: {ctx.truncatedToolOutputs}</span>}
                  {ctx.supersededAnswers > 0 && <span className="text-sky-300">superseded "not found": {ctx.supersededAnswers}</span>}
                </div>
              </section>
            )}

            <section>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">ReAct trace ({message.reactSteps?.length ?? 0} steps)</h3>
              <ol className="space-y-2.5 border-s border-ink-700 ps-2">
                {(message.reactSteps ?? []).map((s) => (
                  <Step key={s.index} step={s} />
                ))}
              </ol>
            </section>

            <section className="rounded-lg border border-ink-700 bg-ink-850 p-3 text-xs">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">LangSmith</div>
              {t.langsmith?.enabled ? (
                t.langsmith.url ? (
                  <a href={t.langsmith.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-300 hover:underline">
                    Open trace in {t.langsmith.project} <ExternalLink size={11} />
                  </a>
                ) : (
                  <span className="text-slate-400">Traced to project “{t.langsmith.project}” · run id <code className="text-[10px]">{t.langsmith.runId}</code></span>
                )
              ) : (
                <span className="text-slate-500">Tracing disabled. Set LANGSMITH_TRACING=true and LANGSMITH_API_KEY in .env.</span>
              )}
            </section>
          </>
        )}

        {session && (
          <section className="rounded-lg border border-ink-700 bg-ink-850 p-3 text-xs text-slate-400">
            <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Session totals</div>
            {session.totalTokens.toLocaleString()} tokens · ${session.totalCostUsd.toFixed(5)} · {session.messageCount} messages
            {session.hasSummary ? ' · has clinical summary' : ''}
          </section>
        )}

        <section>
          <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">System health</h3>
          <HealthBlock health={health} />
          {health && (
            <p className="mt-2 text-[10px] text-slate-600">
              RAG: chunk {health.rag.chunkSize}/{health.rag.chunkOverlap} · batch {health.rag.batchSize} · topK {health.rag.topK} · threshold {health.rag.scoreThreshold}
            </p>
          )}
        </section>
      </div>
    </aside>
  );
}
