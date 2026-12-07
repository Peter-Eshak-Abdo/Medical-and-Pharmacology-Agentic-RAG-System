// ReAct agent assembly (LangChain createAgent on LangGraph) and per-turn execution with telemetry.
import crypto from 'node:crypto';
import { createAgent } from 'langchain';
import { HumanMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import { SqliteSaver } from '@langchain/langgraph-checkpoint-sqlite';
import { awaitAllCallbacks } from '@langchain/core/callbacks/promises';
import { createTools } from './tools.js';
import { buildSystemPrompt } from './prompts.js';
import { createContextWindowMiddleware, createSummarizer } from './contextManager.js';
import { TelemetryCallbackHandler, getLangSmithRunUrl } from './telemetry.js';
import { getPricing, estimateCostUsd } from './llm.js';
import { messageText } from './tokenCounter.js';

/** Conversation memory keyed by thread_id: persistent SqliteSaver (default) or in-RAM MemorySaver. */
export function createCheckpointer(cfg) {
  if (cfg.memory.backend === 'memory') return new MemorySaver();
  const saver = SqliteSaver.fromConnString(cfg.paths.checkpointFile);
  // SqliteSaver creates its tables lazily on first read/write; create them now so that operations such as
  // deleteThread() on a fresh database do not fail with "no such table".
  saver.setup();
  return saver;
}

const msgType = (m) => m?._getType?.() ?? m?.type;

/** Convert the messages produced during this turn into ReAct steps (Thought / Tool call / Tool result / Final). */
export function extractReactSteps(newMessages, telemetry) {
  const steps = [];
  const toolLatency = [...telemetry.toolCalls];
  const llmLatency = telemetry.llmCalls.filter((c) => !c.summarizer);
  let llmIdx = 0;
  for (const m of newMessages) {
    const type = msgType(m);
    if (type === 'ai') {
      const call = llmLatency[llmIdx++];
      const text = messageText(m).trim();
      if (m.tool_calls?.length) {
        if (text) steps.push({ type: 'thought', content: text, latencyMs: call?.latencyMs, tokens: m.usage_metadata ?? null });
        for (const tc of m.tool_calls) {
          steps.push({ type: 'tool_call', tool: tc.name, input: tc.args, toolCallId: tc.id, latencyMs: text ? undefined : call?.latencyMs, tokens: text ? undefined : m.usage_metadata ?? null });
        }
      } else if (text) {
        steps.push({ type: 'final', content: text, latencyMs: call?.latencyMs, tokens: m.usage_metadata ?? null });
      }
    } else if (type === 'tool') {
      const idx = toolLatency.findIndex((t) => t.name === m.name);
      const lat = idx >= 0 ? toolLatency.splice(idx, 1)[0] : null;
      const out = messageText(m);
      steps.push({ type: 'tool_result', tool: m.name, toolCallId: m.tool_call_id, output: out.length > 1200 ? `${out.slice(0, 1200)}…` : out, latencyMs: lat?.latencyMs });
    }
  }
  return steps.map((s, i) => ({ index: i + 1, ...s }));
}

/** Keep only sources that the final answer actually cites; if it cites none, return all retrieved sources. */
export function citedSources(answer, sources) {
  const cited = new Set([...String(answer).matchAll(/\[S(\d+)\]/g)].map((m) => `S${m[1]}`));
  if (cited.size === 0) return sources;
  return sources.filter((s) => cited.has(s.id));
}

/**
 * Run one consultation turn.
 * @returns {Promise<{answer, sources, reactSteps, telemetry}>}
 */
export async function runAgentTurn({ sessionId, message, services }) {
  const { config: cfg, db, vectorStore, openfda, checkpointer, createModel } = services;
  const started = Date.now();
  const kbVersion = db.getKbVersion();
  const totals = db.getKbTotals();
  const kbInfo = { version: kbVersion, documents: totals.documents, chunks: totals.chunks };

  const model = createModel();
  const turnState = {
    sources: [],
    contextReports: [],
    baseSystemPrompt: buildSystemPrompt({ topK: cfg.rag.topK, scoreThreshold: cfg.rag.scoreThreshold, maxIterations: cfg.agent.maxIterations }),
  };
  const tools = createTools({ vectorStore, db, openfda, config: cfg, turnState });
  const summarizer = createSummarizer({ model, mode: cfg.context.summaryMode, maxTokens: cfg.context.summaryMaxTokens });
  const contextMiddleware = createContextWindowMiddleware({
    sessionId,
    db,
    kbInfo,
    limits: cfg.context,
    summarizer,
    turnState,
  });

  const agent = createAgent({
    model,
    tools,
    systemPrompt: turnState.baseSystemPrompt,
    middleware: [contextMiddleware],
    checkpointer,
    name: 'medrag_react_agent',
  });

  const threadConfig = { configurable: { thread_id: sessionId } };
  const before = await agent.getState(threadConfig).catch(() => null);
  const priorCount = before?.values?.messages?.length ?? 0;

  const telemetryHandler = new TelemetryCallbackHandler();
  const runId = crypto.randomUUID();
  let result;
  let limitHit = false;
  try {
    result = await agent.invoke(
      { messages: [new HumanMessage(message)] },
      {
        ...threadConfig,
        runId,
        runName: 'medrag_chat_turn',
        recursionLimit: 2 * cfg.agent.maxIterations + 1,
        callbacks: [telemetryHandler],
        tags: ['medrag', `provider:${cfg.llm.provider}`, `kb:${kbVersion}`],
        metadata: { thread_id: sessionId, kb_version: kbVersion, llm_model: cfg.llm.model, embedding_model: cfg.embeddings.model },
      },
    );
  } catch (err) {
    if (err?.name !== 'GraphRecursionError' && !/recursion limit/i.test(err?.message ?? '')) throw err;
    limitHit = true;
    result = (await agent.getState(threadConfig)).values;
  }

  const allMessages = result?.messages ?? [];
  const newMessages = allMessages.slice(priorCount + 1);
  const last = [...newMessages].reverse().find((m) => msgType(m) === 'ai' && !(m.tool_calls?.length) && messageText(m).trim());
  const answer = last
    ? messageText(last)
    : limitHit
      ? `I stopped after ${cfg.agent.maxIterations} tool iterations without reaching a well-supported answer. Please narrow the question (for example, name the drug and the label section).`
      : 'The model returned no answer.';

  // Token usage: every LLM call of the run (ReAct steps + summarizer) as reported by the provider.
  let inputTokens = 0;
  let outputTokens = 0;
  for (const c of telemetryHandler.llmCalls) {
    inputTokens += c.usage?.input_tokens ?? 0;
    outputTokens += c.usage?.output_tokens ?? 0;
  }
  // Summarizer calls made inside the middleware are normally captured by the callback handler; if a provider
  // integration does not propagate callbacks there, fall back to the usage the context manager recorded.
  if (!telemetryHandler.llmCalls.some((c) => c.summarizer)) {
    for (const r of turnState.contextReports) {
      inputTokens += r.summaryUsage?.input_tokens ?? 0;
      outputTokens += r.summaryUsage?.output_tokens ?? 0;
    }
  }
  if (inputTokens === 0 && outputTokens === 0) {
    for (const m of newMessages) {
      inputTokens += m.usage_metadata?.input_tokens ?? 0;
      outputTokens += m.usage_metadata?.output_tokens ?? 0;
    }
  }
  const pricing = getPricing(cfg.llm);
  const lastCtx = turnState.contextReports.at(-1) ?? null;
  const peakCtx = turnState.contextReports.reduce((a, r) => (r.usedTokens > (a?.usedTokens ?? -1) ? r : a), null);

  await awaitAllCallbacks().catch(() => {});
  const langsmithUrl = await getLangSmithRunUrl(cfg.langsmith, runId);

  const reactSteps = extractReactSteps(newMessages, telemetryHandler);
  const telemetry = {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costUsd: estimateCostUsd(inputTokens, outputTokens, pricing),
    pricingKnown: pricing.known,
    latencyMs: Date.now() - started,
    llmCalls: telemetryHandler.llmCalls.length,
    toolCalls: reactSteps.filter((s) => s.type === 'tool_call').length,
    iterationLimitHit: limitHit,
    contextWindow: peakCtx
      ? {
          usedTokens: peakCtx.usedTokens,
          maxTokens: peakCtx.maxTokens,
          budgetTokens: peakCtx.budgetTokens,
          percent: peakCtx.percent,
          summarized: turnState.contextReports.some((r) => r.summarized),
          summaryMode: turnState.contextReports.find((r) => r.summaryMode)?.summaryMode ?? null,
          summarizedTurns: lastCtx.summarizedTurns,
          compressedToolOutputs: lastCtx.compressedToolOutputs,
          truncatedToolOutputs: turnState.contextReports.reduce((n, r) => n + r.truncatedToolOutputs, 0),
          droppedMessages: turnState.contextReports.reduce((n, r) => n + r.droppedMessages, 0),
          supersededAnswers: lastCtx.supersededAnswers,
          modelCalls: turnState.contextReports.length,
        }
      : null,
    provider: cfg.llm.provider,
    model: cfg.llm.model,
    embeddingModel: cfg.embeddings.model,
    kbVersion,
    staleHistoryRefreshed: turnState.contextReports.some((r) => r.staleHistoryRefreshed),
    langsmith: { enabled: cfg.langsmith.enabled, project: cfg.langsmith.project, runId, url: langsmithUrl },
  };

  return { answer, sources: citedSources(answer, turnState.sources), retrievedSources: turnState.sources.length, reactSteps, telemetry };
}
