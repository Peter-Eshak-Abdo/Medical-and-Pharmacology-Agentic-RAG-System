import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { HumanMessage, AIMessage } from '@langchain/core/messages';
import { StateGraph, MessagesAnnotation, START, END } from '@langchain/langgraph';
import { SqliteSaver } from '@langchain/langgraph-checkpoint-sqlite';
import { openDatabase } from '../db.js';
import { tmpDir } from './helpers.js';
import { STATIC_REFERENCES } from '../clinicalReferences.js';

describe('SQLite registry, sessions and KB version', () => {
  it('persists sources, chunks, sessions, messages and kb_version across re-open', () => {
    const file = path.join(tmpDir(), 'medrag.sqlite');
    let db = openDatabase(file);
    expect(db.getKbVersion()).toBe(0);
    const ref = STATIC_REFERENCES[1];
    const v1 = db.replaceSource(
      { id: ref.slug, name: `${ref.slug}.pdf`, type: 'pdf', origin: 'reference', drugName: ref.drugName, category: ref.category, charCount: 5000, bytes: 9000, sha256: 'a'.repeat(64), metadata: { sections: ref.sections.map((s) => s.title) } },
      ref.sections.map((s, i) => ({ id: `${ref.slug}::${i}`, sourceId: ref.slug, chunkIndex: i, section: s.title, charCount: s.text.length, tokenCount: 100 })),
    );
    expect(v1).toBe(1);
    const sessionId = crypto.randomUUID();
    db.createSession(sessionId, 'Hypertension first-line therapy');
    db.addMessage({ sessionId, role: 'user', content: 'Which drug classes are first line?', kbVersion: 1 });
    db.addMessage({ sessionId, role: 'assistant', content: 'Thiazides, ACE inhibitors/ARBs, or long-acting dihydropyridine CCBs [S1]', sources: [{ id: 'S1', sourceName: `${ref.slug}.pdf` }], telemetry: { totalTokens: 900 }, kbVersion: 1 });
    db.updateSessionAfterTurn({ id: sessionId, kbVersion: 1, inputTokens: 800, outputTokens: 100, costUsd: 0.00018 });
    db.updateSessionSummary({ id: sessionId, summary: '- discussed first-line classes', summarizedTurns: 1 });
    db.close();

    db = openDatabase(file);
    expect(db.getKbVersion()).toBe(1);
    const src = db.getSource(ref.slug);
    expect(src.chunkCount).toBe(ref.sections.length);
    expect(src.metadata.sections).toContain('First-Line Drug Classes');
    expect(db.getChunkIds(ref.slug)).toHaveLength(ref.sections.length);
    expect(db.getKbTotals()).toMatchObject({ documents: 1, chunks: ref.sections.length });
    const s = db.getSession(sessionId);
    expect(s).toMatchObject({ title: 'Hypertension first-line therapy', lastKbVersion: 1, totalTokens: 900, summarizedTurns: 1, messageCount: 2 });
    const msgs = db.listMessages(sessionId);
    expect(msgs[1].sources[0].id).toBe('S1');
    expect(db.getUserTurnKbVersions(sessionId)).toEqual([1]);

    // Deleting a source cascades its chunks and bumps the version.
    expect(db.deleteSource(ref.slug)).toBe(2);
    expect(db.getChunkIds(ref.slug)).toHaveLength(0);
    expect(db.deleteSource('missing')).toBeNull();
    expect(db.deleteSession(sessionId)).toBe(true);
    expect(db.listMessages(sessionId)).toHaveLength(0);
    db.close();
  });
});

describe('LangGraph SqliteSaver memory keyed by thread_id', () => {
  // A graph whose node records how many user turns the thread holds - it proves that state is restored from
  // the SQLite checkpoint file by thread_id after the saver is re-created (simulating a server restart).
  const build = (saver) =>
    new StateGraph(MessagesAnnotation)
      .addNode('count', (state) => ({ messages: [new AIMessage(`turns=${state.messages.filter((m) => m._getType() === 'human').length}`)] }))
      .addEdge(START, 'count')
      .addEdge('count', END)
      .compile({ checkpointer: saver });

  it('restores conversation state after restart and isolates threads', async () => {
    const file = path.join(tmpDir(), 'checkpoints.sqlite');
    const a = { configurable: { thread_id: crypto.randomUUID() } };
    const b = { configurable: { thread_id: crypto.randomUUID() } };
    let graph = build(SqliteSaver.fromConnString(file));
    await graph.invoke({ messages: [new HumanMessage('What is the metformin eGFR cut-off?')] }, a);
    await graph.invoke({ messages: [new HumanMessage('And for starting therapy?')] }, a);
    await graph.invoke({ messages: [new HumanMessage('Hypertension stage 2 threshold?')] }, b);

    graph = build(SqliteSaver.fromConnString(file)); // new saver instance on the same file
    const r = await graph.invoke({ messages: [new HumanMessage('Third question')] }, a);
    expect(r.messages.at(-1).content).toBe('turns=3');
    const stateB = await graph.getState(b);
    expect(stateB.values.messages).toHaveLength(2);

    const saver = SqliteSaver.fromConnString(file);
    await saver.deleteThread(a.configurable.thread_id);
    const after = await build(saver).getState(a);
    expect(after.values.messages ?? []).toHaveLength(0);
  });
});
