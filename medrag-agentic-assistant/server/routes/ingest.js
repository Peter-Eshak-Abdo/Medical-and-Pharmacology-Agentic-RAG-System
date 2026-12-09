import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AppError, zodDetails } from '../errors.js';
import { ingestBuffer, fileTypeFromName, SUPPORTED_TYPES } from '../ingestion.js';
import { CATEGORIES, findCatalogEntry } from '../drugCatalog.js';
import { entryFromName } from '../openfda.js';
import { writeMonographPdf } from '../monographPdf.js';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILES = 10;

const UploadFields = z.object({
  category: z.string().trim().max(60).optional().transform((v) => v || undefined),
  drugName: z.string().trim().max(80).optional().transform((v) => v || undefined),
});

export const OpenFdaBody = z.object({
  drugName: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[A-Za-z0-9 \-/,.()+]+$/, 'Use the English generic drug name (letters, digits, spaces, - / , . ( ) +)'),
  category: z.enum(CATEGORIES).optional(),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES },
  fileFilter: (_req, file, cb) => {
    // multer decodes names as latin1; restore UTF-8 (Arabic file names).
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    if (!fileTypeFromName(file.originalname)) {
      cb(new AppError('UNSUPPORTED_FILE_TYPE', `${file.originalname}: supported types are ${SUPPORTED_TYPES.join(', ')}`));
    } else cb(null, true);
  },
});

const requireVectorStore = async (services) => {
  if (services.vectorStoreInit) await services.vectorStoreInit;
  if (!services.vectorStore.status.ready) {
    throw new AppError('SERVICE_NOT_CONFIGURED', `Vector store not ready: ${services.vectorStore.status.error}`);
  }
};

export function ingestRouter(services) {
  const r = Router();

  r.post('/', upload.array('files', MAX_FILES), async (req, res) => {
    const fields = UploadFields.safeParse(req.body ?? {});
    if (!fields.success) throw new AppError('VALIDATION_ERROR', 'Invalid upload fields', { details: zodDetails(fields.error) });
    const files = req.files ?? [];
    if (files.length === 0) throw new AppError('VALIDATION_ERROR', 'No files uploaded (multipart field "files")');
    await requireVectorStore(services);
    fs.mkdirSync(services.config.paths.uploadsDir, { recursive: true });

    const ingested = [];
    const failed = [];
    for (const f of files) {
      try {
        const result = await ingestBuffer(
          { buffer: f.buffer, originalName: f.originalname, origin: 'upload', category: fields.data.category, drugName: fields.data.drugName },
          services,
        );
        fs.writeFileSync(path.join(services.config.paths.uploadsDir, `${result.sourceId}${path.extname(f.originalname)}`), f.buffer);
        ingested.push(result);
      } catch (err) {
        failed.push({ name: f.originalname, code: err.code ?? 'INTERNAL_ERROR', message: err.message });
      }
    }
    if (ingested.length === 0) {
      const first = failed[0];
      throw new AppError(first.code in { UNSUPPORTED_FILE_TYPE: 1, EMPTY_DOCUMENT: 1, INVALID_JSON: 1, SERVICE_NOT_CONFIGURED: 1 } ? first.code : 'UPSTREAM_ERROR', first.message, { details: failed });
    }
    res.status(201).json({ ingested, failed, knowledgeBaseVersion: services.db.getKbVersion() });
  });

  r.post('/openfda', async (req, res) => {
    const body = OpenFdaBody.safeParse(req.body ?? {});
    if (!body.success) throw new AppError('VALIDATION_ERROR', 'Invalid request', { details: zodDetails(body.error) });
    await requireVectorStore(services);
    const catalogEntry = findCatalogEntry(body.data.drugName);
    const entry = catalogEntry ?? entryFromName(body.data.drugName, body.data.category ?? 'Uncategorized');
    if (body.data.category) entry.category = body.data.category;

    let fetched;
    try {
      fetched = await services.openfda.fetchBestLabel(entry);
    } catch (err) {
      throw new AppError('UPSTREAM_ERROR', `openFDA request failed: ${err.message}`, { cause: err });
    }
    if (!fetched) throw new AppError('DRUG_NOT_FOUND', `openFDA has no drug label matching "${body.data.drugName}"`);
    const { monograph } = fetched;
    const { jsonDir, pdfDir } = services.config.paths;
    fs.mkdirSync(jsonDir, { recursive: true });
    fs.writeFileSync(path.join(jsonDir, `${monograph.slug}.json`), JSON.stringify(monograph, null, 2));
    const pdfPath = path.join(pdfDir, `${monograph.slug}.pdf`);
    await writeMonographPdf(monograph, pdfPath);

    const result = await ingestBuffer(
      {
        buffer: fs.readFileSync(pdfPath),
        originalName: `${monograph.slug}.pdf`,
        origin: 'openfda',
        category: monograph.category,
        drugName: monograph.drugName,
        extraMetadata: { ...monograph.provenance, genericName: monograph.genericName, brandNames: monograph.brandNames },
      },
      services,
    );
    res.status(201).json({
      source: result,
      drug: {
        drugName: monograph.drugName,
        genericName: monograph.genericName,
        brandNames: monograph.brandNames,
        setId: monograph.provenance.setId,
        effectiveTime: monograph.provenance.effectiveTime,
      },
      knowledgeBaseVersion: result.knowledgeBaseVersion,
    });
  });
  return r;
}
