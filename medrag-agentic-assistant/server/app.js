// Express application factory (no network listeners here, so it can be tested with supertest).
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { AppError } from './errors.js';
import { healthRouter } from './routes/health.js';
import { ingestRouter } from './routes/ingest.js';
import { sourcesRouter } from './routes/sources.js';
import { chatRouter } from './routes/chat.js';
import { sessionsRouter } from './routes/sessions.js';

const limiter = (windowMs, limit) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', 'Too many requests, please slow down')),
  });

export function createApp(services, { rateLimits = { global: 300, chat: 30, ingest: 10 } } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', services.config.nodeEnv === 'production' ? 1 : 'loopback');
  app.use(cors({ origin: [services.config.clientOrigin, `http://localhost:${services.config.port}`] }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', limiter(15 * 60 * 1000, rateLimits.global));
  app.use('/api/health', healthRouter(services));
  app.use('/api/ingest', limiter(60 * 1000, rateLimits.ingest), ingestRouter(services));
  app.use('/api/sources', sourcesRouter(services));
  app.use('/api/chat', limiter(60 * 1000, rateLimits.chat), chatRouter(services));
  app.use('/api/sessions', sessionsRouter(services));
  app.use('/api', (req, _res, next) => next(new AppError('NOT_FOUND', `No route ${req.method} ${req.originalUrl}`)));

  app.get('/healthz', (_req, res) => res.json({ status: 'ok', service: 'medrag-api', health: '/api/health' }));

  // Production: serve the built React client.
  const dist = services.config.paths.clientDist;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    app.get('/', (_req, res) => res.json({ status: 'ok', service: 'medrag-api', health: '/api/health' }));
  }

  // Central error handler -> { error: { code, message, details? } }
  app.use((err, _req, res, _next) => {
    let e = err;
    if (err instanceof multer.MulterError) {
      e = err.code === 'LIMIT_FILE_SIZE'
        ? new AppError('FILE_TOO_LARGE', `File exceeds the ${Math.round(20)} MB limit`)
        : new AppError('VALIDATION_ERROR', `Upload error: ${err.message}`);
    } else if (err?.type === 'entity.parse.failed') {
      e = new AppError('INVALID_JSON', 'Request body is not valid JSON');
    } else if (err?.type === 'entity.too.large') {
      e = new AppError('VALIDATION_ERROR', 'Request body too large');
    } else if (!(err instanceof AppError)) {
      console.error('[error]', err);
      e = new AppError('INTERNAL_ERROR', 'Internal server error');
    } else if (e.status >= 500) {
      console.error(`[error] ${e.code}: ${e.message}`);
    }
    const body = { error: { code: e.code, message: e.message } };
    if (e.details) body.error.details = e.details;
    res.status(e.status).json(body);
  });
  return app;
}
