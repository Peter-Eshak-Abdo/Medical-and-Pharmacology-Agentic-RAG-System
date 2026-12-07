// Shared test helpers. Tests only use real content: clinical reference texts, real generated data files,
// or live openFDA responses (skipped with an explicit reason when unavailable).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config.js';

export function tmpDir(prefix = 'medrag-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function realMonographs(limit = 5) {
  const dir = config.paths.jsonDir;
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .slice(0, limit)
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

export const HAS_REAL_DATA = realMonographs(1).length > 0;
export const NO_DATA_REASON = 'no generated data in data/medical_json - run "npm run fetch:data" first';

let fdaReachable;
export async function openFdaReachable() {
  if (fdaReachable !== undefined) return fdaReachable;
  try {
    const res = await fetch(`${config.openfda.baseUrl}?limit=1`, { signal: AbortSignal.timeout(8000) });
    fdaReachable = res.ok;
  } catch {
    fdaReachable = false;
  }
  return fdaReachable;
}
