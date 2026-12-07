// Run telemetry: per-step latency via a LangChain callback handler, token/cost aggregation, LangSmith links.
import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import { Client as LangSmithClient } from 'langsmith';

export class TelemetryCallbackHandler extends BaseCallbackHandler {
  name = 'medrag_telemetry';

  constructor() {
    super();
    this.starts = new Map();
    this.llmCalls = [];
    this.toolCalls = [];
  }

  handleChatModelStart(_llm, _messages, runId) {
    this.starts.set(runId, Date.now());
  }

  handleLLMStart(_llm, _prompts, runId) {
    this.starts.set(runId, Date.now());
  }

  handleLLMEnd(output, runId, _parentRunId, tags) {
    const started = this.starts.get(runId) ?? Date.now();
    const msg = output?.generations?.[0]?.[0]?.message;
    this.llmCalls.push({
      runId,
      latencyMs: Date.now() - started,
      usage: msg?.usage_metadata ?? null,
      summarizer: Array.isArray(tags) && tags.includes('summarizer'),
    });
  }

  handleToolStart(_tool, _input, runId, _parentRunId, _tags, _metadata, runName) {
    this.starts.set(runId, { at: Date.now(), name: runName });
  }

  handleToolEnd(_output, runId) {
    const s = this.starts.get(runId);
    this.toolCalls.push({ runId, name: s?.name, latencyMs: Date.now() - (s?.at ?? Date.now()) });
  }

  handleToolError(err, runId) {
    const s = this.starts.get(runId);
    this.toolCalls.push({ runId, name: s?.name, latencyMs: Date.now() - (s?.at ?? Date.now()), error: err?.message });
  }
}

let lsClient;
export async function getLangSmithRunUrl(langsmithCfg, runId, timeoutMs = 4000) {
  if (!langsmithCfg.enabled) return null;
  try {
    lsClient ??= new LangSmithClient({ apiKey: langsmithCfg.apiKey, apiUrl: langsmithCfg.endpoint });
    await Promise.race([lsClient.awaitPendingTraceBatches(), new Promise((r) => setTimeout(r, timeoutMs))]);
    return await Promise.race([
      lsClient.getRunUrl({ runId, projectOpts: { projectName: langsmithCfg.project } }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
  } catch {
    return null;
  }
}
