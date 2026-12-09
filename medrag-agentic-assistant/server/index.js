// Server entry point: config -> SQLite -> Pinecone health -> checkpointer -> Express.
import fs from 'node:fs';
import { config } from './config.js';
import { openDatabase } from './db.js';
import { MedicalVectorStore } from './vectorStore.js';
import { OpenFdaClient } from './openfda.js';
import { createCheckpointer } from './agent.js';
import { createChatModel } from './llm.js';
import { createApp } from './app.js';

fs.mkdirSync(config.paths.dataDir, { recursive: true });
const db = openDatabase(config.paths.sqliteFile);
const vectorStore = new MedicalVectorStore(config);
let vectorStoreInit = null;
const services = {
  config,
  db,
  vectorStore,
  get vectorStoreInit() {
    return vectorStoreInit;
  },
  openfda: new OpenFdaClient({ baseUrl: config.openfda.baseUrl, apiKey: config.openfda.apiKey }),
  checkpointer: createCheckpointer(config),
  createModel: () => createChatModel(config.llm),
  startedAt: Date.now(),
};

const app = createApp(services);
const server = app.listen(config.port, config.host, () => {
  console.log(`MedRAG API listening on http://${config.host}:${config.port}`);
  console.log(`  LLM:        ${config.llm.provider}/${config.llm.model} ${config.llm.configured ? '(configured)' : `(MISSING ${config.llm.apiKeyName})`}`);
  console.log(`  Embeddings: ${config.embeddings.provider}/${config.embeddings.model} (${config.embeddings.dimension}-d)`);
  console.log(`  Memory:     ${config.memory.backend}  |  LangSmith: ${config.langsmith.enabled ? `on (${config.langsmith.project})` : 'off'}`);
  console.log(`  KB version: ${db.getKbVersion()} (${db.getKbTotals().documents} documents)`);
});
// Match Render's load balancer idle timeout to prevent intermittent 502s.
server.keepAliveTimeout = 120_000;
server.headersTimeout = 120_000;

// Initialize the vector store asynchronously after binding the port so PaaS port checks (e.g. Render) succeed immediately.
vectorStoreInit = vectorStore.init().then((status) => {
  const vecLabel = config.vectorStore.backend === 'local' ? 'VectorDB:   local SQLite (cosine)' : `Pinecone:   index "${config.pinecone.index}"`;
  console.log(`  ${vecLabel} ${status.ready ? `ready, ${status.vectorCount ?? 0} vectors` : `NOT READY - ${status.error}`}`);
  return status;
});

const shutdown = (signal) => {
  console.log(`\n${signal} received, shutting down`);
  server.close(() => {
    vectorStore.close?.();
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
