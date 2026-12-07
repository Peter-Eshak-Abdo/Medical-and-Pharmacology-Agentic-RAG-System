import { useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Globe, ExternalLink } from 'lucide-react';

export function scoreColor(score) {
  if (score == null) return 'text-sky-300 bg-sky-500/10 border-sky-500/30';
  if (score >= 0.6) return 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30';
  if (score >= 0.45) return 'text-teal-300 bg-teal-500/10 border-teal-500/30';
  return 'text-amber-300 bg-amber-500/10 border-amber-500/30';
}

export default function SourceCards({ sources, highlighted, onHighlight }) {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;
  const isOpen = open || Boolean(highlighted);
  return (
    <div className="mt-3 rounded-lg border border-ink-700 bg-ink-900/60">
      <button
        type="button"
        onClick={() => {
          setOpen(!isOpen);
          if (isOpen) onHighlight(null);
        }}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-slate-400 hover:text-slate-200"
      >
        <BookOpen size={13} className="text-teal-400" />
        Source attribution · {sources.length} {sources.length === 1 ? 'source' : 'sources'}
        <span className="ms-auto">{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
      </button>
      {isOpen && (
        <ul className="space-y-2 border-t border-ink-700 p-2">
          {sources.map((s) => (
            <li
              key={s.id}
              id={`src-${s.id}`}
              className={`rounded-md border p-2.5 transition ${highlighted === s.id ? 'border-teal-400/70 bg-teal-500/5' : 'border-ink-700 bg-ink-850'}`}
            >
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="cite">{s.id}</span>
                {s.origin === 'live_openfda' ? <Globe size={12} className="text-sky-400" /> : null}
                <span className="font-medium text-slate-200">{s.sourceName}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-400">{s.section}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-500">chunk {s.chunkIndex + 1}/{s.totalChunks}</span>
                <span className={`ms-auto rounded border px-1.5 py-0.5 font-mono text-[10px] ${scoreColor(s.score)}`}>
                  {s.score == null ? 'live API' : `cos ${s.score.toFixed(3)}`}
                </span>
              </div>
              <p className="mt-1.5 line-clamp-4 whitespace-pre-line text-xs leading-relaxed text-slate-400">{s.preview}</p>
              {s.url && (
                <a href={s.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-sky-400 hover:underline">
                  openFDA query <ExternalLink size={10} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
