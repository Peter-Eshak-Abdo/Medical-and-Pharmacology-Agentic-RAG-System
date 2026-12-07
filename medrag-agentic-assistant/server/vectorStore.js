// Vector store abstraction: supports Pinecone serverless (default) or a zero-ops local SQLite cosine store.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { Document } from '@langchain/core/documents';
import { Pinecone } from '@pinecone-database/pinecone';
import { PineconeStore } from '@langchain/pinecone';
import { createEmbeddings } from './embeddings.js';

const LOCAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS vector_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vectors (
  id            TEXT PRIMARY KEY,
  source_id     TEXT NOT NULL,
  drug_name     TEXT NOT NULL DEFAULT '',
  category      TEXT NOT NULL DEFAULT '',
  section       TEXT NOT NULL DEFAULT '',
  text          TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  vector        BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vectors_source ON vectors(source_id);
CREATE INDEX IF NOT EXISTS idx_vectors_drug ON vectors(drug_name);
CREATE INDEX IF NOT EXISTS idx_vectors_cat ON vectors(category);
`;

/** L2-normalize an embedding vector into Float32Array so cosine similarity reduces to a dot product. */
export function normalizeToFloat32(values) {
  const arr = new Float32Array(values.length);
  let normSq = 0;
  for (let i = 0; i < values.length; i++) normSq += values[i] * values[i];
  const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
  for (let i = 0; i < values.length; i++) arr[i] = values[i] * inv;
  return arr;
}

function bufferToFloat32(buf) {
  if (buf.byteOffset % 4 === 0) {
    return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  }
  return new Float32Array(Uint8Array.from(buf).buffer);
}

function dotProduct(a, b) {
  let sum = 0;
  const len = a.length;
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export class MedicalVectorStore {
  constructor(cfg, { embeddings } = {}) {
    this.cfg = cfg;
    this.backend = cfg.vectorStore?.backend ?? 'pinecone';
    this.localDb = null;

    if (this.backend === 'local') {
      if (cfg.embeddings.provider === 'pinecone' && !embeddings) {
        this.status = {
          configured: false,
          ready: false,
          error: 'VECTOR_STORE_BACKEND=local requires EMBEDDING_PROVIDER=local, gemini, or openai (cannot use pinecone inference without PINECONE_API_KEY)',
        };
        return;
      }
      if (!cfg.embeddings.configured && !embeddings) {
        this.status = {
          configured: false,
          ready: false,
          error: `${cfg.embeddings.apiKeyName} is not set (required by EMBEDDING_PROVIDER=${cfg.embeddings.provider})`,
        };
        return;
      }
      this.status = { configured: true, ready: false, error: null };
      this.embeddings = embeddings ?? createEmbeddings(cfg, null);
      return;
    }

    this.status = { configured: cfg.pinecone.configured && cfg.embeddings.configured, ready: false, error: null };
    if (!cfg.pinecone.configured) {
      this.status.error = 'PINECONE_API_KEY is not set';
      return;
    }
    if (!cfg.embeddings.configured && !embeddings) {
      this.status.error = `${cfg.embeddings.apiKeyName} is not set (required by EMBEDDING_PROVIDER=${cfg.embeddings.provider})`;
      return;
    }
    this.client = new Pinecone({ apiKey: cfg.pinecone.apiKey });
    this.embeddings = embeddings ?? createEmbeddings(cfg, this.client);
  }

  /**
   * Verify (or create) the index / local vector DB, check that its dimension matches the embedding model,
   * and embed a probe sentence to confirm the model really produces vectors of that dimension.
   */
  async init() {
    if (!this.status.configured) return this.status;
    if (this.backend === 'local') return this._initLocal();
    return this._initPinecone();
  }

  async _initLocal() {
    const dimension = this.cfg.embeddings.dimension;
    const file = this.cfg.paths.vectorsFile;
    try {
      if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
      const db = new Database(file);
      db.pragma('journal_mode = WAL');
      db.exec(LOCAL_SCHEMA);

      const row = db.prepare(`SELECT value FROM vector_meta WHERE key = 'dimension'`).get();
      const count = db.prepare(`SELECT COUNT(*) AS n FROM vectors`).get().n;
      if (row && count > 0 && Number(row.value) !== dimension) {
        db.close();
        throw new Error(
          `Local vector store "${path.basename(file)}" has dimension ${row.value} (${count} vectors) but EMBEDDING_DIMENSION=${dimension} (${this.cfg.embeddings.model}). Delete vectors.sqlite or use matching dimension.`,
        );
      }
      db.prepare(`INSERT OR REPLACE INTO vector_meta(key, value) VALUES ('dimension', ?)`).run(String(dimension));

      const probe = await this.embeddings.embedQuery('metformin renal impairment contraindication');
      if (probe.length !== dimension) {
        db.close();
        throw new Error(`Embedding model returned ${probe.length}-d vectors, expected ${dimension}`);
      }

      this.localDb = db;
      this.status.indexDimension = dimension;
      this.status.metric = 'cosine';
      this.status.dimensionMatch = true;
      this.status.ready = true;
      this.status.error = null;
      await this.refreshStats();
    } catch (err) {
      this.status.ready = false;
      this.status.error = err.message;
    }
    return this.status;
  }

  async _initPinecone() {
    if (!this.client) return this.status;
    const { index: name, autoCreate, cloud, region, namespace } = this.cfg.pinecone;
    const dimension = this.cfg.embeddings.dimension;
    try {
      const { indexes = [] } = await this.client.listIndexes();
      if (!indexes.some((i) => i.name === name)) {
        if (!autoCreate) throw new Error(`Pinecone index "${name}" does not exist (set PINECONE_AUTO_CREATE=true to create it)`);
        console.log(`[pinecone] creating serverless index "${name}" (dimension ${dimension}, cosine, ${cloud}/${region})`);
        await this.client.createIndex({
          name,
          dimension,
          metric: 'cosine',
          spec: { serverless: { cloud, region } },
          waitUntilReady: true,
          suppressConflicts: true,
        });
      }
      const desc = await this.client.describeIndex(name);
      this.status.indexDimension = desc.dimension;
      this.status.metric = desc.metric;
      this.status.dimensionMatch = desc.dimension === dimension;
      if (!this.status.dimensionMatch) {
        throw new Error(`Index "${name}" has dimension ${desc.dimension} but EMBEDDING_DIMENSION=${dimension} (${this.cfg.embeddings.model}). Use a matching index.`);
      }
      if (desc.metric !== 'cosine') console.warn(`[pinecone] index metric is "${desc.metric}", expected "cosine"`);
      const probe = await this.embeddings.embedQuery('metformin renal impairment contraindication');
      if (probe.length !== dimension) throw new Error(`Embedding model returned ${probe.length}-d vectors, expected ${dimension}`);
      this.index = this.client.index(name);
      this.store = new PineconeStore(this.embeddings, { pineconeIndex: this.index, namespace, textKey: 'text', maxConcurrency: 4 });
      this.status.ready = true;
      this.status.error = null;
      await this.refreshStats();
    } catch (err) {
      this.status.ready = false;
      this.status.error = err.message;
    }
    return this.status;
  }

  async refreshStats() {
    if (this.backend === 'local') {
      if (!this.localDb) return;
      try {
        const count = this.localDb.prepare(`SELECT COUNT(*) AS n FROM vectors`).get().n;
        this.status.vectorCount = count;
        this.status.totalVectorCount = count;
      } catch (err) {
        this.status.statsError = err.message;
      }
      return;
    }
    if (!this.index) return;
    try {
      const stats = await this.index.describeIndexStats();
      this.status.vectorCount = stats.namespaces?.[this.cfg.pinecone.namespace]?.recordCount ?? 0;
      this.status.totalVectorCount = stats.totalRecordCount ?? 0;
    } catch (err) {
      this.status.statsError = err.message;
    }
  }

  ensureReady() {
    if (!this.status.ready) {
      const err = new Error(this.status.error ?? 'Vector store not initialised');
      err.code = 'SERVICE_NOT_CONFIGURED';
      throw err;
    }
  }

  /** Embed and upsert LangChain Documents in batches. */
  async upsertDocuments(docs, { batchSize = 96, onProgress } = {}) {
    this.ensureReady();
    let done = 0;
    const upsertLocalTx =
      this.backend === 'local'
        ? this.localDb.transaction((items) => {
            const stmt = this.localDb.prepare(`
              INSERT OR REPLACE INTO vectors (id, source_id, drug_name, category, section, text, metadata_json, vector)
              VALUES (@id, @sourceId, @drugName, @category, @section, @text, @metadataJson, @vector)
            `);
            for (const item of items) stmt.run(item);
          })
        : null;

    for (let i = 0; i < docs.length; i += batchSize) {
      const batch = docs.slice(i, i + batchSize);
      const vectors = await this.embeddings.embedDocuments(batch.map((d) => d.pageContent));
      if (this.backend === 'local') {
        upsertLocalTx(
          batch.map((d, idx) => ({
            id: d.id,
            sourceId: String(d.metadata?.sourceId ?? ''),
            drugName: String(d.metadata?.drugName ?? ''),
            category: String(d.metadata?.category ?? ''),
            section: String(d.metadata?.section ?? ''),
            text: d.pageContent,
            metadataJson: JSON.stringify(d.metadata ?? {}),
            vector: Buffer.from(normalizeToFloat32(vectors[idx]).buffer),
          })),
        );
      } else {
        await this.store.addVectors(vectors, batch, { ids: batch.map((d) => d.id) });
      }
      done += batch.length;
      onProgress?.({ done, total: docs.length, batch: Math.floor(i / batchSize) + 1 });
    }
    await this.refreshStats();
    return done;
  }

  async deleteByIds(ids) {
    this.ensureReady();
    if (this.backend === 'local') {
      const tx = this.localDb.transaction((chunk) => {
        const placeholders = chunk.map(() => '?').join(',');
        this.localDb.prepare(`DELETE FROM vectors WHERE id IN (${placeholders})`).run(...chunk);
      });
      for (let i = 0; i < ids.length; i += 500) tx(ids.slice(i, i + 500));
      await this.refreshStats();
      return;
    }
    const ns = this.index.namespace(this.cfg.pinecone.namespace);
    for (let i = 0; i < ids.length; i += 1000) await ns.deleteMany(ids.slice(i, i + 1000));
    await this.refreshStats();
  }

  /**
   * Cosine-similarity search with score thresholding. Results below `scoreThreshold` are discarded
   * before reaching the LLM.
   */
  async search(query, { topK = 8, scoreThreshold = 0.35, filter } = {}) {
    this.ensureReady();
    if (this.backend === 'local') {
      const qVec = normalizeToFloat32(await this.embeddings.embedQuery(query));
      const clauses = [];
      const params = [];
      if (filter?.drugName) {
        clauses.push('drug_name = ?');
        params.push(filter.drugName);
      }
      if (filter?.category) {
        clauses.push('category = ?');
        params.push(filter.category);
      }
      if (filter?.section) {
        clauses.push('section = ?');
        params.push(filter.section);
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const stmt = this.localDb.prepare(`SELECT id, text, metadata_json, vector FROM vectors ${where}`);

      const top = [];
      for (const row of stmt.iterate(...params)) {
        const score = dotProduct(qVec, bufferToFloat32(row.vector));
        if (top.length < topK) {
          top.push({ row, score });
          if (top.length === topK) top.sort((a, b) => a.score - b.score);
        } else if (score > top[0].score) {
          top[0] = { row, score };
          top.sort((a, b) => a.score - b.score);
        }
      }
      top.sort((a, b) => b.score - a.score);
      const all = top.map(({ row, score }) => ({
        doc: new Document({ id: row.id, pageContent: row.text, metadata: JSON.parse(row.metadata_json) }),
        score,
      }));
      return {
        matches: all.filter((r) => r.score >= scoreThreshold),
        belowThreshold: all.filter((r) => r.score < scoreThreshold).length,
      };
    }

    const pineconeFilter =
      filter && Object.keys(filter).length ? Object.fromEntries(Object.entries(filter).map(([k, v]) => [k, { $eq: v }])) : undefined;
    const results = await this.store.similaritySearchWithScore(query, topK, pineconeFilter);
    const all = results.map(([doc, score]) => ({ doc, score }));
    return { matches: all.filter((r) => r.score >= scoreThreshold), belowThreshold: all.filter((r) => r.score < scoreThreshold).length };
  }

  close() {
    if (this.localDb) {
      this.localDb.close();
      this.localDb = null;
    }
  }
}
