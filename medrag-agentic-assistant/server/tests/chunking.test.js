import { describe, it, expect } from 'vitest';
import { config } from '../config.js';
import { chunkSections, createSplitter, detectSections } from '../ingestion.js';
import { STATIC_REFERENCES, compileRenalHepaticGuide } from '../clinicalReferences.js';
import { referenceToText } from '../monographPdf.js';
import { realMonographs, HAS_REAL_DATA, NO_DATA_REASON } from './helpers.js';

const stripHeader = (s) => s.slice(s.indexOf('\n') + 1);

function assertChunking(docs) {
  expect(docs.length).toBeGreaterThan(0);
  for (const d of docs) expect(d.pageContent.length).toBeLessThanOrEqual(config.rag.chunkSize);
  let overlapsChecked = 0;
  for (let i = 1; i < docs.length; i++) {
    const prev = docs[i - 1];
    const cur = docs[i];
    if (prev.metadata.section !== cur.metadata.section) continue;
    const a = stripHeader(prev.pageContent);
    const b = stripHeader(cur.pageContent);
    // The start of the next chunk must repeat text from the tail of the previous one (<= 200 chars overlap).
    let overlap = 0;
    for (let n = Math.min(config.rag.chunkOverlap, a.length, b.length); n > 0; n--) {
      if (a.endsWith(b.slice(0, n))) {
        overlap = n;
        break;
      }
    }
    expect(overlap).toBeLessThanOrEqual(config.rag.chunkOverlap);
    // Word-boundary splitting keeps the overlap close to the configured 200 characters.
    expect(overlap).toBeGreaterThanOrEqual(config.rag.chunkOverlap - 40);
    overlapsChecked++;
  }
  return overlapsChecked;
}

describe('chunking (RecursiveCharacterTextSplitter 1000/200)', () => {
  it('uses chunkSize 1000 and chunkOverlap 200 by default', () => {
    expect(config.rag.chunkSize).toBe(1000);
    expect(config.rag.chunkOverlap).toBe(200);
    expect(config.rag.batchSize).toBe(96);
    const s = createSplitter(config.rag);
    expect(s.chunkSize).toBe(1000);
    expect(s.chunkOverlap).toBe(200);
  });

  it('chunks real clinical reference text per section with metadata, size <= 1000 and overlapping windows', async () => {
    const ref = STATIC_REFERENCES.find((r) => r.slug === 'type2-diabetes-clinical-summary');
    const sections = detectSections(referenceToText(ref));
    expect(sections.map((s) => s.section)).toContain('Metformin and Kidney Function (FDA)');
    const docs = await chunkSections(sections, { chunkSize: 1000, chunkOverlap: 200, baseMetadata: { sourceId: 't2d', drugName: 'Type 2 Diabetes Guideline' } });
    const overlaps = assertChunking(docs);
    expect(overlaps).toBeGreaterThan(0);
    docs.forEach((d, i) => {
      expect(d.metadata.chunkIndex).toBe(i);
      expect(d.metadata.totalChunks).toBe(docs.length);
      expect(d.id).toBe(`t2d::${i}`);
      expect(d.pageContent.startsWith('[Type 2 Diabetes Guideline - ')).toBe(true);
    });
  });

  it.skipIf(!HAS_REAL_DATA)(`chunks real FDA monographs and the compiled renal/hepatic guide (${HAS_REAL_DATA ? 'real data' : NO_DATA_REASON})`, async () => {
    const monos = realMonographs(5);
    for (const m of monos) {
      const docs = await chunkSections(m.sections.map((s) => ({ section: s.title, text: s.text })), {
        chunkSize: 1000,
        chunkOverlap: 200,
        baseMetadata: { sourceId: m.slug, drugName: m.drugName },
      });
      expect(assertChunking(docs)).toBeGreaterThan(0);
      expect(new Set(docs.map((d) => d.metadata.section)).size).toBe(m.sections.length);
    }
    const guide = compileRenalHepaticGuide(monos);
    expect(guide.sections.length).toBeGreaterThan(2);
  });
});
