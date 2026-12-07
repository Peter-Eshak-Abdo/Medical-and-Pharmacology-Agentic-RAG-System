import { useMemo, useState } from 'react';
import { Database, ChevronDown, ChevronRight, Trash2, FileText, Search } from 'lucide-react';
import { api } from '../api.js';

export default function KnowledgeBasePanel({ kb, onChanged, notify, vectorReady }) {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(null);

  const groups = useMemo(() => {
    const term = filter.trim().toLowerCase();
    const map = new Map();
    for (const s of kb.sources) {
      if (term && !`${s.name} ${s.drugName ?? ''} ${s.category ?? ''}`.toLowerCase().includes(term)) continue;
      const key = s.category ?? 'Uncategorized';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(s);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [kb.sources, filter]);

  const remove = async (s) => {
    setBusy(s.id);
    try {
      const r = await api.deleteSource(s.id);
      onChanged(`Removed ${s.name} (${r.vectorsDeleted} vectors). Knowledge base v${r.knowledgeBaseVersion}.`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="kb-heading" className="rounded-lg border border-ink-700 bg-ink-850">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-start" aria-expanded={open}>
        <Database size={15} className="text-teal-400" />
        <h2 id="kb-heading" className="text-xs font-semibold uppercase tracking-wider text-slate-400">Knowledge Base</h2>
        <span className="ms-auto text-[10px] text-slate-500">v{kb.knowledgeBaseVersion}</span>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      <div className="grid grid-cols-3 gap-1 px-3 pb-2 text-center">
        {[
          ['Docs', kb.totals.documents],
          ['Chunks', kb.totals.chunks],
          ['Drugs', kb.totals.drugs],
        ].map(([label, n]) => (
          <div key={label} className="rounded-md bg-ink-800 py-1.5">
            <div className="text-sm font-semibold text-slate-100">{Number(n ?? 0).toLocaleString()}</div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
          </div>
        ))}
      </div>
      {open && (
        <div className="border-t border-ink-700 px-2 py-2">
          <label className="mb-2 flex items-center gap-1.5 rounded-md bg-ink-800 px-2 py-1">
            <Search size={12} className="text-slate-500" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter drugs or documents"
              aria-label="Filter knowledge base"
              className="w-full bg-transparent text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
            />
          </label>
          {kb.sources.length === 0 ? (
            <p className="px-1 text-xs text-slate-500">
              Empty. Run <code className="text-teal-300">npm run fetch:data</code> and <code className="text-teal-300">npm run ingest:data</code>, or upload files below.
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto pe-1">
              {groups.map(([category, items]) => (
                <div key={category}>
                  <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    {category} · {items.length}
                  </div>
                  <ul className="space-y-0.5">
                    {items.map((s) => (
                      <li key={s.id} className="group flex items-center gap-1.5 rounded px-1 py-1 text-xs hover:bg-ink-800" title={`${s.name} · ${s.chunkCount} chunks · ${s.origin}`}>
                        <FileText size={12} className="shrink-0 text-slate-500" />
                        <span className="truncate text-slate-300" dir="auto">{s.drugName || s.name}</span>
                        {s.origin === 'openfda' && <span className="shrink-0 rounded bg-sky-500/15 px-1 text-[9px] font-semibold text-sky-300">FDA</span>}
                        {s.origin === 'reference' && <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-300">REF</span>}
                        {s.origin === 'upload' && <span className="shrink-0 rounded bg-violet-500/15 px-1 text-[9px] font-semibold text-violet-300">UPL</span>}
                        <span className="ms-auto shrink-0 text-[10px] text-slate-600">{s.chunkCount}</span>
                        <button
                          type="button"
                          disabled={!vectorReady || busy === s.id}
                          onClick={() => remove(s)}
                          aria-label={`Remove ${s.name} from the knowledge base`}
                          className="shrink-0 rounded p-0.5 text-slate-600 opacity-0 hover:text-red-400 group-hover:opacity-100 focus:opacity-100 disabled:cursor-not-allowed"
                        >
                          <Trash2 size={11} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
