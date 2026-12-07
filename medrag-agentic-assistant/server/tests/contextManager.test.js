import { describe, it, expect } from 'vitest';
import { HumanMessage, AIMessage, ToolMessage } from '@langchain/core/messages';
import {
  buildModelContext,
  splitIntoTurns,
  compressToolMessage,
  isNotFoundAnswer,
  buildKbStamp,
  extractiveSummary,
  createSummarizer,
} from '../contextManager.js';
import { countTokens, countMessagesTokens } from '../tokenCounter.js';
import { STATIC_REFERENCES } from '../clinicalReferences.js';
import { NOT_FOUND_EN, NOT_FOUND_AR } from '../prompts.js';

// Conversation built from real clinical reference text (WHO 2021 / ACC-AHA 2017 / ADA / FDA metformin).
const sectionsText = STATIC_REFERENCES.flatMap((r) => r.sections.map((s) => ({ doc: `${r.slug}.pdf`, ...s })));

function evidenceFor(i) {
  const s = sectionsText[i % sectionsText.length];
  return `<tool_evidence tool="search_medical_knowledge_base" kb_version="3">\nFound 1 chunks with cosine similarity >= 0.35 (topK=8).\n[S1] ${s.doc} | Section: ${s.title} | Chunk 1/9 | Score: 0.61\n${s.text}\n</tool_evidence>`;
}

function turn(i, { answer, kb } = {}) {
  const s = sectionsText[i % sectionsText.length];
  const callId = `call_${i}`;
  return [
    new HumanMessage(`Question ${i + 1}: what does the reference say about ${s.title}?`),
    new AIMessage({ content: '', tool_calls: [{ id: callId, name: 'search_medical_knowledge_base', args: { query: s.title } }] }),
    new ToolMessage({ content: evidenceFor(i), tool_call_id: callId, name: 'search_medical_knowledge_base' }),
    new AIMessage(answer ?? `${s.text.slice(0, 400)} [S1]`),
  ];
}

const limits = { maxContextTokens: 12000, responseReserve: 2000, summaryMaxTokens: 600, keepRecentTurns: 2 };
const extractive = createSummarizer({ model: null, mode: 'extractive', maxTokens: 600 });
const kbInfo = { version: 3, documents: 76, chunks: 5400 };
const SYSTEM = 'You are MedRAG.';

