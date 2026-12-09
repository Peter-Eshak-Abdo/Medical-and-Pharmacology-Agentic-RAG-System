import { describe, it, expect, beforeAll } from 'vitest';
import path from 'node:path';
import request from 'supertest';
import { buildConfig } from '../config.js';
import { openDatabase } from '../db.js';
import { MedicalVectorStore } from '../vectorStore.js';
import { OpenFdaClient } from '../openfda.js';
import { createCheckpointer } from '../agent.js';
import { createChatModel } from '../llm.js';
import { createApp } from '../app.js';
import { searchSchema, liveSchema, listSchema } from '../tools.js';
import { tmpDir } from './helpers.js';

// The API is exercised with credentials deliberately removed, i.e. in the documented degraded mode, so these
// tests never depend on (or fake) LLM/Pinecone responses.
let app;
let services;
beforeAll(async () => {
  const dir = tmpDir();
  const cfg = buildConfig({
    DATA_DIR: dir,
    LLM_PROVIDER: 'openai',
    OPENAI_API_KEY: '',
    PINECONE_API_KEY: '',
    LANGSMITH_TRACING: 'false',
  });
  const vectorStore = new MedicalVectorStore(cfg);
  await vectorStore.init();
  services = {
    config: cfg,
    db: openDatabase(path.join(dir, 'medrag.sqlite')),
    vectorStore,
    openfda: new OpenFdaClient({ baseUrl: cfg.openfda.baseUrl }),
    checkpointer: createCheckpointer(cfg),
    createModel: () => createChatModel(cfg.llm),
    startedAt: Date.now(),
  };
  app = createApp(services, { rateLimits: { global: 1000, chat: 3, ingest: 50 } });
});

describe('GET /api/health', () => {
  it('responds 200 on GET / when client/dist is absent', async () => {
    const apiOnlyApp = createApp({
      ...services,
      config: {
        ...services.config,
        paths: { ...services.config.paths, clientDist: path.join(services.config.paths.dataDir, 'missing-dist') },
      },
    });
    const res = await request(apiOnlyApp).get('/').expect(200);
    expect(res.body).toEqual({ status: 'ok', service: 'medrag-api', health: '/api/health' });
  });
  it('reports degraded status and what is missing', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.llm).toMatchObject({ provider: 'openai', configured: false, missingKey: 'OPENAI_API_KEY' });
    expect(res.body.pinecone).toMatchObject({ configured: false, ready: false, error: 'PINECONE_API_KEY is not set' });
    expect(res.body.embeddings).toMatchObject({ model: 'llama-text-embed-v2', dimension: 1024 });
    expect(res.body.rag).toEqual({ chunkSize: 1000, chunkOverlap: 200, batchSize: 96, topK: 8, scoreThreshold: 0.35 });
    expect(res.body.sqlite.ok).toBe(true);
  });
});

