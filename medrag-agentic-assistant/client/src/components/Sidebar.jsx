import { Plus, Stethoscope } from 'lucide-react';
import SessionList from './SessionList.jsx';
import KnowledgeBasePanel from './KnowledgeBasePanel.jsx';
import FileUploader from './FileUploader.jsx';
import OpenFdaQuickAdd from './OpenFdaQuickAdd.jsx';

export default function Sidebar({ sessions, activeSessionId, onSelectSession, onNewConsultation, onDeleteSession, kb, vectorReady, onKbChanged, notify }) {
  return (
    <aside className="flex w-80 shrink-0 flex-col border-r border-ink-700 bg-ink-900">
      <div className="flex items-center gap-2.5 border-b border-ink-700 px-4 py-3.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500/15 text-teal-400">
          <Stethoscope size={20} />
        </div>
        <div>
          <h1 className="text-sm font-semibold text-slate-100">MedRAG Agentic Assistant</h1>
          <p className="text-[11px] text-slate-500">Clinical pharmacology · ReAct Agentic RAG</p>
        </div>
      </div>
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={onNewConsultation}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-teal-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
          <Plus size={16} /> New Consultation
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
        <SessionList sessions={sessions} activeSessionId={activeSessionId} onSelect={onSelectSession} onDelete={onDeleteSession} />
        <KnowledgeBasePanel kb={kb} onChanged={onKbChanged} notify={notify} vectorReady={vectorReady} />
        <FileUploader onChanged={onKbChanged} notify={notify} disabled={!vectorReady} />
        <OpenFdaQuickAdd onChanged={onKbChanged} notify={notify} disabled={!vectorReady} />
      </div>
    </aside>
  );
}
