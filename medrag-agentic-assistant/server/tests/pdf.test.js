import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { writeReferencePdf, writeMonographPdf } from '../monographPdf.js';
import { extractPdfText, detectSections } from '../ingestion.js';
import { STATIC_REFERENCES } from '../clinicalReferences.js';
import { tmpDir, realMonographs, HAS_REAL_DATA, NO_DATA_REASON } from './helpers.js';

describe('PDF generation (pdfkit) and extraction (pdf-parse)', () => {
  it('round-trips a clinical reference PDF with exact section headings', async () => {
    const dir = tmpDir();
    const ref = STATIC_REFERENCES.find((r) => r.slug === 'hypertension-clinical-summary');
    const file = path.join(dir, `${ref.slug}.pdf`);
    const bytes = await writeReferencePdf(ref, file);
    const buf = fs.readFileSync(file);
    expect(bytes).toBeGreaterThan(2048);
    expect(buf.subarray(0, 4).toString()).toBe('%PDF');
    const { text, pages } = await extractPdfText(buf);
    expect(pages).toBeGreaterThanOrEqual(1);
    const titles = detectSections(text).map((s) => s.section);
    for (const s of ref.sections) expect(titles).toContain(s.title);
    expect(text).toContain('Stage 2 hypertension');
    expect(text).not.toMatch(/page \d+ of \d+/);
  });

  it.skipIf(!HAS_REAL_DATA)(`renders real FDA monographs to valid PDFs that keep every section (${HAS_REAL_DATA ? 'real data' : NO_DATA_REASON})`, async () => {
    const dir = tmpDir();
    for (const mono of realMonographs(3)) {
      const file = path.join(dir, `${mono.slug}.pdf`);
      await writeMonographPdf(mono, file);
      const { text } = await extractPdfText(fs.readFileSync(file));
      const titles = detectSections(text).map((s) => s.section);
      for (const s of mono.sections) expect(titles).toContain(s.title);
      expect(text).toContain(mono.drugName);
    }
  });
});
