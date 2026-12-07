// openFDA Drug Label API client: query building, throttling, retries, label selection and normalisation.
import { slugify } from './drugCatalog.js';

export const SECTION_DEFS = Object.freeze([
  ['boxed_warning', 'Boxed Warning'],
  ['indications_and_usage', 'Indications and Usage'],
  ['dosage_and_administration', 'Dosage and Administration'],
  ['dosage_forms_and_strengths', 'Dosage Forms and Strengths'],
  ['contraindications', 'Contraindications'],
  ['warnings_and_cautions', 'Warnings and Precautions'],
  ['warnings', 'Warnings'],
  ['precautions', 'Precautions'],
  ['adverse_reactions', 'Adverse Reactions'],
  ['drug_interactions', 'Drug Interactions'],
  ['use_in_specific_populations', 'Use in Specific Populations'],
  ['pregnancy', 'Pregnancy'],
  ['pediatric_use', 'Pediatric Use'],
  ['geriatric_use', 'Geriatric Use'],
  ['overdosage', 'Overdosage'],
  ['clinical_pharmacology', 'Clinical Pharmacology'],
  ['mechanism_of_action', 'Mechanism of Action'],
  ['pharmacokinetics', 'Pharmacokinetics'],
  ['purpose', 'Purpose'],
  ['active_ingredient', 'Active Ingredient'],
  ['do_not_use', 'Do Not Use'],
  ['ask_doctor', 'Ask a Doctor'],
  ['stop_use', 'Stop Use'],
  ['directions', 'Directions'],
]);

export const SECTION_TITLE_BY_KEY = Object.freeze(Object.fromEntries(SECTION_DEFS));
export const SECTION_KEYS = Object.freeze(SECTION_DEFS.map(([k]) => k));
export const SECTION_TITLES = Object.freeze(SECTION_DEFS.map(([, t]) => t));

/** Core clinical sections required by the project specification (used for scoring and verification). */
export const CORE_SECTION_KEYS = Object.freeze([
  'indications_and_usage',
  'dosage_and_administration',
  'contraindications',
  'warnings_and_cautions',
  'warnings',
  'boxed_warning',
  'adverse_reactions',
  'drug_interactions',
  'clinical_pharmacology',
]);

export const OPENFDA_DISCLAIMER =
  'Source: openFDA (U.S. Food and Drug Administration) Drug Label API. openFDA disclaimer: "Do not rely on openFDA to make decisions regarding medical care. While we make every effort to ensure that data is accurate, you should assume all results are unvalidated." Label text is reproduced from FDA Structured Product Labeling without modification of clinical content.';

const CHAR_MAP = [
  [/[‘’‚′]/g, "'"],
  [/[“”„″]/g, '"'],
  [/[–—‒−]/g, '-'],
  [/≥/g, '>='],
  [/≤/g, '<='],
  [/µ|μ/g, 'mc'],
  [/•|●|▪/g, '-'],
  [/…/g, '...'],
  [/ | | /g, ' '],
  [/™/g, '(TM)'],
  [/®/g, '(R)'],
  [/×/g, 'x'],
  [/→/g, '->'],
  [/±/g, '+/-'],
  [/≈/g, '~'],
];

/** Normalise label text for PDF rendering (WinAnsi-safe) without changing clinical meaning. */
export function cleanLabelText(value, title) {
  const parts = Array.isArray(value) ? value : [value];
  let text = parts
    .filter((p) => typeof p === 'string')
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');
  for (const [re, rep] of CHAR_MAP) text = text.replace(re, rep);
  text = text.replace(/[^\x09\x0A\x0D\x20-\x7E¡-ÿ]/g, '');
  text = text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (title) {
    // Drop a duplicated leading heading such as "1 INDICATIONS AND USAGE" or "WARNINGS AND PRECAUTIONS".
    const head = new RegExp(`^(?:\\d{1,2}(?:\\.\\d+)?\\s+)?${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\s*:?\\s*`, 'i');
    text = text.replace(head, '').trim();
  }
  return text;
}

export function buildLabelQueryUrl(baseUrl, terms, { prescriptionOnly = true, limit = 25, apiKey } = {}) {
  const clauses = terms.map((t) => `openfda.generic_name:"${t.replace(/"/g, '')}"`);
  if (prescriptionOnly) clauses.push('openfda.product_type:"HUMAN PRESCRIPTION DRUG"');
  const search = clauses.map((c) => encodeURIComponent(c).replace(/%3A/g, ':')).join('+AND+');
  let url = `${baseUrl}?search=${search}&limit=${limit}`;
  if (apiKey) url += `&api_key=${encodeURIComponent(apiKey)}`;
  return url;
}

/** Remove the api_key parameter so URLs can be stored/displayed safely. */
export function redactApiKey(url) {
  return url.replace(/([?&])api_key=[^&]*/g, '$1api_key=REDACTED');
}

function ingredientCount(genericName) {
  return genericName
    .toLowerCase()
    .split(/\s+and\s+|,|\/|;/)
    .map((s) => s.trim())
    .filter(Boolean).length;
}

const sectionText = (label, key) => (Array.isArray(label[key]) ? label[key].join(' ').trim() : '');

