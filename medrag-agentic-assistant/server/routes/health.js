import { Router } from 'express';

export function healthRouter(services) {
  const r = Router();
  r.get('/', async (_req, res) => {
    const { config: cfg, db, vectorStore } = services;
    if (vectorStore.status.ready) await vectorStore.refreshStats();
    const sqlite = db.healthCheck();
    const totals = db.getKbTotals();
    const vs = vectorStore.status;
    const ok = cfg.llm.configured && vs.ready && sqlite.ok;
    res.json({
      status: ok ? 'ok' : 'degraded',
      uptimeSec: Math.round((Date.now() - services.startedAt) / 1000),
      llm: { provider: cfg.llm.provider, model: cfg.llm.model, configured: cfg.llm.configured, missingKey: cfg.llm.configured ? null : cfg.llm.apiKeyName },
      embeddings: { provider: cfg.embeddings.provider, model: cfg.embeddings.model, dimension: cfg.embeddings.dimension, configured: cfg.embeddings.configured },
      vectorStore: {
        backend: cfg.vectorStore.backend,
        index: cfg.vectorStore.backend === 'local' ? 'local-sqlite' : cfg.pinecone.index,
        ready: vs.ready,
        indexDimension: vs.indexDimension ?? null,
        dimensionMatch: vs.dimensionMatch ?? null,
        metric: vs.metric ?? null,
        vectorCount: vs.vectorCount ?? null,
        error: vs.error,
      },
      pinecone: {
        configured: cfg.vectorStore.backend === 'local' ? cfg.embeddings.configured : cfg.pinecone.configured,
        index: cfg.vectorStore.backend === 'local' ? 'local-sqlite' : cfg.pinecone.index,
        namespace: cfg.pinecone.namespace,
        ready: vs.ready,
        indexDimension: vs.indexDimension ?? null,
        dimensionMatch: vs.dimensionMatch ?? null,
        metric: vs.metric ?? null,
        vectorCount: vs.vectorCount ?? null,
        error: vs.error,
      },
      sqlite,
      langsmith: { enabled: cfg.langsmith.enabled, project: cfg.langsmith.project, tracingRequested: cfg.langsmith.tracingRequested },
      memory: { backend: cfg.memory.backend },
      knowledgeBase: { version: db.getKbVersion(), documents: totals.documents, chunks: totals.chunks, drugs: totals.drugs },
      rag: cfg.rag,
      context: { maxContextTokens: cfg.context.maxContextTokens, responseReserve: cfg.context.responseReserve, summaryMode: cfg.context.summaryMode },
    });
  });
  return r;
}
