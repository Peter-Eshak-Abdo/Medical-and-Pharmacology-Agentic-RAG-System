// Embedding model factory. Supports Pinecone Inference, OpenAI, Google Gemini, and local Transformers.js.
import { Embeddings } from '@langchain/core/embeddings';
import { OpenAIEmbeddings } from '@langchain/openai';
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';

export const PINECONE_EMBED_MAX_BATCH = 96;
export const GEMINI_EMBED_MAX_BATCH = 80;
export const LOCAL_EMBED_MAX_BATCH = 32;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * LangChain Embeddings backed by Pinecone Inference.
 * Unlike @langchain/pinecone's PineconeEmbeddings (whose embedQuery permanently switches its shared params
 * to inputType "query"), every call here builds a fresh params object, so passages are always embedded as
 * "passage" and questions as "query" (asymmetric retrieval).
 */
export class PineconeInferenceEmbeddings extends Embeddings {
  constructor({ client, model = 'llama-text-embed-v2', dimension = 1024, truncate = 'END', ...rest }) {
    super(rest);
    this.client = client;
    this.model = model;
    this.dimension = dimension;
    this.truncate = truncate;
  }

  params(inputType) {
    return { inputType, truncate: this.truncate, dimension: this.dimension };
  }

  async embedBatch(texts, inputType) {
    const res = await this.caller.call(() => this.client.inference.embed(this.model, texts, this.params(inputType)));
    const rows = res.data ?? [];
    if (rows.length !== texts.length) throw new Error(`Pinecone embed returned ${rows.length} vectors for ${texts.length} inputs`);
    return rows.map((r) => r.values);
  }

  async embedDocuments(texts) {
    const out = [];
    for (let i = 0; i < texts.length; i += PINECONE_EMBED_MAX_BATCH) {
      out.push(...(await this.embedBatch(texts.slice(i, i + PINECONE_EMBED_MAX_BATCH), 'passage')));
    }
    return out;
  }

  async embedQuery(text) {
    const [vector] = await this.embedBatch([text], 'query');
    return vector;
  }
}

/**
 * Gemini Embeddings wrapper that separates RETRIEVAL_DOCUMENT vs RETRIEVAL_QUERY task types,
 * enforces outputDimensionality, and retries sequential batches instead of silently returning empty vectors.
 */
export class GeminiRetrievalEmbeddings extends Embeddings {
  constructor({ apiKey, model = 'gemini-embedding-001', dimension = 768, batchSize = GEMINI_EMBED_MAX_BATCH, ...rest }) {
    super(rest);
    this.dimension = dimension;
    this.batchSize = Math.min(batchSize, GEMINI_EMBED_MAX_BATCH);
    this.docClient = new GoogleGenerativeAIEmbeddings({
      model,
      apiKey,
      outputDimensionality: dimension,
      taskType: 'RETRIEVAL_DOCUMENT',
      maxRetries: 2,
    });
    this.queryClient = new GoogleGenerativeAIEmbeddings({
      model,
      apiKey,
      outputDimensionality: dimension,
      taskType: 'RETRIEVAL_QUERY',
      maxRetries: 2,
    });
  }

  async _embedDocBatchWithRetry(batch) {
    let lastErr;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const vectors = await this.docClient.embedDocuments(batch);
        if (vectors.length !== batch.length || vectors.some((v) => !Array.isArray(v) || v.length !== this.dimension)) {
          throw new Error(`Gemini embed returned invalid vectors (expected ${batch.length} x ${this.dimension}-d)`);
        }
        return vectors;
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message ?? '');
        const retryable = /429|quota|rate|resource_exhausted|503|500|invalid vectors/i.test(msg);
        if (!retryable || attempt === 4) throw err;
        await sleep(1500 * 2 ** attempt);
      }
    }
    throw lastErr;
  }

  async embedDocuments(texts) {
    const out = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      out.push(...(await this._embedDocBatchWithRetry(texts.slice(i, i + this.batchSize))));
    }
    return out;
  }

  async embedQuery(text) {
    const vector = await this.queryClient.embedQuery(text);
    if (!Array.isArray(vector) || vector.length !== this.dimension) {
      throw new Error(`Gemini query embed returned ${vector?.length ?? 0}-d, expected ${this.dimension}`);
    }
    return vector;
  }
}

export class LocalTransformersEmbeddings extends Embeddings {
  constructor({ model = 'Xenova/bge-small-en-v1.5', batchSize = LOCAL_EMBED_MAX_BATCH, ...rest } = {}) {
    super(rest);
    this.model = model;
    this.batchSize = Math.min(batchSize, LOCAL_EMBED_MAX_BATCH);
    this._pipePromise = null;
  }

  _getPipeline() {
    if (!this._pipePromise) {
      this._pipePromise = import('@huggingface/transformers').then(({ pipeline }) =>
        pipeline('feature-extraction', this.model, { dtype: 'q8' }),
      );
    }
    return this._pipePromise;
  }

  _poolingOptions() {
    const isBge = /bge/i.test(this.model);
    return { pooling: isBge ? 'cls' : 'mean', normalize: true };
  }

  async embedDocuments(texts) {
    if (!texts.length) return [];
    const extractor = await this._getPipeline();
    const opts = this._poolingOptions();
    const out = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const tensor = await extractor(batch, opts);
      out.push(...tensor.tolist());
    }
    return out;
  }

  async embedQuery(text) {
    const extractor = await this._getPipeline();
    const query = /bge/i.test(this.model) ? `Represent this sentence for searching relevant passages: ${text}` : text;
    const tensor = await extractor(query, this._poolingOptions());
    return tensor.tolist()[0];
  }
}

export function createEmbeddings(cfg, pineconeClient) {
  const e = cfg.embeddings;
  if (e.provider === 'local') {
    return new LocalTransformersEmbeddings({ model: e.model, batchSize: cfg.rag.batchSize });
  }
  if (e.provider === 'pinecone') {
    return new PineconeInferenceEmbeddings({ client: pineconeClient, model: e.model, dimension: e.dimension, maxRetries: 3 });
  }
  if (e.provider === 'openai') {
    return new OpenAIEmbeddings({
      model: e.model,
      apiKey: e.openaiApiKey,
      dimensions: e.dimension,
      batchSize: cfg.rag.batchSize,
      ...(e.openaiBaseUrl ? { configuration: { baseURL: e.openaiBaseUrl } } : {}),
    });
  }
  return new GeminiRetrievalEmbeddings({
    apiKey: e.googleApiKey,
    model: e.model,
    dimension: e.dimension,
    batchSize: cfg.rag.batchSize,
  });
}
