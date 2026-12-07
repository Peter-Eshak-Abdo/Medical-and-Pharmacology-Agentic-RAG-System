import { useRef, useState } from 'react';
import { UploadCloud, Loader2 } from 'lucide-react';
import { api } from '../api.js';

const ACCEPT = '.pdf,.txt,.json,.csv';
const MAX_FILES = 10;

export default function FileUploader({ onChanged, notify, disabled }) {
  const input = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const upload = async (fileList) => {
    const files = [...fileList].filter((f) => /\.(pdf|txt|json|csv)$/i.test(f.name)).slice(0, MAX_FILES);
    if (files.length === 0) {
      notify('error', 'Supported file types: PDF, TXT, JSON, CSV');
      return;
    }
    setBusy(true);
    try {
      const r = await api.ingestFiles(files);
      const chunks = r.ingested.reduce((n, x) => n + x.chunks, 0);
      const failed = r.failed.length ? ` ${r.failed.length} failed: ${r.failed.map((f) => f.name).join(', ')}.` : '';
      onChanged(`Ingested ${r.ingested.length} file(s), ${chunks} chunks. Knowledge base v${r.knowledgeBaseVersion}.${failed}`);
    } catch (e) {
      notify('error', `${e.code}: ${e.message}`);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section aria-label="Upload medical documents">
      <div
        role="button"
        tabIndex={0}
        aria-disabled={disabled || busy}
        onClick={() => !disabled && !busy && input.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !disabled && !busy && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled && !busy) upload(e.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-3 py-4 text-center transition ${
          disabled ? 'cursor-not-allowed border-ink-700 opacity-50' : dragging ? 'border-teal-400 bg-teal-500/10' : 'border-ink-600 hover:border-teal-500/60 hover:bg-ink-800'
        }`}
      >
        {busy ? <Loader2 size={20} className="animate-spin text-teal-400" /> : <UploadCloud size={20} className="text-teal-400" />}
        <span className="text-xs font-medium text-slate-300">{busy ? 'Embedding & upserting…' : 'Drop PDF, TXT, JSON or CSV'}</span>
        <span className="text-[10px] text-slate-500">{disabled ? 'Pinecone not configured' : `Up to ${MAX_FILES} files · 20 MB each · chunk 1000/200 · batch 96`}</span>
        <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => upload(e.target.files)} />
      </div>
    </section>
  );
}
