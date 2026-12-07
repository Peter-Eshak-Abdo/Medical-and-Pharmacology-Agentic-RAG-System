// Context-window protection and the stale-history fix.
//
// Runs as LangChain `wrapModelCall` middleware, i.e. before EVERY model call of the ReAct loop:
//   1. compress tool outputs from previous turns to one-line digests (citations kept)
//   2. stale-history fix: if the knowledge base changed since earlier turns, mark old "not found" answers as
//      superseded and inject a Knowledge Base Update notice that forces a fresh search
//   3. count tokens (system + summary + history + tool outputs) against MAX_CONTEXT_TOKENS - RESPONSE_TOKEN_RESERVE
//   4. if over budget, fold the oldest turns into a compact Clinical Session Summary (LLM, extractive fallback)
//   5. last resort: truncate the longest tool outputs of the current turn (the question itself is never removed)
// The checkpointed thread keeps the full, unmodified history; only the model's view is budgeted.
import { AIMessage, HumanMessage, ToolMessage, SystemMessage } from '@langchain/core/messages';
import { createMiddleware } from 'langchain';
import { countTokens, countMessagesTokens, messageText, truncateToTokens } from './tokenCounter.js';
import { SUMMARIZER_PROMPT } from './prompts.js';

const isHuman = (m) => m?._getType?.() === 'human' || m?.type === 'human' || HumanMessage.isInstance?.(m);
const isTool = (m) => m?._getType?.() === 'tool' || m?.type === 'tool';
const isAi = (m) => m?._getType?.() === 'ai' || m?.type === 'ai';

/** Group messages into turns: each turn starts at a HumanMessage and includes the AI/tool messages that follow. */
export function splitIntoTurns(messages) {
  const turns = [];
  let current = null;
  for (const m of messages) {
    if (isHuman(m)) {
      current = { human: m, rest: [] };
      turns.push(current);
    } else if (current) {
      current.rest.push(m);
    } else {
      // Messages before the first human message (not produced by this app) are kept as a pseudo-turn.
      current = { human: null, rest: [m] };
      turns.push(current);
    }
  }
  return turns;
}

export const turnMessages = (turn) => (turn.human ? [turn.human, ...turn.rest] : [...turn.rest]);

export function finalAnswerOf(turn) {
  for (let i = turn.rest.length - 1; i >= 0; i--) {
    const m = turn.rest[i];
    if (isAi(m) && !(m.tool_calls?.length) && messageText(m).trim()) return m;
  }
  return null;
}

const NOT_FOUND_PATTERNS = [
  /could not find|couldn['’]t find|can(?:no|'?)t find|was not found|not found in|no (?:relevant )?(?:information|evidence|results|data)|not (?:available|present|included) in the (?:ingested|knowledge)/i,
  /لم أتمكن من العثور|لم أجد|لا توجد معلومات|غير متوفرة? في/,
];

export function isNotFoundAnswer(text) {
  const t = String(text ?? '');
  return NOT_FOUND_PATTERNS.some((re) => re.test(t));
}

/** Replace a previous-turn tool output by a short digest that keeps the citation headers. */
export function compressToolMessage(msg) {
  const text = messageText(msg);
  if (text.startsWith('[Compressed')) return msg;
  const lines = text.split('\n');
  const keep = lines.filter((l) => /^\[S\d+\]/.test(l) || /^NO_RESULTS/.test(l) || /^\[Live OpenFDA API\]/.test(l) || /^Found \d+ chunks/.test(l) || /^Knowledge base version/.test(l));
  const digest = `[Compressed output of ${msg.name ?? 'tool'} from an earlier turn; full text omitted to protect the context window. Call the tool again if these details are needed.]\n${keep.slice(0, 12).join('\n')}`;
  return new ToolMessage({ content: digest, tool_call_id: msg.tool_call_id, name: msg.name, id: msg.id });
}

export function buildKbStamp({ version, documents, chunks, stale, previousVersion }) {
  let s = `## Knowledge base status\nKnowledge base version ${version}: ${documents} documents, ${chunks} chunks indexed.`;
  if (stale) {
    s += `\n\n## KNOWLEDGE BASE UPDATE\nThe knowledge base changed during this conversation (version ${previousVersion} -> ${version}). New documents may now contain information that was previously unavailable. Earlier answers in this conversation that said information was not found are OBSOLETE. You MUST call search_medical_knowledge_base again before answering; do not rely on earlier "not found" results.`;
  }
  return s;
}

