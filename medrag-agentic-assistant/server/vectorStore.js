// Pinecone vector store: index health/dimension verification, batched upserts, thresholded cosine search.
import { Pinecone } from '@pinecone-database/pinecone';
import { PineconeStore } from '@langchain/pinecone';
import { createEmbeddings } from './embeddings.js';

export class MedicalVectorStore {
  constructor(cfg) {
    this.cfg = cfg;
    this.status = { configured: cfg.pinecone.configured && cfg.embeddings.configured, ready: false, error: null };
    if (!cfg.pinecone.configured) {
      this.status.error = 'PINECONE_API_KEY is not set';
      return;
    }
    if (!cfg.embeddings.configured) {
      this.status.error = `${cfg.embeddings.apiKeyName} is not set (required by EMBEDDING_PROVIDER=${cfg.embeddings.provider})`;
      return;
    }
    this.client = new Pinecone({ apiKey: cfg.pinecone.apiKey });
    this.embeddings = createEmbeddings(cfg, this.client);
  }

  /**
   * Verify (or create) the index, check that its dimension and metric match the embedding model, and
   * embed a probe sentence to confirm the model really produces vectors of that dimension.
   */
  async init() {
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

  /** Embed and upsert LangChain Documents in batches (default 96 = Pinecone Inference batch limit). */
  async upsertDocuments(docs, { batchSize = 96, onProgress } = {}) {
    this.ensureReady();
    let done = 0;
    for (let i = 0; i < docs.length; i += batchSize) {
      const batch = docs.slice(i, i + batchSize);
      const vectors = await this.embeddings.embedDocuments(batch.map((d) => d.pageContent));
      await this.store.addVectors(vectors, batch, { ids: batch.map((d) => d.id) });
      done += batch.length;
      onProgress?.({ done, total: docs.length, batch: Math.floor(i / batchSize) + 1 });
    }
    await this.refreshStats();
    return done;
  }

  async deleteByIds(ids) {
    this.ensureReady();
    const ns = this.index.namespace(this.cfg.pinecone.namespace);
    for (let i = 0; i < ids.length; i += 1000) await ns.deleteMany(ids.slice(i, i + 1000));
    await this.refreshStats();
  }

  /**
   * Cosine-similarity search with score thresholding. Pinecone returns cosine similarity for cosine indexes
   * (higher = more similar). Results below `scoreThreshold` are discarded before reaching the LLM.
   */
  async search(query, { topK = 8, scoreThreshold = 0.35, filter } = {}) {
    this.ensureReady();
    const pineconeFilter = filter && Object.keys(filter).length
      ? Object.fromEntries(Object.entries(filter).map(([k, v]) => [k, { $eq: v }]))
      : undefined;
    const results = await this.store.similaritySearchWithScore(query, topK, pineconeFilter);
    const all = results.map(([doc, score]) => ({ doc, score }));
    return { matches: all.filter((r) => r.score >= scoreThreshold), belowThreshold: all.filter((r) => r.score < scoreThreshold).length };
  }
}
