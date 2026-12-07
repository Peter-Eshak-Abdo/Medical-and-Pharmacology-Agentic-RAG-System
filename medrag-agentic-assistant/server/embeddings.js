// Embedding model factory. Default: Pinecone Inference llama-text-embed-v2 (1024-d), as in the reference video.
import { Embeddings } from '@langchain/core/embeddings';
import { OpenAIEmbeddings } from '@langchain/openai';
import { GoogleGenerativeAIEmbeddings } from '@langchain/google-genai';

export const PINECONE_EMBED_MAX_BATCH = 96;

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

export function createEmbeddings(cfg, pineconeClient) {
  const e = cfg.embeddings;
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
  return new GoogleGenerativeAIEmbeddings({ model: e.model, apiKey: e.googleApiKey });
}
