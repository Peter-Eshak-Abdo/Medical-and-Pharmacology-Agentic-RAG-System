import { Router } from 'express';
import { z } from 'zod';
import { AppError, zodDetails } from '../errors.js';

const IdParams = z.object({ id: z.uuid() });

export function sessionsRouter(services) {
  const r = Router();
  const parseId = (req) => {
    const p = IdParams.safeParse(req.params);
    if (!p.success) throw new AppError('VALIDATION_ERROR', 'Invalid session id', { details: zodDetails(p.error) });
    return p.data.id;
  };
  r.get('/', (_req, res) => {
    res.json({ sessions: services.db.listSessions().map(({ summary, ...s }) => ({ ...s, hasSummary: Boolean(summary) })) });
  });
  r.get('/:id', (req, res) => {
    const id = parseId(req);
    const session = services.db.getSession(id);
    if (!session) throw new AppError('NOT_FOUND', `Session ${id} not found`);
    res.json({ session, messages: services.db.listMessages(id) });
  });
  r.delete('/:id', async (req, res) => {
    const id = parseId(req);
    if (!services.db.deleteSession(id)) throw new AppError('NOT_FOUND', `Session ${id} not found`);
    await services.checkpointer.deleteThread(id);
    res.json({ deleted: id });
  });
  return r;
}
