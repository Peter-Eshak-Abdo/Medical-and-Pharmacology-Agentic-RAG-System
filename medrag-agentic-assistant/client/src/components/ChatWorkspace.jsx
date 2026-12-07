import { useEffect, useRef, useState } from 'react';
import { SendHorizontal, Loader2, PanelRightOpen, PanelRightClose, ShieldAlert } from 'lucide-react';
import MessageBubble from './MessageBubble.jsx';
import SuggestedQueries from './SuggestedQueries.jsx';

function StatusPill({ health }) {
  if (!health) return <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] text-red-300">API offline</span>;
  const ok = health.status === 'ok';
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] ${ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}
      title={ok ? 'LLM, Pinecone and SQLite ready' : [health.llm?.missingKey && `Missing ${health.llm.missingKey}`, health.pinecone?.error].filter(Boolean).join(' · ')}
    >
      {ok ? `${health.llm.provider} · ${health.llm.model}` : 'Degraded - see Inspector'}
    </span>
  );
}

export default function ChatWorkspace({ title, messages, pending, onSend, selectedId, onSelect, health, kb, inspectorOpen, onToggleInspector }) {
  const [draft, setDraft] = useState('');
  const bottom = useRef(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, pending]);

  const submit = async (text) => {
    const value = (text ?? draft).trim();
    if (!value || pending) return;
    setDraft('');
    const restore = await onSend(value);
    if (restore) setDraft(restore);
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-ink-950">
      <header className="flex items-center gap-3 border-b border-ink-700 px-5 py-3">
        <h2 dir="auto" className="truncate text-sm font-semibold text-slate-100">{title}</h2>
        <StatusPill health={health} />
        <span className="hidden text-[11px] text-slate-500 md:inline">
          KB v{kb.knowledgeBaseVersion} · {kb.totals.documents} docs · {kb.totals.chunks.toLocaleString()} chunks
        </span>
        <button
          type="button"
          onClick={onToggleInspector}
          aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
          className="ms-auto rounded-md p-1.5 text-slate-400 hover:bg-ink-800 hover:text-slate-100"
        >
          {inspectorOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col justify-center gap-8">
            <div className="mx-auto max-w-2xl text-center">
              <h3 className="text-2xl font-semibold text-slate-100">Clinical pharmacology, grounded in real FDA labels</h3>
              <p className="mt-2 text-sm text-slate-400">
                Ask in English or Arabic. The ReAct agent decides when to search the Pinecone knowledge base, list sources, or query the live openFDA API,
                and every claim is cited with its document, section, chunk and cosine score.
              </p>
            </div>
            <SuggestedQueries onPick={submit} disabled={pending} />
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} selected={m.id === selectedId} onSelect={() => onSelect(m.id)} />
            ))}
            {pending && (
              <div className="flex items-center gap-2 ps-11 text-sm text-slate-400">
                <Loader2 size={15} className="animate-spin text-teal-400" /> Reasoning and consulting tools…
              </div>
            )}
            <div ref={bottom} />
          </div>
        )}
      </div>

      <div className="border-t border-ink-700 px-5 py-3">
        <form
          className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-ink-600 bg-ink-900 p-2 focus-within:border-teal-500/60"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={Math.min(6, Math.max(1, draft.split('\n').length))}
            maxLength={4000}
            dir="auto"
            placeholder="Ask about a drug's indications, dosing, contraindications, interactions… (English or العربية)"
            aria-label="Message"
            className="max-h-40 min-h-[2.25rem] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={pending || !draft.trim()}
            aria-label="Send"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-600 text-white hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending ? <Loader2 size={16} className="animate-spin" /> : <SendHorizontal size={16} />}
          </button>
        </form>
        <p className="mx-auto mt-1.5 flex max-w-3xl items-center gap-1 text-[10px] text-slate-600">
          <ShieldAlert size={11} /> Educational and decision-support use only. Verify against current official prescribing information.
        </p>
      </div>
    </main>
  );
}
