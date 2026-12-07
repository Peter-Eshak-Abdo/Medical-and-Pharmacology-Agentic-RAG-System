import { MessageSquare, Trash2 } from 'lucide-react';

export default function SessionList({ sessions, activeSessionId, onSelect, onDelete }) {
  return (
    <section aria-labelledby="sessions-heading">
      <h2 id="sessions-heading" className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Consultations ({sessions.length})
      </h2>
      {sessions.length === 0 ? (
        <p className="px-1 text-xs text-slate-500">No consultations yet. Ask a question to start one.</p>
      ) : (
        <ul className="max-h-56 space-y-0.5 overflow-y-auto">
          {sessions.map((s) => (
            <li key={s.id} className="group flex items-center">
              <button
                type="button"
                onClick={() => onSelect(s.id)}
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition ${
                  s.id === activeSessionId ? 'bg-ink-700 text-slate-100' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'
                }`}
              >
                <MessageSquare size={14} className="shrink-0" />
                <span className="truncate" dir="auto">{s.title}</span>
                <span className="ms-auto shrink-0 text-[10px] text-slate-600">{Math.ceil(s.messageCount / 2)}</span>
              </button>
              <button
                type="button"
                aria-label={`Delete consultation ${s.title}`}
                onClick={() => onDelete(s.id)}
                className="ms-1 rounded p-1 text-slate-600 opacity-0 transition hover:text-red-400 group-hover:opacity-100 focus:opacity-100"
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
