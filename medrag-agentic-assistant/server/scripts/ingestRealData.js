#!/usr/bin/env node
// Bulk-ingest the real generated data (FDA monograph PDFs + clinical reference PDFs) into Pinecone.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { openDatabase } from '../db.js';
import { MedicalVectorStore } from '../vectorStore.js';
import { ingestFile } from '../ingestion.js';
import { STATIC_REFERENCES } from '../clinicalReferences.js';

const { pdfDir, jsonDir, referencesDir, sqliteFile } = config.paths;
const vectorStore = new MedicalVectorStore(config);
const status = await vectorStore.init();
if (!status.ready) {
  console.error(`Pinecone/embeddings not ready: ${status.error}`);
  console.error('Set PINECONE_API_KEY (and the embedding key) in .env - see README.md.');
  process.exit(1);
}
console.log(`Pinecone index "${config.pinecone.index}" ready (dimension ${status.indexDimension}, ${status.metric}); ${status.vectorCount ?? 0} vectors in namespace "${config.pinecone.namespace}".`);
const db = openDatabase(sqliteFile);

const listPdfs = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort() : []);
const drugPdfs = listPdfs(pdfDir);
const refPdfs = listPdfs(referencesDir);
if (drugPdfs.length === 0) {
  console.error(`No PDFs in ${pdfDir}. Run "npm run fetch:data" first.`);
  process.exit(1);
}

const refMeta = Object.fromEntries(STATIC_REFERENCES.map((r) => [r.slug, r]));
let totalChunks = 0;
const started = Date.now();
const jobs = [
  ...drugPdfs.map((f) => ({ file: path.join(pdfDir, f), kind: 'openfda' })),
  ...refPdfs.map((f) => ({ file: path.join(referencesDir, f), kind: 'reference' })),
];

for (const [i, job] of jobs.entries()) {
  const slug = path.basename(job.file, '.pdf');
  let options;
  if (job.kind === 'openfda') {
    const jsonPath = path.join(jsonDir, `${slug}.json`);
    const mono = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
    options = {
      origin: 'openfda',
      drugName: mono?.drugName,
      category: mono?.category,
      extraMetadata: mono ? { ...mono.provenance, genericName: mono.genericName, brandNames: mono.brandNames } : {},
    };
  } else {
    const ref = refMeta[slug];
    options = { origin: 'reference', category: 'Clinical Reference', drugName: ref?.drugName ?? (slug === 'renal-hepatic-dosing-safety-guide' ? 'Renal & Hepatic Dosing' : undefined) };
  }
  const r = await ingestFile(job.file, options, { db, vectorStore, config });
  totalChunks += r.chunks;
  console.log(`[${String(i + 1).padStart(2)}/${jobs.length}] ${r.name}: ${r.chunks} chunks (${r.sections.length} sections)${r.replaced ? ' [replaced]' : ''}`);
}

await vectorStore.refreshStats();
console.log(`\nIngested ${jobs.length} documents, ${totalChunks} chunks in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
console.log(`Knowledge base version ${db.getKbVersion()}; Pinecone namespace "${config.pinecone.namespace}" now holds ${vectorStore.status.vectorCount} vectors (stats are eventually consistent).`);
db.close();
