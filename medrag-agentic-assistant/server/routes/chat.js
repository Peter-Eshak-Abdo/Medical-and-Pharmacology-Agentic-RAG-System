import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { AppError, zodDetails } from '../errors.js';
import { runAgentTurn } from '../agent.js';

export const ChatBody = z.object({
  sessionId: z.uuid().optional(),
  message: z.string().trim().min(1, 'Message is required').max(4000, 'Message must be at most 4000 characters'),
});

const makeTitle = (text) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57)}...` : clean;
};

export function chatRouter(services) {
  const r = Router();
  r.post('/', async (req, res) => {
    const parsed = ChatBody.safeParse(req.body);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Invalid chat request', { details: zodDetails(parsed.error) });
    const { config: cfg, db, vectorStore, vectorStoreInit } = services;
    if (vectorStoreInit) await vectorStoreInit;
    if (!cfg.llm.configured) throw new AppError('SERVICE_NOT_CONFIGURED', `LLM not configured: set ${cfg.llm.apiKeyName} for LLM_PROVIDER=${cfg.llm.provider}`);
    if (!vectorStore.status.ready) throw new AppError('SERVICE_NOT_CONFIGURED', `Vector store not ready: ${vectorStore.status.error}`);

    const { message } = parsed.data;
    let sessionId = parsed.data.sessionId;
    let session = sessionId ? db.getSession(sessionId) : null;
    if (sessionId && !session) throw new AppError('NOT_FOUND', `Session ${sessionId} not found`);
    if (!session) {
      sessionId = crypto.randomUUID();
      session = db.createSession(sessionId, makeTitle(message));
    }

    const kbVersionAtAsk = db.getKbVersion();
    db.addMessage({ sessionId, role: 'user', content: message, kbVersion: kbVersionAtAsk });

    let turn;
    try {
      turn = await runAgentTurn({ sessionId, message, services });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err?.code === 'SERVICE_NOT_CONFIGURED') throw new AppError('SERVICE_NOT_CONFIGURED', err.message);
      const status = err?.status ?? err?.response?.status;
      throw new AppError('UPSTREAM_ERROR', `Agent run failed: ${err?.message ?? 'unknown error'}`, { cause: err, status: status === 429 ? 429 : 502 });
    }

    db.addMessage({
      sessionId,
      role: 'assistant',
      content: turn.answer,
      sources: turn.sources,
      telemetry: turn.telemetry,
      reactSteps: turn.reactSteps,
      kbVersion: turn.telemetry.kbVersion,
    });
    db.updateSessionAfterTurn({
      id: sessionId,
      kbVersion: turn.telemetry.kbVersion,
      inputTokens: turn.telemetry.inputTokens,
      outputTokens: turn.telemetry.outputTokens,
      costUsd: turn.telemetry.costUsd,
    });

    res.json({
      sessionId,
      title: db.getSession(sessionId).title,
      answer: turn.answer,
      sources: turn.sources,
      reactSteps: turn.reactSteps,
      telemetry: turn.telemetry,
    });
  });
  return r;
}
