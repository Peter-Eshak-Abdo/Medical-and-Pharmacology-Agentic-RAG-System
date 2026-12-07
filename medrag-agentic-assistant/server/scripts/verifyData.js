#!/usr/bin/env node
// Validate the generated real data: JSON schema/sections, PDF validity and extractable text.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { extractPdfText } from '../ingestion.js';

const { jsonDir, pdfDir, referencesDir } = config.paths;
const min = config.openfda.minRequiredDrugs;
const problems = [];
let valid = 0;
const jsons = fs.existsSync(jsonDir) ? fs.readdirSync(jsonDir).filter((f) => f.endsWith('.json')).sort() : [];

for (const f of jsons) {
  const slug = path.basename(f, '.json');
  const mono = JSON.parse(fs.readFileSync(path.join(jsonDir, f), 'utf8'));
  const issues = [];
  if (mono.schema !== 'medrag.monograph.v1') issues.push('wrong schema');
  if (!mono.provenance?.setId) issues.push('missing set_id provenance');
  const good = (mono.sections ?? []).filter((s) => s.text?.length >= 40);
  if (good.length < 3) issues.push(`only ${good.length} sections with >= 40 chars`);
  const pdfPath = path.join(pdfDir, `${slug}.pdf`);
  if (!fs.existsSync(pdfPath)) issues.push('PDF missing');
  else {
    const buf = fs.readFileSync(pdfPath);
    if (buf.subarray(0, 4).toString() !== '%PDF') issues.push('PDF magic bytes missing');
    if (buf.length <= 2048) issues.push(`PDF too small (${buf.length} bytes)`);
    const { text } = await extractPdfText(buf);
    if (text.length < 1000) issues.push(`PDF text too short (${text.length} chars)`);
    if (!text.toLowerCase().includes(mono.drugName.toLowerCase())) issues.push('drug name not found in PDF text');
  }
  if (issues.length) problems.push(`${slug}: ${issues.join('; ')}`);
  else valid++;
}

const refs = fs.existsSync(referencesDir) ? fs.readdirSync(referencesDir).filter((f) => f.endsWith('.pdf')) : [];
console.log(`Monographs: ${valid}/${jsons.length} valid JSON+PDF pairs. Clinical reference PDFs: ${refs.length}.`);
for (const p of problems) console.log(`  - ${p}`);
if (valid < min) {
  console.error(`ERROR: ${valid} valid monographs, ${min} required. Run "npm run fetch:data".`);
  process.exit(1);
}
if (refs.length < 4) {
  console.error('ERROR: expected 4 clinical reference PDFs.');
  process.exit(1);
}
console.log('Data verification passed.');
