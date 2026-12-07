import { useState } from 'react';
import { Pill, Loader2 } from 'lucide-react';
import { api } from '../api.js';

export default function OpenFdaQuickAdd({ onChanged, notify, disabled }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const drug = name.trim();
    if (drug.length < 2) return;
    setBusy(true);
    try {
      const r = await api.ingestOpenFda(drug);
      onChanged(`Fetched the real FDA label for ${r.drug.drugName} (${r.drug.genericName}) and ingested ${r.source.chunks} chunks. Knowledge base v${r.knowledgeBaseVersion}.`);
      setName('');
    } catch (err) {
      notify('error', `${err.code}: ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-lg border border-ink-700 bg-ink-850 p-3">
      <label htmlFor="openfda-drug" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
        <Pill size={13} className="text-sky-400" /> Fetch &amp; Ingest Real OpenFDA Drug
      </label>
      <div className="flex gap-1.5">
        <input
          id="openfda-drug"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. rivaroxaban"
          disabled={disabled || busy}
          className="min-w-0 flex-1 rounded-md border border-ink-600 bg-ink-800 px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || busy || name.trim().length < 2}
          className="flex items-center gap-1 rounded-md bg-sky-600 px-2.5 text-xs font-medium text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : 'Add'}
        </button>
      </div>
      <p className="mt-1 text-[10px] text-slate-500">Queries api.fda.gov live, builds a PDF monograph, then embeds it.</p>
    </form>
  );
}
