#!/usr/bin/env node
// Fetch REAL FDA drug labels from the openFDA Drug Label API, write monograph JSON + PDF files,
// and generate the clinical reference documents. Exits non-zero if fewer than MIN_REQUIRED_DRUGS succeed.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { DRUG_CATALOG } from '../drugCatalog.js';
import { OpenFdaClient } from '../openfda.js';
import { writeMonographPdf, writeReferencePdf, referenceToText } from '../monographPdf.js';
import { STATIC_REFERENCES, compileRenalHepaticGuide } from '../clinicalReferences.js';

const { jsonDir, pdfDir, referencesDir, fetchReport } = config.paths;
for (const d of [jsonDir, pdfDir, referencesDir]) fs.mkdirSync(d, { recursive: true });

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim().toLowerCase())) : null;
const catalog = only ? DRUG_CATALOG.filter((d) => only.has(d.slug) || only.has(d.name.toLowerCase())) : DRUG_CATALOG;

const client = new OpenFdaClient({ baseUrl: config.openfda.baseUrl, apiKey: config.openfda.apiKey });
const report = { startedAt: new Date().toISOString(), requested: catalog.length, succeeded: 0, failed: [], drugs: [], references: [] };
const monographs = [];

console.log(`Fetching ${catalog.length} real drug labels from ${config.openfda.baseUrl}${config.openfda.apiKey ? ' (with API key)' : ''}`);

for (const [i, entry] of catalog.entries()) {
  const tag = `[${String(i + 1).padStart(2)}/${catalog.length}] ${entry.name}`;
  try {
    const result = await client.fetchBestLabel(entry);
    if (!result) {
      report.failed.push({ name: entry.name, reason: 'No matching label in openFDA' });
      console.log(`${tag}: NOT FOUND`);
      continue;
    }
    const { monograph } = result;
    const jsonPath = path.join(jsonDir, `${monograph.slug}.json`);
    const pdfPath = path.join(pdfDir, `${monograph.slug}.pdf`);
    fs.writeFileSync(jsonPath, JSON.stringify(monograph, null, 2));
    const pdfBytes = await writeMonographPdf(monograph, pdfPath);
    monographs.push(monograph);
    report.succeeded++;
    report.drugs.push({
      slug: monograph.slug,
      name: monograph.drugName,
      category: monograph.category,
      genericName: monograph.genericName,
      setId: monograph.provenance.setId,
      effectiveTime: monograph.provenance.effectiveTime,
      sections: monograph.sections.map((s) => s.title),
      pdfBytes,
    });
    console.log(`${tag}: OK  ${monograph.genericName} | ${monograph.sections.length} sections | ${(pdfBytes / 1024).toFixed(0)} KB PDF`);
  } catch (err) {
    report.failed.push({ name: entry.name, reason: err.message });
    console.log(`${tag}: FAILED ${err.message}`);
  }
}

// Clinical reference documents (static evidence summaries + guide compiled from the real labels).
if (!only) {
  const allMonographs = fs
    .readdirSync(jsonDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(jsonDir, f), 'utf8')))
    .filter((m) => m.schema === 'medrag.monograph.v1');
  const references = [...STATIC_REFERENCES, compileRenalHepaticGuide(allMonographs)];
  for (const ref of references) {
    fs.writeFileSync(path.join(referencesDir, `${ref.slug}.txt`), referenceToText(ref));
    const bytes = await writeReferencePdf(ref, path.join(referencesDir, `${ref.slug}.pdf`));
    report.references.push({ slug: ref.slug, title: ref.title, sections: ref.sections.length, pdfBytes: bytes });
    console.log(`Reference: ${ref.title} (${ref.sections.length} sections, ${(bytes / 1024).toFixed(0)} KB)`);
  }
}

report.finishedAt = new Date().toISOString();
report.openFdaRequests = client.requestCount;
if (!only) fs.writeFileSync(fetchReport, JSON.stringify(report, null, 2));

console.log(`\nSucceeded: ${report.succeeded}/${report.requested} drugs. Failed: ${report.failed.length}.`);
for (const f of report.failed) console.log(`  - ${f.name}: ${f.reason}`);
const min = only ? 1 : config.openfda.minRequiredDrugs;
if (report.succeeded < min) {
  console.error(`ERROR: only ${report.succeeded} drugs fetched; at least ${min} required.`);
  process.exit(1);
}
console.log(`Data written to ${path.relative(config.paths.root, config.paths.dataDir)}/ (medical_json, medical_pdfs, clinical_references).`);