describe('POST /api/chat validation and errors', () => {
  it('rejects an empty message', async () => {
    const res = await request(app).post('/api/chat').send({ message: '   ' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].path).toBe('message');
  });
  it('rejects a malformed session id', async () => {
    const res = await request(app).post('/api/chat').send({ message: 'hi', sessionId: 'abc' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('rejects malformed JSON bodies', async () => {
    const res = await request(app).post('/api/chat').set('Content-Type', 'application/json').send('{"message":').expect(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
  it('returns 503 when the LLM is not configured', async () => {
    const res = await request(app).post('/api/chat').send({ message: 'What are the contraindications of metformin?' }).expect(503);
    expect(res.body.error.code).toBe('SERVICE_NOT_CONFIGURED');
    expect(res.body.error.message).toMatch(/OPENAI_API_KEY/);
  });
  it('rate-limits chat requests', async () => {
    const res = await request(app).post('/api/chat').send({ message: 'x' });
    expect([429, 400, 503]).toContain(res.status);
    const again = await request(app).post('/api/chat').send({ message: 'x' }).expect(429);
    expect(again.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('ingestion endpoints', () => {
  it('rejects requests without files', async () => {
    const res = await request(app).post('/api/ingest').expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('rejects unsupported file types before touching the vector store', async () => {
    const res = await request(app).post('/api/ingest').attach('files', Buffer.from('binary'), 'notes.docx').expect(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
  });
  it('returns 503 for valid files when Pinecone is not configured', async () => {
    const res = await request(app).post('/api/ingest').attach('files', Buffer.from('== Indications ==\nReal text'), 'guide.txt').expect(503);
    expect(res.body.error.code).toBe('SERVICE_NOT_CONFIGURED');
  });
  it('validates the OpenFDA quick-add body', async () => {
    const bad = await request(app).post('/api/ingest/openfda').send({ drugName: 'x' }).expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    const inj = await request(app).post('/api/ingest/openfda').send({ drugName: 'warfarin" OR 1' }).expect(400);
    expect(inj.body.error.code).toBe('VALIDATION_ERROR');
    const cat = await request(app).post('/api/ingest/openfda').send({ drugName: 'warfarin', category: 'Bogus' }).expect(400);
    expect(cat.body.error.details[0].path).toBe('category');
  });
});

describe('sources and sessions endpoints', () => {
  it('lists the (empty) registry with totals', async () => {
    const res = await request(app).get('/api/sources').expect(200);
    expect(res.body).toMatchObject({ sources: [], totals: { documents: 0, chunks: 0 }, knowledgeBaseVersion: 0 });
  });
  it('404s unknown sources', async () => {
    const res = await request(app).delete('/api/sources/not-ingested').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
  it('lists, reads and deletes sessions', async () => {
    const id = crypto.randomUUID();
    services.db.createSession(id, 'Warfarin interactions');
    services.db.addMessage({ sessionId: id, role: 'user', content: 'Warfarin interactions?', kbVersion: 0 });
    const list = await request(app).get('/api/sessions').expect(200);
    expect(list.body.sessions[0]).toMatchObject({ id, title: 'Warfarin interactions', messageCount: 1 });
    const one = await request(app).get(`/api/sessions/${id}`).expect(200);
    expect(one.body.messages[0].content).toBe('Warfarin interactions?');
    await request(app).delete(`/api/sessions/${id}`).expect(200);
    await request(app).get(`/api/sessions/${id}`).expect(404);
    await request(app).get('/api/sessions/not-a-uuid').expect(400);
  });
  it('404s unknown API routes with the error envelope', async () => {
    const res = await request(app).get('/api/unknown').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('tool zod schemas', () => {
  it('validate tool inputs', () => {
    expect(searchSchema.safeParse({ query: 'metformin lactic acidosis', drugName: 'Metformin', section: 'Boxed Warning' }).success).toBe(true);
    expect(searchSchema.safeParse({ query: 'ab' }).success).toBe(false);
    expect(searchSchema.safeParse({ query: 'metformin', category: 'Oncology' }).success).toBe(false);
    expect(liveSchema.safeParse({ drugName: 'rivaroxaban', sections: ['boxed_warning'] }).success).toBe(true);
    expect(liveSchema.safeParse({ drugName: 'rivaroxaban', sections: ['not_a_section'] }).success).toBe(false);
    expect(listSchema.safeParse({ category: 'Antidiabetic' }).success).toBe(true);
  });
});

describe('host and port config defaults', () => {
  it('binds 0.0.0.0 and defaults to 3001 locally or 10000 on Render', () => {
    expect(buildConfig({}).host).toBe('0.0.0.0');
    expect(buildConfig({}).port).toBe(3001);
    expect(buildConfig({ RENDER: 'true' }).port).toBe(10000);
    expect(buildConfig({ RENDER: 'true', PORT: '' }).port).toBe(10000);
    expect(buildConfig({ RENDER: 'true', PORT: '4000' }).port).toBe(4000);
  });
});
