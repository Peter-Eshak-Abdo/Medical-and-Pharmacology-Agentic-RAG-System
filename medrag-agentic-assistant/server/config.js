// Central, validated configuration. The ONLY module that reads process.env.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env'), quiet: true });

const emptyToUndef = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const str = () => z.preprocess(emptyToUndef, z.string().optional());
const int = (def) => z.preprocess(emptyToUndef, z.coerce.number().int().positive().default(def));
const num = (def) => z.preprocess(emptyToUndef, z.coerce.number().min(0).default(def));
const bool = (def) =>
  z.preprocess((v) => {
    const e = emptyToUndef(v);
    if (e === undefined) return def;
    return ['1', 'true', 'yes', 'on'].includes(String(e).toLowerCase());
  }, z.boolean());

const EnvSchema = z.object({
  PORT: z.preprocess(emptyToUndef, z.coerce.number().int().positive().optional()),
  HOST: z.preprocess(emptyToUndef, z.string().default('0.0.0.0')),
  RENDER: bool(false),
  CLIENT_ORIGIN: z.preprocess(emptyToUndef, z.string().default('http://localhost:5173')),
  DATA_DIR: z.preprocess(emptyToUndef, z.string().default('data')),
  NODE_ENV: z.preprocess(emptyToUndef, z.string().default('development')),

  LLM_PROVIDER: z.preprocess(emptyToUndef, z.enum(['openai', 'gemini', 'groq', 'openrouter']).default('openai')),
  LLM_MODEL: str(),
  OPENAI_API_KEY: str(),
  OPENAI_BASE_URL: str(),
  GOOGLE_API_KEY: str(),
  GROQ_API_KEY: str(),
  OPENROUTER_API_KEY: str(),
  LLM_PRICE_INPUT_PER_1M: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),
  LLM_PRICE_OUTPUT_PER_1M: z.preprocess(emptyToUndef, z.coerce.number().min(0).optional()),

  EMBEDDING_PROVIDER: z.preprocess(emptyToUndef, z.enum(['pinecone', 'openai', 'gemini', 'local']).default('pinecone')),
  EMBEDDING_MODEL: str(),
  EMBEDDING_DIMENSION: int(1024),
  VECTOR_STORE_BACKEND: z.preprocess(emptyToUndef, z.enum(['pinecone', 'local']).default('pinecone')),
  PINECONE_API_KEY: str(),
  PINECONE_INDEX: z.preprocess(emptyToUndef, z.string().default('medrag-agentic-assistant')),
  PINECONE_NAMESPACE: z.preprocess(emptyToUndef, z.string().default('medical')),
  PINECONE_AUTO_CREATE: bool(true),
  PINECONE_CLOUD: z.preprocess(emptyToUndef, z.enum(['aws', 'gcp', 'azure']).default('aws')),
  PINECONE_REGION: z.preprocess(emptyToUndef, z.string().default('us-east-1')),

  CHUNK_SIZE: int(1000),
  CHUNK_OVERLAP: z.preprocess(emptyToUndef, z.coerce.number().int().min(0).default(200)),
  INGEST_BATCH_SIZE: int(96),
  TOP_K: int(8),
  SCORE_THRESHOLD: num(0.35),

  MAX_CONTEXT_TOKENS: int(12000),
  RESPONSE_TOKEN_RESERVE: int(2000),
  SUMMARY_MAX_TOKENS: int(600),
  KEEP_RECENT_TURNS: z.preprocess(emptyToUndef, z.coerce.number().int().min(0).default(2)),
  SUMMARY_MODE: z.preprocess(emptyToUndef, z.enum(['llm', 'extractive']).default('llm')),
  AGENT_MAX_ITERATIONS: int(6),

  MEMORY_BACKEND: z.preprocess(emptyToUndef, z.enum(['sqlite', 'memory']).default('sqlite')),

  OPENFDA_BASE_URL: z.preprocess(emptyToUndef, z.string().url().default('https://api.fda.gov/drug/label.json')),
  OPENFDA_API_KEY: str(),
  MIN_REQUIRED_DRUGS: int(50),

  LANGSMITH_TRACING: bool(false),
  LANGSMITH_ENDPOINT: z.preprocess(emptyToUndef, z.string().default('https://api.smith.langchain.com')),
  LANGSMITH_API_KEY: str(),
  LANGSMITH_PROJECT: z.preprocess(emptyToUndef, z.string().default('medrag-agentic-assistant')),
});

const DEFAULT_LLM_MODELS = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-3.5-flash-lite',
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'openai/gpt-4o-mini',
};

const DEFAULT_EMBEDDING_MODELS = {
  pinecone: 'llama-text-embed-v2',
  openai: 'text-embedding-3-small',
  gemini: 'gemini-embedding-001',
  local: 'Xenova/bge-small-en-v1.5',
};

const LLM_KEY_BY_PROVIDER = {
  openai: 'OPENAI_API_KEY',
  gemini: 'GOOGLE_API_KEY',
  groq: 'GROQ_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
};

