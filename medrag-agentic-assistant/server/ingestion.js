// Multi-source ingestion: load (PDF/TXT/JSON/CSV) -> detect sections -> chunk (1000/200) -> embed+upsert in
// batches of 96 -> register in SQLite -> bump knowledge-base version.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import { parse as parseCsv } from 'csv-parse/sync';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import { Document } from '@langchain/core/documents';
import { AppError } from './errors.js';
import { slugify } from './drugCatalog.js';
import { SECTION_TITLE_BY_KEY, normalizeLabel, cleanLabelText } from './openfda.js';
import { countTokens } from './tokenCounter.js';

export const SUPPORTED_TYPES = Object.freeze(['pdf', 'txt', 'json', 'csv']);

const FDA_HEADINGS = [
  'BOXED WARNING',
  'WARNING',
  'INDICATIONS AND USAGE',
  'DOSAGE AND ADMINISTRATION',
  'DOSAGE FORMS AND STRENGTHS',
  'CONTRAINDICATIONS',
  'WARNINGS AND PRECAUTIONS',
  'WARNINGS',
  'PRECAUTIONS',
  'ADVERSE REACTIONS',
  'DRUG INTERACTIONS',
  'USE IN SPECIFIC POPULATIONS',
  'OVERDOSAGE',
  'DESCRIPTION',
  'CLINICAL PHARMACOLOGY',
  'NONCLINICAL TOXICOLOGY',
  'CLINICAL STUDIES',
  'HOW SUPPLIED/STORAGE AND HANDLING',
  'PATIENT COUNSELING INFORMATION',
];
const FDA_HEADING_RE = new RegExp(`^\\s*(?:\\d{1,2}\\s+)?(${FDA_HEADINGS.map((h) => h.replace('/', '\\/')).join('|')})\\s*$`);
const MARKED_HEADING_RE = /^\s*==\s*(.+?)\s*==\s*$/;

const titleCase = (s) =>
  s
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (['and', 'of', 'in', 'for', 'a'].includes(w) && i > 0 ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');

export function fileTypeFromName(name) {
  const ext = path.extname(name).slice(1).toLowerCase();
  return SUPPORTED_TYPES.includes(ext) ? ext : null;
}

/**
 * Split text into sections. Recognises "== Title ==" markers (written by our PDF generator) and
 * standard FDA label headings on their own line. Text before the first heading becomes "Overview".
 */
export function detectSections(text, fallbackTitle = 'Full Text') {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  let current = { section: null, lines: [] };
  let found = false;
  for (const line of lines) {
    const marked = line.match(MARKED_HEADING_RE);
    const fda = !marked && line.match(FDA_HEADING_RE);
    if (marked || fda) {
      found = true;
      if (current.lines.join('').trim()) sections.push(current);
      current = { section: marked ? marked[1].trim() : titleCase(fda[1]), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.join('').trim()) sections.push(current);
  return sections
    .map((s) => ({
      section: s.section ?? (found ? 'Overview' : fallbackTitle),
      text: s.lines.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(),
    }))
    .filter((s) => s.text.length > 0);
}

/** Remove the page-footer lines that our PDF generator adds (they carry no clinical content). */
function stripPdfArtifacts(text) {
  return text
    .split('\n')
    .filter((l) => !/ - page \d+ of \d+\s*$/.test(l) && !/^--\s*\d+\s*of\s*\d+\s*--$/.test(l.trim()))
    .join('\n');
}

export async function extractPdfText(buffer) {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return { text: stripPdfArtifacts(result.text ?? ''), pages: result.total ?? result.pages?.length ?? 0 };
  } finally {
    await parser.destroy();
  }
}

function flattenJson(value, prefix = '', out = []) {
  if (value === null || value === undefined) return out;
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v !== 'object' || v === null)) {
      out.push(`${prefix}: ${value.join('; ')}`);
    } else {
      value.forEach((v, i) => flattenJson(v, `${prefix}[${i}]`, out));
    }
  } else if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) flattenJson(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out.push(`${prefix}: ${value}`);
  }
  return out;
}

function looksLikeOpenFdaLabel(obj) {
  return obj && typeof obj === 'object' && obj.openfda && Object.keys(SECTION_TITLE_BY_KEY).some((k) => Array.isArray(obj[k]));
}

