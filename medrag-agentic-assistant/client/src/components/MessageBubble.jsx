import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bot, User, Activity } from 'lucide-react';
import SourceCards from './SourceCards.jsx';

// Turn [S1] citation tags into links that the custom renderer shows as clickable chips.
const linkCitations = (text) => text.replace(/\[S(\d+)\](?!\()/g, '[S$1](#cite-S$1)');

export default function MessageBubble({ message, selected, onSelect }) {
  const [highlighted, setHighlighted] = useState(null);
  const isUser = message.role === 'user';
  const content = useMemo(() => (isUser ? message.content : linkCitations(message.content)), [message.content, isUser]);

  const components = useMemo(
    () => ({
      a: ({ href, children }) => {
        if (href?.startsWith('#cite-')) {
          const id = href.slice(6);
          return (
            <button
              type="button"
              className="cite"
              title={`Show source ${id}`}
              onClick={() => {
                setHighlighted(id);
                setTimeout(() => document.getElementById(`src-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
              }}
            >
              {children}
            </button>
          );
        }
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      },
    }),
    [],
  );

  if (isUser) {
    return (
      <div className="flex justify-end gap-3">
        <div dir="auto" className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-teal-700/30 px-4 py-2.5 text-sm text-slate-100">
          {message.content}
        </div>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-700 text-slate-300">
          <User size={16} />
        </div>
      </div>
    );
  }

  const t = message.telemetry;
  return (
    <div className="flex gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-500/15 text-teal-400">
        <Bot size={16} />
      </div>
      <div className={`min-w-0 flex-1 rounded-2xl rounded-tl-sm border px-4 py-3 ${selected ? 'border-teal-600/40 bg-ink-850' : 'border-ink-700 bg-ink-900'}`}>
        <div dir="auto" className="prose-med text-slate-300">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
            {content}
          </ReactMarkdown>
        </div>
        <SourceCards sources={message.sources} highlighted={highlighted} onHighlight={setHighlighted} />
        {t && (
          <button
            type="button"
            onClick={onSelect}
            className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-teal-300"
            title="Show this answer in the Observability & RAG Inspector"
          >
            <Activity size={12} />
            {t.totalTokens?.toLocaleString()} tokens · {(t.latencyMs / 1000).toFixed(1)} s · ${t.costUsd?.toFixed(5)} · {t.toolCalls} tool call{t.toolCalls === 1 ? '' : 's'}
            {t.staleHistoryRefreshed ? ' · KB refreshed' : ''}
          </button>
        )}
      </div>
    </div>
  );
}