export function buildConfig(env = process.env) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${lines}`);
  }
  const e = parsed.data;
  if (e.CHUNK_OVERLAP >= e.CHUNK_SIZE) throw new Error('CHUNK_OVERLAP must be smaller than CHUNK_SIZE');
  if (e.INGEST_BATCH_SIZE > 96 && e.EMBEDDING_PROVIDER === 'pinecone') {
    throw new Error('INGEST_BATCH_SIZE must be <= 96 for Pinecone Inference embeddings');
  }
  if (e.RESPONSE_TOKEN_RESERVE >= e.MAX_CONTEXT_TOKENS) {
    throw new Error('RESPONSE_TOKEN_RESERVE must be smaller than MAX_CONTEXT_TOKENS');
  }

  const dataDir = path.resolve(PROJECT_ROOT, e.DATA_DIR);
  const llmKeyName = LLM_KEY_BY_PROVIDER[e.LLM_PROVIDER];
  const llmApiKey = e[llmKeyName];
  const embeddingKeyName =
    e.EMBEDDING_PROVIDER === 'local'
      ? null
      : e.EMBEDDING_PROVIDER === 'pinecone'
        ? 'PINECONE_API_KEY'
        : e.EMBEDDING_PROVIDER === 'openai'
          ? 'OPENAI_API_KEY'
          : 'GOOGLE_API_KEY';

  return Object.freeze({
    port: e.PORT ?? (e.RENDER ? 10000 : 3001),
    host: e.HOST,
    clientOrigin: e.CLIENT_ORIGIN,
    nodeEnv: e.NODE_ENV,
    paths: Object.freeze({
      root: PROJECT_ROOT,
      dataDir,
      pdfDir: path.join(dataDir, 'medical_pdfs'),
      jsonDir: path.join(dataDir, 'medical_json'),
      referencesDir: path.join(dataDir, 'clinical_references'),
      uploadsDir: path.join(dataDir, 'uploads'),
      sqliteFile: path.join(dataDir, 'medrag.sqlite'),
      vectorsFile: path.join(dataDir, 'vectors.sqlite'),
      checkpointFile: path.join(dataDir, 'checkpoints.sqlite'),
      fetchReport: path.join(dataDir, 'fetch_report.json'),
      clientDist: path.join(PROJECT_ROOT, 'client', 'dist'),
    }),
    llm: Object.freeze({
      provider: e.LLM_PROVIDER,
      model: e.LLM_MODEL ?? DEFAULT_LLM_MODELS[e.LLM_PROVIDER],
      apiKey: llmApiKey,
      apiKeyName: llmKeyName,
      openaiBaseUrl: e.OPENAI_BASE_URL,
      configured: Boolean(llmApiKey),
      priceInputPer1M: e.LLM_PRICE_INPUT_PER_1M,
      priceOutputPer1M: e.LLM_PRICE_OUTPUT_PER_1M,
      temperature: 0,
    }),
    embeddings: Object.freeze({
      provider: e.EMBEDDING_PROVIDER,
      model: e.EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODELS[e.EMBEDDING_PROVIDER],
      dimension: e.EMBEDDING_DIMENSION,
      apiKeyName: embeddingKeyName,
      openaiApiKey: e.OPENAI_API_KEY,
      openaiBaseUrl: e.OPENAI_BASE_URL,
      googleApiKey: e.GOOGLE_API_KEY,
      configured: e.EMBEDDING_PROVIDER === 'local' ? true : Boolean(e[embeddingKeyName]),
    }),
    vectorStore: Object.freeze({ backend: e.VECTOR_STORE_BACKEND }),
    pinecone: Object.freeze({
      apiKey: e.PINECONE_API_KEY,
      index: e.PINECONE_INDEX,
      namespace: e.PINECONE_NAMESPACE,
      autoCreate: e.PINECONE_AUTO_CREATE,
      cloud: e.PINECONE_CLOUD,
      region: e.PINECONE_REGION,
      configured: Boolean(e.PINECONE_API_KEY),
    }),
    rag: Object.freeze({
      chunkSize: e.CHUNK_SIZE,
      chunkOverlap: e.CHUNK_OVERLAP,
      batchSize: e.INGEST_BATCH_SIZE,
      topK: e.TOP_K,
      scoreThreshold: e.SCORE_THRESHOLD,
    }),
    context: Object.freeze({
      maxContextTokens: e.MAX_CONTEXT_TOKENS,
      responseReserve: e.RESPONSE_TOKEN_RESERVE,
      summaryMaxTokens: e.SUMMARY_MAX_TOKENS,
      keepRecentTurns: e.KEEP_RECENT_TURNS,
      summaryMode: e.SUMMARY_MODE,
    }),
    agent: Object.freeze({ maxIterations: e.AGENT_MAX_ITERATIONS }),
    memory: Object.freeze({ backend: e.MEMORY_BACKEND }),
    openfda: Object.freeze({
      baseUrl: e.OPENFDA_BASE_URL,
      apiKey: e.OPENFDA_API_KEY,
      minRequiredDrugs: e.MIN_REQUIRED_DRUGS,
    }),
    langsmith: Object.freeze({
      enabled: e.LANGSMITH_TRACING && Boolean(e.LANGSMITH_API_KEY),
      tracingRequested: e.LANGSMITH_TRACING,
      endpoint: e.LANGSMITH_ENDPOINT,
      apiKey: e.LANGSMITH_API_KEY,
      project: e.LANGSMITH_PROJECT,
    }),
  });
}

export const config = buildConfig();

// LangChain/LangSmith read tracing settings from process.env. Normalise them once here so
// tracing is only switched on when a key exists (avoids noisy 401 errors in degraded mode).
process.env.LANGSMITH_TRACING = config.langsmith.enabled ? 'true' : 'false';
if (config.langsmith.enabled) {
  process.env.LANGSMITH_PROJECT = config.langsmith.project;
  process.env.LANGSMITH_ENDPOINT = config.langsmith.endpoint;
}
