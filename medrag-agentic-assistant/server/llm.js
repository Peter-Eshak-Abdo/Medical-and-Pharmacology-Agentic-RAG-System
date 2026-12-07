// Chat model factory (swappable provider, temperature 0) and token pricing table.
import { ChatOpenAI } from '@langchain/openai';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';

const BASE_URLS = {
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

// USD per 1M tokens (standard tier, checked December 2026). Override with LLM_PRICE_INPUT_PER_1M / LLM_PRICE_OUTPUT_PER_1M.
export const PRICING = Object.freeze({
  'gpt-4o-mini': [0.15, 0.6],
  'gpt-4.1-mini': [0.4, 1.6],
  'gpt-5-mini': [0.25, 2.0],
  'gpt-5-nano': [0.05, 0.4],
  'gemini-2.5-flash': [0.3, 2.5],
  'gemini-3.5-flash-lite': [0.3, 2.5],
  'llama-3.3-70b-versatile': [0.59, 0.79],
  'openai/gpt-4o-mini': [0.15, 0.6],
});

export function getPricing(llmCfg) {
  const table = PRICING[llmCfg.model] ?? [0, 0];
  return {
    inputPer1M: llmCfg.priceInputPer1M ?? table[0],
    outputPer1M: llmCfg.priceOutputPer1M ?? table[1],
    known: llmCfg.priceInputPer1M != null || PRICING[llmCfg.model] != null,
  };
}

export function estimateCostUsd(inputTokens, outputTokens, pricing) {
  return Number(((inputTokens * pricing.inputPer1M + outputTokens * pricing.outputPer1M) / 1e6).toFixed(6));
}

export function createChatModel(llmCfg, overrides = {}) {
  if (!llmCfg.configured) {
    const err = new Error(`${llmCfg.apiKeyName} is not set (LLM_PROVIDER=${llmCfg.provider})`);
    err.code = 'SERVICE_NOT_CONFIGURED';
    throw err;
  }
  if (llmCfg.provider === 'gemini') {
    return new ChatGoogleGenerativeAI({ model: llmCfg.model, apiKey: llmCfg.apiKey, temperature: 0, maxRetries: 2, ...overrides });
  }
  const baseURL = llmCfg.provider === 'openai' ? llmCfg.openaiBaseUrl : BASE_URLS[llmCfg.provider];
  return new ChatOpenAI({
    model: llmCfg.model,
    apiKey: llmCfg.apiKey,
    temperature: 0,
    maxRetries: 2,
    ...(baseURL ? { configuration: { baseURL } } : {}),
    ...overrides,
  });
}