export function scoreLabel(label, terms) {
  const names = (label.openfda?.generic_name ?? []).map((g) => g.toLowerCase());
  if (names.length === 0) return -1;
  const joined = names.join(' | ');
  if (!terms.every((t) => joined.includes(t.toLowerCase()))) return -1;
  let score = 0;
  if (names.some((g) => ingredientCount(g) === terms.length)) score += 50;
  for (const key of CORE_SECTION_KEYS) if (sectionText(label, key).length > 40) score += 5;
  if (sectionText(label, 'boxed_warning')) score += 3;
  return score;
}

export function selectBestLabel(results, terms) {
  let best = null;
  for (const label of results ?? []) {
    const score = scoreLabel(label, terms);
    if (score < 0) continue;
    if (
      !best ||
      score > best.score ||
      (score === best.score && String(label.effective_time ?? '') > String(best.label.effective_time ?? ''))
    ) {
      best = { label, score };
    }
  }
  return best?.label ?? null;
}

export function normalizeLabel(label, { name, category, terms }, queryUrl, retrievedAt = new Date().toISOString()) {
  const o = label.openfda ?? {};
  const sections = [];
  for (const [key, title] of SECTION_DEFS) {
    if (!Array.isArray(label[key])) continue;
    const text = cleanLabelText(label[key], title);
    if (text.length >= 20) sections.push({ key, title, text });
  }
  return {
    schema: 'medrag.monograph.v1',
    slug: slugify(name),
    drugName: name,
    category,
    searchTerms: terms,
    genericName: (o.generic_name ?? [])[0] ?? terms.join(' and ').toUpperCase(),
    brandNames: [...new Set(o.brand_name ?? [])].slice(0, 10),
    manufacturer: (o.manufacturer_name ?? [])[0] ?? null,
    routes: o.route ?? [],
    productType: (o.product_type ?? [])[0] ?? null,
    pharmClass: [...new Set([...(o.pharm_class_epc ?? []), ...(o.pharm_class_moa ?? [])])],
    rxcui: (o.rxcui ?? []).slice(0, 10),
    provenance: {
      source: 'openFDA Drug Label API (FDA Structured Product Labeling)',
      queryUrl: redactApiKey(queryUrl),
      setId: label.set_id ?? null,
      labelId: label.id ?? null,
      version: label.version ?? null,
      effectiveTime: label.effective_time ?? null,
      retrievedAt,
      disclaimer: OPENFDA_DISCLAIMER,
    },
    sections,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class OpenFdaClient {
  constructor({ baseUrl, apiKey, minIntervalMs = 250, maxRetries = 3, fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.minIntervalMs = minIntervalMs;
    this.maxRetries = maxRetries;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.queue = Promise.resolve();
    this.lastRequestAt = 0;
    this.requestCount = 0;
  }

  /** Serialises requests so that at most one request starts every `minIntervalMs` (<= 4 req/s). */
  throttle() {
    const slot = this.queue.then(async () => {
      const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastRequestAt = Date.now();
    });
    this.queue = slot.catch(() => {});
    return slot;
  }

  async getJson(url) {
    let lastErr;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await this.throttle();
      this.requestCount++;
      try {
        const res = await this.fetchImpl(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'medrag-agentic-assistant/1.0' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) {
          lastErr = new Error(`openFDA HTTP ${res.status}`);
          lastErr.status = res.status;
        } else if (!res.ok) {
          const body = await res.text();
          const err = new Error(`openFDA HTTP ${res.status}: ${body.slice(0, 200)}`);
          err.status = res.status;
          throw err;
        } else {
          return await res.json();
        }
      } catch (err) {
        if (err.status && err.status < 500 && err.status !== 429) throw err;
        lastErr = err;
      }
      if (attempt < this.maxRetries) await sleep(1000 * 2 ** attempt);
    }
    throw lastErr;
  }

  /**
   * Fetch and select the best real label for a catalogue entry ({name, terms, category}).
   * Returns { label, monograph, queryUrl } or null when openFDA has no matching label.
   */
  async fetchBestLabel(entry) {
    const attempts = [true, false];
    for (const prescriptionOnly of attempts) {
      const url = buildLabelQueryUrl(this.baseUrl, entry.terms, { prescriptionOnly, apiKey: this.apiKey });
      const json = await this.getJson(url);
      const label = selectBestLabel(json?.results, entry.terms);
      if (label) {
        const monograph = normalizeLabel(label, entry, url);
        if (monograph.sections.length > 0) return { label, monograph, queryUrl: redactApiKey(url) };
      }
    }
    return null;
  }
}

/** Build a catalogue-like entry for an arbitrary user-supplied drug name. */
export function entryFromName(drugName, category = 'Uncategorized') {
  const cleaned = drugName.trim().replace(/\s+/g, ' ');
  const terms = cleaned
    .toLowerCase()
    .split(/\s+and\s+|\/|\+|,/)
    .map((s) => s.trim())
    .filter(Boolean);
  const name = cleaned
    .split(' ')
    .map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join(' ');
  return { name, slug: slugify(name), terms, category };
}