/** Deterministic extractive summary (fallback when no LLM summarizer is available or it fails). */
export function extractiveSummary({ previousSummary = '', turns, maxTokens }) {
  const lines = previousSummary ? previousSummary.split('\n').filter(Boolean) : [];
  for (const t of turns) {
    const q = messageText(t.human).replace(/\s+/g, ' ').trim().slice(0, 220);
    const a = messageText(finalAnswerOf(t) ?? { content: '' }).replace(/\s+/g, ' ').trim().slice(0, 360);
    const tools = t.rest.filter(isTool).map((m) => m.name).filter(Boolean);
    lines.push(`- User asked: ${q}${tools.length ? ` | tools: ${[...new Set(tools)].join(', ')}` : ''}${a ? ` | answer: ${a}` : ''}`);
  }
  // Keep the most recent lines that fit in the budget.
  const out = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const n = countTokens(lines[i]) + 1;
    if (used + n > maxTokens) break;
    out.unshift(lines[i]);
    used += n;
  }
  return out.join('\n');
}

export function transcriptForSummary(turns) {
  return turns
    .map((t, i) => {
      const parts = [`Turn ${i + 1} - User: ${messageText(t.human)}`];
      for (const m of t.rest) {
        if (isTool(m)) parts.push(`Tool ${m.name} evidence headers:\n${messageText(compressToolMessage(m)).split('\n').slice(1).join('\n')}`);
        else if (isAi(m) && messageText(m).trim()) parts.push(`Assistant: ${messageText(m)}`);
      }
      return parts.join('\n');
    })
    .join('\n\n');
}

/** LLM-backed summarizer with extractive fallback. Returns { summary, usage }. */
export function createSummarizer({ model, mode, maxTokens }) {
  return async ({ previousSummary, turns }) => {
    if (mode === 'llm' && model) {
      try {
        const res = await model.invoke(
          [
            new SystemMessage(SUMMARIZER_PROMPT.replace('{maxTokens}', String(maxTokens))),
            new HumanMessage(`Existing summary:\n${previousSummary || '(none)'}\n\nTurns to fold into the summary:\n${transcriptForSummary(turns)}`),
          ],
          { runName: 'clinical_session_summarizer', tags: ['context-window', 'summarizer'] },
        );
        const summary = truncateToTokens(messageText(res).trim(), maxTokens);
        if (summary) return { summary, usage: res.usage_metadata ?? null, mode: 'llm' };
      } catch (err) {
        console.warn(`[context] LLM summarization failed, using extractive fallback: ${err.message}`);
      }
    }
    return { summary: extractiveSummary({ previousSummary, turns, maxTokens }), usage: null, mode: 'extractive' };
  };
}

/**
 * Pure(ish) budget algorithm. Returns the messages/system prompt the model should see plus a report.
 * @param {object} p
 * @param {import('@langchain/core/messages').BaseMessage[]} p.messages full thread messages (no system message)
 * @param {string} p.systemPrompt base system prompt
 * @param {{summary:string, summarizedTurns:number, lastKbVersion:number}} p.session
 * @param {number[]} p.userTurnKbVersions KB version at the time of each user turn (index = turn number)
 * @param {{version:number, documents:number, chunks:number}} p.kbInfo current KB info
 * @param {{maxContextTokens:number, responseReserve:number, summaryMaxTokens:number, keepRecentTurns:number}} p.limits
 * @param {Function} p.summarizer async ({previousSummary, turns}) => {summary, usage}
 */