describe('context manager helpers', () => {
  it('splits messages into turns', () => {
    const msgs = [...turn(0), ...turn(1), new HumanMessage('current')];
    const turns = splitIntoTurns(msgs);
    expect(turns).toHaveLength(3);
    expect(turns[0].rest).toHaveLength(3);
    expect(turns[2].rest).toHaveLength(0);
  });

  it('compresses tool output to citation headers', () => {
    const [, , tool] = turn(0);
    const c = compressToolMessage(tool);
    expect(c.tool_call_id).toBe(tool.tool_call_id);
    expect(c.content).toMatch(/^\[Compressed output of search_medical_knowledge_base/);
    expect(c.content).toMatch(/\[S1\] who-essential-medicines-overview\.pdf \| Section: Purpose/);
    expect(countTokens(c.content)).toBeLessThan(countTokens(tool.content));
  });

  it('detects English and Arabic "not found" answers', () => {
    expect(isNotFoundAnswer(NOT_FOUND_EN)).toBe(true);
    expect(isNotFoundAnswer(NOT_FOUND_AR)).toBe(true);
    expect(isNotFoundAnswer('Metformin is contraindicated in severe renal impairment [S1]')).toBe(false);
  });

  it('builds a KB stamp with an update notice when stale', () => {
    expect(buildKbStamp({ ...kbInfo, stale: false })).not.toMatch(/KNOWLEDGE BASE UPDATE/);
    const s = buildKbStamp({ ...kbInfo, stale: true, previousVersion: 1 });
    expect(s).toMatch(/version 1 -> 3/);
    expect(s).toMatch(/MUST call search_medical_knowledge_base again/);
  });

  it('extractive summary respects its token budget', () => {
    const turns = splitIntoTurns(Array.from({ length: 12 }, (_, i) => turn(i)).flat());
    const s = extractiveSummary({ turns, maxTokens: 150 });
    expect(countTokens(s)).toBeLessThanOrEqual(150);
    expect(s).toMatch(/User asked: Question 12/);
  });
});

describe('buildModelContext budget enforcement', () => {
  it('passes short conversations through, compressing only previous tool outputs', async () => {
    const msgs = [...turn(0), ...turn(1).slice(0, 3)];
    const r = await buildModelContext({ messages: msgs, systemPrompt: SYSTEM, session: { summary: '', summarizedTurns: 0, lastKbVersion: 3 }, userTurnKbVersions: [3, 3], kbInfo, limits, summarizer: extractive });
    expect(r.report.summarized).toBe(false);
    expect(r.report.compressedToolOutputs).toBe(1);
    expect(r.messages).toHaveLength(msgs.length);
    expect(r.messages[2].content).toMatch(/^\[Compressed/);
    expect(r.messages[6].content).toBe(msgs[6].content); // current-turn evidence intact
    expect(r.systemPrompt).toMatch(/Knowledge base version 3: 76 documents/);
    expect(r.summaryUpdate).toBeNull();
  });

  it('summarizes old turns so a long consultation stays within MAX_CONTEXT_TOKENS - reserve', async () => {
    const tight = { ...limits, maxContextTokens: 3000, responseReserve: 500 };
    const history = Array.from({ length: 14 }, (_, i) => turn(i)).flat();
    const current = turn(14).slice(0, 3);
    const msgs = [...history, ...current];
    expect(countMessagesTokens(msgs)).toBeGreaterThan(tight.maxContextTokens);
    const r = await buildModelContext({ messages: msgs, systemPrompt: SYSTEM, session: { summary: '', summarizedTurns: 0, lastKbVersion: 3 }, userTurnKbVersions: Array(15).fill(3), kbInfo, limits: tight, summarizer: extractive });
    expect(r.report.summarized).toBe(true);
    expect(r.report.usedTokens).toBeLessThanOrEqual(tight.maxContextTokens - tight.responseReserve);
    expect(r.systemPrompt).toMatch(/Clinical Session Summary/);
    expect(r.summaryUpdate.summarizedTurns).toBeGreaterThan(0);
    // The current question and its tool call/result pair are never removed.
    const last3 = r.messages.slice(-3);
    expect(last3[0].content).toBe(current[0].content);
    expect(last3[1].tool_calls[0].id).toBe('call_14');
    expect(last3[2].tool_call_id).toBe('call_14');
    // Every remaining ToolMessage still has its AI tool_call partner.
    const callIds = new Set(r.messages.flatMap((m) => m.tool_calls?.map((t) => t.id) ?? []));
    for (const m of r.messages.filter((m) => m._getType() === 'tool')) expect(callIds.has(m.tool_call_id)).toBe(true);
  });

  it('reuses a persisted summary instead of re-summarizing', async () => {
    const msgs = [...Array.from({ length: 4 }, (_, i) => turn(i)).flat(), new HumanMessage('next question')];
    const r = await buildModelContext({ messages: msgs, systemPrompt: SYSTEM, session: { summary: '- User asked: Question 1', summarizedTurns: 2, lastKbVersion: 3 }, userTurnKbVersions: Array(5).fill(3), kbInfo, limits, summarizer: extractive });
    expect(r.messages[0].content).toMatch(/^Question 3/);
    expect(r.systemPrompt).toMatch(/- User asked: Question 1/);
    expect(r.report.summarized).toBe(false);
  });

  it('truncates oversized current-turn tool output as a last resort but keeps the question', async () => {
    const tight = { ...limits, maxContextTokens: 1200, responseReserve: 200 };
    const big = sectionsText.map((s) => s.text).join('\n\n');
    const msgs = [
      new HumanMessage('Summarise all references'),
      new AIMessage({ content: '', tool_calls: [{ id: 'c1', name: 'search_medical_knowledge_base', args: { query: 'all' } }] }),
      new ToolMessage({ content: big, tool_call_id: 'c1', name: 'search_medical_knowledge_base' }),
    ];
    const r = await buildModelContext({ messages: msgs, systemPrompt: SYSTEM, session: { summary: '', summarizedTurns: 0, lastKbVersion: 3 }, userTurnKbVersions: [3], kbInfo, limits: tight, summarizer: extractive });
    expect(r.report.truncatedToolOutputs).toBe(1);
    expect(r.report.usedTokens).toBeLessThanOrEqual(1000);
    expect(r.messages[0].content).toBe('Summarise all references');
    expect(r.messages[2].content).toMatch(/truncated by context-window protection/);
  });
});

describe('stale-history fix', () => {
  it('supersedes earlier "not found" answers and injects a KB update notice after new ingestion', async () => {
    const msgs = [...turn(0, { answer: NOT_FOUND_EN }), new HumanMessage('Ask again about the same drug')];
    const r = await buildModelContext({
      messages: msgs,
      systemPrompt: SYSTEM,
      session: { summary: '', summarizedTurns: 0, lastKbVersion: 2 },
      userTurnKbVersions: [2, 3],
      kbInfo,
      limits,
      summarizer: extractive,
    });
    expect(r.report.staleHistoryRefreshed).toBe(true);
    expect(r.report.supersededAnswers).toBe(1);
    expect(r.messages[3].content).toMatch(/^\[Superseded: this answer was given when the knowledge base was at version 2/);
    expect(r.systemPrompt).toMatch(/KNOWLEDGE BASE UPDATE/);
  });

  it('leaves history untouched when the KB did not change', async () => {
    const msgs = [...turn(0, { answer: NOT_FOUND_AR }), new HumanMessage('again')];
    const r = await buildModelContext({ messages: msgs, systemPrompt: SYSTEM, session: { summary: '', summarizedTurns: 0, lastKbVersion: 3 }, userTurnKbVersions: [3, 3], kbInfo, limits, summarizer: extractive });
    expect(r.report.staleHistoryRefreshed).toBe(false);
    expect(r.messages[3].content).toBe(NOT_FOUND_AR);
    expect(r.systemPrompt).not.toMatch(/KNOWLEDGE BASE UPDATE/);
  });
});
