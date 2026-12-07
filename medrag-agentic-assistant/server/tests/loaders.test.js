import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { loadBuffer, parseJsonDocument, parseCsvDocument, fileTypeFromName } from '../ingestion.js';
import { writeReferencePdf, referenceToText } from '../monographPdf.js';
import { STATIC_REFERENCES } from '../clinicalReferences.js';
import { DRUG_CATALOG } from '../drugCatalog.js';
import { tmpDir, realMonographs, HAS_REAL_DATA, NO_DATA_REASON } from './helpers.js';

const who = STATIC_REFERENCES.find((r) => r.slug === 'who-essential-medicines-overview');

describe('multi-format loaders', () => {
  it('detects supported file types', () => {
    expect(fileTypeFromName('a.PDF')).toBe('pdf');
    expect(fileTypeFromName('a.csv')).toBe('csv');
    expect(fileTypeFromName('a.docx')).toBeNull();
  });

  it('loads PDF with sections', async () => {
    const file = path.join(tmpDir(), 'who.pdf');
    await writeReferencePdf(who, file);
    const raw = await loadBuffer(fs.readFileSync(file), 'who.pdf');
    expect(raw.type).toBe('pdf');
    expect(raw.sections.map((s) => s.section)).toContain('AWaRe Antibiotic Classification');
    expect(raw.charCount).toBeGreaterThan(2000);
    expect(raw.meta.metadata.pages).toBeGreaterThanOrEqual(1);
  });

  it('loads TXT with == Section == markers', async () => {
    const raw = await loadBuffer(Buffer.from(referenceToText(who), 'utf8'), 'who.txt');
    expect(raw.type).toBe('txt');
    expect(raw.sections.find((s) => s.section === 'Selection Criteria').text).toMatch(/cost-effectiveness/);
  });

  it('loads CSV rows into cited row blocks', async () => {
    const csv = ['drug_name,category,search_terms', ...DRUG_CATALOG.map((d) => `${d.name},${d.category},"${d.terms.join(' + ')}"`)].join('\n');
    const parsed = parseCsvDocument(csv);
    expect(parsed.meta.metadata.rows).toBe(DRUG_CATALOG.length);
    expect(parsed.sections[0].section).toBe('CSV Rows 1-10');
    expect(parsed.sections[0].text).toContain('drug_name: Lisinopril');
    const raw = await loadBuffer(Buffer.from(csv), 'catalog.csv');
    expect(raw.sections.length).toBe(Math.ceil(DRUG_CATALOG.length / 10));
  });

  it('parses generic JSON by flattening key paths', () => {
    const parsed = parseJsonDocument(JSON.stringify({ title: who.title, references: who.references }), 'who.json');
    expect(parsed.sections[0].section).toBe('JSON Content');
    expect(parsed.sections[0].text).toContain('title: WHO Model List of Essential Medicines - Overview');
  });

  it('rejects malformed JSON and unsupported/empty files', async () => {
    await expect(loadBuffer(Buffer.from('{"a":'), 'bad.json')).rejects.toMatchObject({ code: 'INVALID_JSON' });
    await expect(loadBuffer(Buffer.from('x'), 'note.docx')).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
    await expect(loadBuffer(Buffer.from('   '), 'empty.txt')).rejects.toMatchObject({ code: 'EMPTY_DOCUMENT' });
  });

  it.skipIf(!HAS_REAL_DATA)(`loads real monograph JSON with exact FDA sections and provenance (${HAS_REAL_DATA ? 'real data' : NO_DATA_REASON})`, async () => {
    const [mono] = realMonographs(1);
    const raw = await loadBuffer(Buffer.from(JSON.stringify(mono)), `${mono.slug}.json`);
    expect(raw.meta.drugName).toBe(mono.drugName);
    expect(raw.meta.metadata.setId).toBe(mono.provenance.setId);
    expect(raw.sections.map((s) => s.section)).toEqual(mono.sections.map((s) => s.title));
  });
});