export async function buildModelContext({ messages, systemPrompt, session, userTurnKbVersions = [], kbInfo, limits, summarizer }) {
  const budget = limits.maxContextTokens - limits.responseReserve;
  const report = {
    usedTokens: 0,
    maxTokens: limits.maxContextTokens,
    budgetTokens: budget,
    percent: 0,
    summarized: false,
    summaryMode: null,
    summarizedTurns: session.summarizedTurns ?? 0,
    compressedToolOutputs: 0,
    droppedMessages: 0,
    truncatedToolOutputs: 0,
    staleHistoryRefreshed: false,
    supersededAnswers: 0,
    summaryUsage: null,
  };

  const turns = splitIntoTurns(messages);
  const currentIndex = turns.length - 1;
  let summary = session.summary ?? '';
  let summarizedTurns = Math.min(session.summarizedTurns ?? 0, Math.max(0, currentIndex));

  // 1 + 2: compress previous tool outputs and supersede stale "not found" answers.
  // Stale = the knowledge base changed since the previous turn of this session was answered.
  const previousVersion = session.lastKbVersion ?? kbInfo.version;
  const stale = currentIndex > 0 && previousVersion < kbInfo.version;
  const viewTurns = turns.map((t, i) => {
    if (i === currentIndex) return t;
    const turnKb = userTurnKbVersions[i] ?? kbInfo.version;
    const rest = t.rest.map((m) => {
      if (isTool(m)) {
        report.compressedToolOutputs++;
        return compressToolMessage(m);
      }
      if (isAi(m) && !(m.tool_calls?.length) && turnKb < kbInfo.version && isNotFoundAnswer(messageText(m))) {
        report.supersededAnswers++;
        return new AIMessage({
          content: `[Superseded: this answer was given when the knowledge base was at version ${turnKb}. The knowledge base is now at version ${kbInfo.version}, so this "not found" result is obsolete and must not be repeated without a new search.]`,
          id: m.id,
        });
      }
      return m;
    });
    return { human: t.human, rest };
  });
  report.staleHistoryRefreshed = stale;

  const stamp = buildKbStamp({ ...kbInfo, stale, previousVersion });
  const composeSystem = (s) => `${systemPrompt}\n\n${stamp}${s ? `\n\n## Clinical Session Summary (earlier turns, compressed)\n${s}` : ''}`;
  const visible = () => viewTurns.slice(summarizedTurns).flatMap(turnMessages);
  const total = (s) => countTokens(composeSystem(s)) + 4 + countMessagesTokens(visible());

  let used = total(summary);

  // 3 + 4: fold the oldest turns into the summary while over budget (first keep recent turns, then fold them too).
  for (const keep of [limits.keepRecentTurns, 0]) {
    if (used <= budget) break;
    const foldUntil = Math.max(summarizedTurns, currentIndex - keep);
    if (foldUntil <= summarizedTurns) continue;
    const toFold = turns.slice(summarizedTurns, foldUntil);
    const result = await summarizer({ previousSummary: summary, turns: toFold, maxTokens: limits.summaryMaxTokens });
    summary = result.summary;
    report.summaryMode = result.mode ?? null;
    report.summaryUsage = result.usage ?? report.summaryUsage;
    report.droppedMessages += toFold.reduce((n, t) => n + turnMessages(t).length, 0);
    summarizedTurns = foldUntil;
    report.summarized = true;
    used = total(summary);
  }

  // 5: last resort - truncate the longest tool outputs of the current turn (never the question).
  let finalMessages = visible();
  if (used > budget) {
    const current = viewTurns[currentIndex];
    const toolIdx = current.rest.map((m, i) => (isTool(m) ? i : -1)).filter((i) => i >= 0);
    toolIdx.sort((a, b) => countTokens(messageText(current.rest[b])) - countTokens(messageText(current.rest[a])));
    for (const i of toolIdx) {
      if (used <= budget) break;
      const m = current.rest[i];
      const len = countTokens(messageText(m));
      const keepTokens = Math.max(200, len - (used - budget) - 20);
      current.rest[i] = new ToolMessage({
        content: `${truncateToTokens(messageText(m), keepTokens)}\n... [truncated by context-window protection; lower-ranked chunks removed]`,
        tool_call_id: m.tool_call_id,
        name: m.name,
        id: m.id,
      });
      report.truncatedToolOutputs++;
      used = total(summary);
    }
    finalMessages = visible();
  }

  report.usedTokens = used;
  report.percent = Number(((used / limits.maxContextTokens) * 100).toFixed(1));
  report.summarizedTurns = summarizedTurns;
  const summaryChanged = summarizedTurns !== (session.summarizedTurns ?? 0) || summary !== (session.summary ?? '');
  return {
    messages: finalMessages,
    systemPrompt: composeSystem(summary),
    report,
    summaryUpdate: summaryChanged ? { summary, summarizedTurns } : null,
  };
}

/**
 * Per-turn middleware. `turnState.contextReports` collects one report per model call; summaries are persisted
 * to SQLite so they are not recomputed on the next call or turn.
 */
export function createContextWindowMiddleware({ sessionId, db, kbInfo, limits, summarizer, turnState }) {
  return createMiddleware({
    name: 'ContextWindowProtection',
    wrapModelCall: async (request, handler) => {
      const session = db.getSession(sessionId) ?? { summary: '', summarizedTurns: 0, lastKbVersion: kbInfo.version };
      const result = await buildModelContext({
        messages: request.messages,
        systemPrompt: turnState.baseSystemPrompt,
        session,
        userTurnKbVersions: db.getUserTurnKbVersions(sessionId),
        kbInfo,
        limits,
        summarizer,
      });
      if (result.summaryUpdate) db.updateSessionSummary({ id: sessionId, ...result.summaryUpdate });
      turnState.contextReports.push(result.report);
      return handler({ ...request, messages: result.messages, systemMessage: new SystemMessage(result.systemPrompt) });
    },
  });
}
