import { Router } from 'express';
import { z } from 'zod';
import { deleteSource } from '../ingestion.js';
import { AppError, zodDetails } from '../errors.js';

const IdParams = z.object({ id: z.string().min(1).max(200) });
const ListQuery = z.object({ q: z.string().max(100).optional() });

export function sourcesRouter(services) {
  const r = Router();
  r.get('/', (req, res) => {
    const q = ListQuery.safeParse(req.query);
    if (!q.success) throw new AppError('VALIDATION_ERROR', 'Invalid query', { details: zodDetails(q.error) });
    const term = q.data.q?.toLowerCase();
    const all = services.db.listSources();
    const sources = term ? all.filter((s) => `${s.name} ${s.drugName ?? ''} ${s.category ?? ''}`.toLowerCase().includes(term)) : all;
    res.json({ sources, totals: services.db.getKbTotals(), knowledgeBaseVersion: services.db.getKbVersion() });
  });
  r.delete('/:id', async (req, res) => {
    const p = IdParams.safeParse(req.params);
    if (!p.success) throw new AppError('VALIDATION_ERROR', 'Invalid source id', { details: zodDetails(p.error) });
    if (!services.db.getSource(p.data.id)) throw new AppError('NOT_FOUND', `Source "${p.data.id}" not found`);
    if (services.vectorStoreInit) await services.vectorStoreInit;
    if (!services.vectorStore.status.ready) throw new AppError('SERVICE_NOT_CONFIGURED', `Vector store unavailable: ${services.vectorStore.status.error}`);
    res.json(await deleteSource(p.data.id, services));
  });
  return r;
}