/** Parse JSON input into {sections, meta}. Supports our monograph schema, raw openFDA labels, and generic JSON. */
export function parseJsonDocument(text, name) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new AppError('INVALID_JSON', `${name}: ${err.message}`);
  }
  if (data?.schema === 'medrag.monograph.v1') {
    return {
      sections: data.sections.map((s) => ({ section: s.title, text: s.text })),
      meta: {
        drugName: data.drugName,
        category: data.category,
        origin: 'openfda',
        metadata: { ...data.provenance, genericName: data.genericName, brandNames: data.brandNames },
      },
    };
  }
  const label = looksLikeOpenFdaLabel(data) ? data : Array.isArray(data?.results) && looksLikeOpenFdaLabel(data.results[0]) ? data.results[0] : null;
  if (label) {
    const generic = label.openfda?.generic_name?.[0] ?? path.basename(name, '.json');
    const mono = normalizeLabel(label, { name: titleCase(generic), category: 'Uncategorized', terms: [generic.toLowerCase()] }, 'uploaded openFDA JSON');
    return {
      sections: mono.sections.map((s) => ({ section: s.title, text: s.text })),
      meta: { drugName: mono.drugName, origin: 'upload', metadata: { setId: mono.provenance.setId, effectiveTime: mono.provenance.effectiveTime } },
    };
  }
  return { sections: [{ section: 'JSON Content', text: flattenJson(data).join('\n') }], meta: {} };
}

const DRUG_COLUMNS = ['drug', 'drug_name', 'drugname', 'medication', 'generic_name', 'name'];

