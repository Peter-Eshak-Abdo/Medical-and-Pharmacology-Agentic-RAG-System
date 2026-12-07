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
const status = await vectorStore.init();
const services = {
  config,
  db,
  vectorStore,
  openfda: new OpenFdaClient({ baseUrl: config.openfda.baseUrl, apiKey: config.openfda.apiKey }),
  checkpointer: createCheckpointer(config),
  createModel: () => createChatModel(config.llm),
  startedAt: Date.now(),
};

const app = createApp(services);
const server = app.listen(config.port, () => {
  console.log(`MedRAG API listening on http://localhost:${config.port}`);
  console.log(`  LLM:        ${config.llm.provider}/${config.llm.model} ${config.llm.configured ? '(configured)' : `(MISSING ${config.llm.apiKeyName})`}`);
  console.log(`  Embeddings: ${config.embeddings.provider}/${config.embeddings.model} (${config.embeddings.dimension}-d)`);
  const vecLabel = config.vectorStore.backend === 'local' ? 'VectorDB:   local SQLite (cosine)' : `Pinecone:   index "${config.pinecone.index}"`;
  console.log(`  ${vecLabel} ${status.ready ? `ready, ${status.vectorCount ?? 0} vectors` : `NOT READY - ${status.error}`}`);
  console.log(`  Memory:     ${config.memory.backend}  |  LangSmith: ${config.langsmith.enabled ? `on (${config.langsmith.project})` : 'off'}`);
  console.log(`  KB version: ${db.getKbVersion()} (${db.getKbTotals().documents} documents)`);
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
