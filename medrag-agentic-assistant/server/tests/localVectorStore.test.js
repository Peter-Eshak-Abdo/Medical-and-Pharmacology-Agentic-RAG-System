import { describe, it, expect, afterEach } from 'vitest';
import path from 'node:path';
import { Document } from '@langchain/core/documents';
import { buildConfig } from '../config.js';
import { MedicalVectorStore } from '../vectorStore.js';
import { tmpDir } from './helpers.js';

// Deterministic toy embeddings (4-d) so vector store tests run offline with real cosine math.
function makeTestEmbeddings(dim = 4) {
  const encode = (text) => {
    const t = String(text).toLowerCase();
    if (t.includes('metformin')) return [1, 0, 0, 0].slice(0, dim);
    if (t.includes('warfarin')) return [0, 1, 0, 0].slice(0, dim);
    if (t.includes('lisinopril')) return [0, 0, 1, 0].slice(0, dim);
    return [0.2, 0.2, 0.2, 0.9].slice(0, dim);
  };
  return {
    embedQuery: async (text) => encode(text),
    embedDocuments: async (texts) => texts.map(encode),
  };
}

const stores = [];
afterEach(() => {
  while (stores.length) stores.pop().close();
});

describe('MedicalVectorStore (local SQLite backend)', () => {
  it('initializes, upserts, searches with cosine scores & metadata filters, and deletes', async () => {
    const dir = tmpDir();
    const cfg = buildConfig({
      DATA_DIR: dir,
      VECTOR_STORE_BACKEND: 'local',
      EMBEDDING_PROVIDER: 'gemini',
      EMBEDDING_DIMENSION: '4',
      GOOGLE_API_KEY: 'test-key',
      PINECONE_API_KEY: '',
    });

    const store = new MedicalVectorStore(cfg, { embeddings: makeTestEmbeddings(4) });
    stores.push(store);
    const status = await store.init();
    expect(status.ready).toBe(true);
    expect(status.metric).toBe('cosine');
    expect(status.indexDimension).toBe(4);
    expect(status.vectorCount).toBe(0);

    const docs = [
      new Document({
        id: 'metformin::0',
        pageContent: '[Metformin - Contraindications]\nSevere renal impairment (eGFR < 30).',
        metadata: { sourceId: 'metformin', sourceName: 'metformin.pdf', drugName: 'Metformin', category: 'Antidiabetic', section: 'Contraindications', chunkIndex: 0, totalChunks: 1 },
      }),
      new Document({
        id: 'warfarin::0',
        pageContent: '[Warfarin - Boxed Warning]\nMajor or fatal bleeding risk.',
        metadata: { sourceId: 'warfarin', sourceName: 'warfarin.pdf', drugName: 'Warfarin', category: 'Anticoagulant/Antiplatelet', section: 'Boxed Warning', chunkIndex: 0, totalChunks: 1 },
      }),
    ];

    const inserted = await store.upsertDocuments(docs);
    expect(inserted).toBe(2);
    expect(store.status.vectorCount).toBe(2);

    // Search for metformin with threshold 0.5
    const res = await store.search('metformin renal impairment', { topK: 5, scoreThreshold: 0.5 });
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].doc.metadata.drugName).toBe('Metformin');
    expect(res.matches[0].score).toBeCloseTo(1, 5);
    expect(res.belowThreshold).toBe(1);

    // Metadata filter restricts results before scoring
    const filtered = await store.search('metformin', { topK: 5, scoreThreshold: 0, filter: { drugName: 'Warfarin' } });
    expect(filtered.matches).toHaveLength(1);
    expect(filtered.matches[0].doc.metadata.drugName).toBe('Warfarin');

    // Delete by id
    await store.deleteByIds(['metformin::0']);
    expect(store.status.vectorCount).toBe(1);
  });

  it('rejects opening an existing local store with a mismatched dimension', async () => {
    const dir = tmpDir();
    const cfg4 = buildConfig({
      DATA_DIR: dir,
      VECTOR_STORE_BACKEND: 'local',
      EMBEDDING_PROVIDER: 'gemini',
      EMBEDDING_DIMENSION: '4',
      GOOGLE_API_KEY: 'test-key',
    });
    const store4 = new MedicalVectorStore(cfg4, { embeddings: makeTestEmbeddings(4) });
    await store4.init();
    await store4.upsertDocuments([
      new Document({ id: 'a::0', pageContent: 'metformin', metadata: { sourceId: 'a', drugName: 'Metformin', category: 'Antidiabetic', section: 'Overview' } }),
    ]);
    store4.close();

    const cfg8 = buildConfig({
      DATA_DIR: dir,
      VECTOR_STORE_BACKEND: 'local',
      EMBEDDING_PROVIDER: 'gemini',
      EMBEDDING_DIMENSION: '8',
      GOOGLE_API_KEY: 'test-key',
    });
    const store8 = new MedicalVectorStore(cfg8, { embeddings: makeTestEmbeddings(8) });
    stores.push(store8);
    const bad = await store8.init();
    expect(bad.ready).toBe(false);
    expect(bad.error).toMatch(/dimension 4.*EMBEDDING_DIMENSION=8/i);
    expect(path.basename(cfg8.paths.vectorsFile)).toBe('vectors.sqlite');
  });

  it('reports degraded state if local backend is paired with pinecone embedding provider', async () => {
    const dir = tmpDir();
    const cfg = buildConfig({
      DATA_DIR: dir,
      VECTOR_STORE_BACKEND: 'local',
      EMBEDDING_PROVIDER: 'pinecone',
    });
    const store = new MedicalVectorStore(cfg);
    stores.push(store);
    const status = await store.init();
    expect(status.ready).toBe(false);
    expect(status.error).toMatch(/EMBEDDING_PROVIDER=local, gemini, or openai/);
  });
});