/** Parse CSV into row blocks ("col: value" lines), 10 rows per section so citations point at row ranges. */
export function parseCsvDocument(text) {
  const records = parseCsv(text, { columns: true, skip_empty_lines: true, bom: true, relax_column_count: true, trim: true });
  const sections = [];
  const rowsPerBlock = 10;
  for (let i = 0; i < records.length; i += rowsPerBlock) {
    const block = records.slice(i, i + rowsPerBlock);
    const body = block
      .map((r, j) => `Row ${i + j + 1}: ` + Object.entries(r).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}: ${v}`).join(' | '))
      .join('\n');
    sections.push({ section: `CSV Rows ${i + 1}-${i + block.length}`, text: body });
  }
  const drugCol = records.length ? Object.keys(records[0]).find((k) => DRUG_COLUMNS.includes(k.toLowerCase())) : null;
  const drugs = drugCol ? [...new Set(records.map((r) => r[drugCol]).filter(Boolean))] : [];
  return { sections, meta: { drugName: drugs.length === 1 ? drugs[0] : null, metadata: { rows: records.length, columns: records.length ? Object.keys(records[0]) : [] } } };
}

/** Infer the drug name from the first lines of a document (our monographs start with the drug name). */
function inferDrugName(text, fallbackName) {
  const firstLine = String(text).split('\n').map((l) => l.trim()).find(Boolean);
  if (firstLine && firstLine.length <= 60 && /^[A-Za-z][A-Za-z0-9 ,/&()+-]*$/.test(firstLine)) return firstLine;
  return fallbackName;
}

/**
 * Load a file buffer into a normalized RawDoc: { type, sections:[{section,text}], meta, charCount }.
 */
export async function loadBuffer(buffer, originalName) {
  const type = fileTypeFromName(originalName);
  if (!type) throw new AppError('UNSUPPORTED_FILE_TYPE', `${originalName}: supported types are ${SUPPORTED_TYPES.join(', ')}`);
  let parsed;
  if (type === 'pdf') {
    const { text, pages } = await extractPdfText(buffer);
    const sections = detectSections(text);
    parsed = { sections, meta: { drugName: inferDrugName(text, null), metadata: { pages } } };
  } else if (type === 'txt') {
    const text = buffer.toString('utf8');
    parsed = { sections: detectSections(text), meta: { drugName: inferDrugName(text, null) } };
  } else if (type === 'json') {
    parsed = parseJsonDocument(buffer.toString('utf8'), originalName);
  } else {
    parsed = parseCsvDocument(buffer.toString('utf8'));
  }
  const charCount = parsed.sections.reduce((n, s) => n + s.text.length, 0);
  if (charCount < 20) throw new AppError('EMPTY_DOCUMENT', `${originalName}: no extractable text`);
  return { type, sections: parsed.sections, meta: parsed.meta ?? {}, charCount };
}

export function createSplitter({ chunkSize = 1000, chunkOverlap = 200 } = {}) {
  // Word-boundary separators: LangChain builds the overlap from whole splits, so word-sized splits guarantee an
  // overlap of ~200 characters between consecutive chunks. Paragraph/sentence-sized splits longer than the overlap
  // (common in FDA labels) would silently produce chunks with NO overlap. Newlines are preserved inside chunks.
  return new RecursiveCharacterTextSplitter({ chunkSize, chunkOverlap, separators: [' ', ''] });
}

/**
 * Chunk each section separately so that no chunk mixes two sections. Every chunk is prefixed with a short
 * "[Drug - Section]" header; the header is included in the chunkSize budget.
 */
export async function chunkSections(sections, { chunkSize = 1000, chunkOverlap = 200, baseMetadata = {} } = {}) {
  const docs = [];
  for (const s of sections) {
    const header = `[${baseMetadata.drugName ? `${baseMetadata.drugName} - ` : ''}${s.section}]`.slice(0, 80) + '\n';
    const splitter = createSplitter({ chunkSize: chunkSize - header.length, chunkOverlap });
    const pieces = await splitter.splitText(s.text);
    for (const piece of pieces) {
      docs.push(new Document({ pageContent: header + piece, metadata: { ...baseMetadata, section: s.section } }));
    }
  }
  const total = docs.length;
  docs.forEach((d, i) => {
    d.metadata.chunkIndex = i;
    d.metadata.totalChunks = total;
    d.id = `${d.metadata.sourceId}::${i}`;
  });
  return docs;
}

export function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sourceIdFor({ origin, name, buffer }) {
  const base = slugify(path.basename(name, path.extname(name)));
  return origin === 'upload' ? `upload-${base}-${sha256(buffer).slice(0, 8)}` : base;
}

/**
 * Full ingestion of one file buffer. Requires a ready vector store.
 * Returns { sourceId, name, type, chunks, characters, sections, replaced, knowledgeBaseVersion }.
 */
export async function ingestBuffer({ buffer, originalName, origin = 'upload', category, drugName, extraMetadata = {} }, { db, vectorStore, config, onProgress }) {
  const raw = await loadBuffer(buffer, originalName);
  const sourceId = sourceIdFor({ origin, name: originalName, buffer });
  const finalDrug = drugName || raw.meta.drugName || null;
  const finalCategory = category || raw.meta.category || (origin === 'reference' ? 'Clinical Reference' : 'Uncategorized');
  const finalOrigin = raw.meta.origin === 'openfda' && origin !== 'upload' ? 'openfda' : origin;

  const docs = await chunkSections(raw.sections, {
    chunkSize: config.rag.chunkSize,
    chunkOverlap: config.rag.chunkOverlap,
    baseMetadata: {
      sourceId,
      sourceName: originalName,
      sourceType: raw.type,
      origin: finalOrigin,
      drugName: finalDrug ?? '',
      category: finalCategory,
    },
  });

  const existing = db.getSource(sourceId);
  if (existing) {
    const oldIds = db.getChunkIds(sourceId);
    if (oldIds.length) await vectorStore.deleteByIds(oldIds);
  }
  await vectorStore.upsertDocuments(docs, { batchSize: config.rag.batchSize, onProgress });

  const kbVersion = db.replaceSource(
    {
      id: sourceId,
      name: originalName,
      type: raw.type,
      origin: finalOrigin,
      drugName: finalDrug,
      category: finalCategory,
      charCount: raw.charCount,
      bytes: buffer.length,
      sha256: sha256(buffer),
      metadata: { ...raw.meta.metadata, ...extraMetadata, sections: [...new Set(raw.sections.map((s) => s.section))] },
    },
    docs.map((d) => ({
      id: d.id,
      sourceId,
      chunkIndex: d.metadata.chunkIndex,
      section: d.metadata.section,
      charCount: d.pageContent.length,
      tokenCount: countTokens(d.pageContent),
    })),
  );

  return {
    sourceId,
    name: originalName,
    type: raw.type,
    chunks: docs.length,
    characters: raw.charCount,
    sections: [...new Set(raw.sections.map((s) => s.section))],
    replaced: Boolean(existing),
    knowledgeBaseVersion: kbVersion,
  };
}

export async function ingestFile(filePath, options, deps) {
  const buffer = fs.readFileSync(filePath);
  return ingestBuffer({ buffer, originalName: path.basename(filePath), ...options }, deps);
}

export async function deleteSource(sourceId, { db, vectorStore }) {
  const source = db.getSource(sourceId);
  if (!source) throw new AppError('NOT_FOUND', `Source "${sourceId}" not found`);
  const ids = db.getChunkIds(sourceId);
  if (ids.length) await vectorStore.deleteByIds(ids);
  const kbVersion = db.deleteSource(sourceId);
  return { deleted: sourceId, vectorsDeleted: ids.length, knowledgeBaseVersion: kbVersion };
}

export { cleanLabelText };
