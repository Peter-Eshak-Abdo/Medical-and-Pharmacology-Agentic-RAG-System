import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { useLocalStorage } from './hooks/useLocalStorage.js';
import Sidebar from './components/Sidebar.jsx';
import ChatWorkspace from './components/ChatWorkspace.jsx';
import InspectorPanel from './components/InspectorPanel.jsx';

export default function App() {
  const [health, setHealth] = useState(null);
  const [kb, setKb] = useState({ sources: [], totals: { documents: 0, chunks: 0, drugs: 0, categories: {} }, knowledgeBaseVersion: 0 });
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useLocalStorage('medrag.activeSession', null);
  const [inspectorOpen, setInspectorOpen] = useLocalStorage('medrag.inspectorOpen', true);
  const [messages, setMessages] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(null);

  const notify = useCallback((type, text) => {
    setNotice({ type, text, at: Date.now() });
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const refreshHealth = useCallback(() => api.health().then(setHealth).catch(() => setHealth(null)), []);
  const refreshKb = useCallback(() => api.sources().then(setKb).catch((e) => notify('error', e.message)), [notify]);
  const refreshSessions = useCallback(() => api.sessions().then((r) => setSessions(r.sessions)).catch((e) => notify('error', e.message)), [notify]);

  useEffect(() => {
    refreshHealth();
    refreshKb();
    refreshSessions();
    const t = setInterval(refreshHealth, 30000);
    return () => clearInterval(t);
  }, [refreshHealth, refreshKb, refreshSessions]);

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      setSelectedId(null);
      return;
    }
    let cancelled = false;
    api
      .session(activeSessionId)
      .then((r) => {
        if (cancelled) return;
        setMessages(r.messages);
        const lastAssistant = [...r.messages].reverse().find((m) => m.role === 'assistant');
        setSelectedId(lastAssistant?.id ?? null);
      })
      .catch((e) => {
        if (cancelled) return;
        if (e.status === 404) setActiveSessionId(null);
        else notify('error', e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, setActiveSessionId, notify]);

  const send = useCallback(
    async (text) => {
      const tempId = `pending-${Date.now()}`;
      setMessages((m) => [...m, { id: tempId, role: 'user', content: text, createdAt: new Date().toISOString() }]);
      setPending(true);
      try {
        const r = await api.chat(text, activeSessionId);
        const assistant = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: r.answer,
          sources: r.sources,
          telemetry: r.telemetry,
          reactSteps: r.reactSteps,
          kbVersion: r.telemetry.kbVersion,
          createdAt: new Date().toISOString(),
        };
        setMessages((m) => [...m, assistant]);
        setSelectedId(assistant.id);
        if (r.sessionId !== activeSessionId) setActiveSessionId(r.sessionId);
        refreshSessions();
      } catch (e) {
        setMessages((m) => m.filter((x) => x.id !== tempId));
        notify('error', `${e.code ?? 'ERROR'}: ${e.message}`);
        return text;
      } finally {
        setPending(false);
      }
      return '';
    },
    [activeSessionId, setActiveSessionId, refreshSessions, notify],
  );

  const newConsultation = () => {
    setActiveSessionId(null);
    setMessages([]);
    setSelectedId(null);
  };

  const deleteSession = async (id) => {
    try {
      await api.deleteSession(id);
      if (id === activeSessionId) newConsultation();
      refreshSessions();
    } catch (e) {
      notify('error', e.message);
    }
  };

  const onKbChanged = (text) => {
    refreshKb();
    refreshHealth();
    if (text) notify('success', text);
  };

  const selected = useMemo(() => messages.find((m) => m.id === selectedId && m.role === 'assistant') ?? null, [messages, selectedId]);
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={setActiveSessionId}
        onNewConsultation={newConsultation}
        onDeleteSession={deleteSession}
        kb={kb}
        vectorReady={Boolean(health?.pinecone?.ready)}
        onKbChanged={onKbChanged}
        notify={notify}
      />
      <ChatWorkspace
        title={activeSession?.title ?? 'New consultation'}
        messages={messages}
        pending={pending}
        onSend={send}
        selectedId={selectedId}
        onSelect={setSelectedId}
        health={health}
        kb={kb}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => setInspectorOpen(!inspectorOpen)}
      />
      {inspectorOpen && <InspectorPanel message={selected} health={health} session={activeSession} onClose={() => setInspectorOpen(false)} />}
      {notice && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 max-w-lg -translate-x-1/2 rounded-lg border px-4 py-2.5 text-sm shadow-xl ${
            notice.type === 'error' ? 'border-red-500/40 bg-red-950/90 text-red-200' : 'border-teal-500/40 bg-teal-950/90 text-teal-100'
          }`}
        >
          {notice.text}
        </div>
      )}
    </div>
  );
}
