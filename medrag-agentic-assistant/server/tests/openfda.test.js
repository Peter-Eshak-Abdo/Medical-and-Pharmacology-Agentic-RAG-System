import { describe, it, expect } from 'vitest';
import { config } from '../config.js';
import { DRUG_CATALOG, CATEGORIES, findCatalogEntry } from '../drugCatalog.js';
import { OpenFdaClient, buildLabelQueryUrl, cleanLabelText, entryFromName, redactApiKey, CORE_SECTION_KEYS } from '../openfda.js';
import { openFdaReachable, realMonographs, HAS_REAL_DATA, NO_DATA_REASON } from './helpers.js';

const reachable = await openFdaReachable();
const NET_REASON = reachable ? 'live api.fda.gov' : 'api.fda.gov is not reachable from this machine - live test skipped';

describe('drug catalogue', () => {
  it('has >= 60 unique real drugs across the 9 clinical classes', () => {
    expect(DRUG_CATALOG.length).toBeGreaterThanOrEqual(60);
    expect(new Set(DRUG_CATALOG.map((d) => d.slug)).size).toBe(DRUG_CATALOG.length);
    const classes = new Set(DRUG_CATALOG.map((d) => d.category));
    expect(classes.size).toBe(9);
    for (const c of classes) expect(CATEGORIES).toContain(c);
    for (const name of ['Metformin', 'Lisinopril', 'Atorvastatin', 'Amoxicillin', 'Omeprazole', 'Warfarin', 'Ibuprofen', 'Acetaminophen', 'Azithromycin', 'Amlodipine', 'Losartan', 'Aspirin', 'Clopidogrel', 'Ciprofloxacin', 'Prednisone', 'Levothyroxine', 'Sertraline', 'Gabapentin', 'Albuterol', 'Insulin Glargine']) {
      expect(findCatalogEntry(name)?.name).toBe(name);
    }
  });
});

describe('openFDA query building and text cleaning', () => {
  it('builds prescription-filtered search URLs and redacts api keys', () => {
    const url = buildLabelQueryUrl('https://api.fda.gov/drug/label.json', ['amoxicillin', 'clavulanate'], { apiKey: 'k123' });
    expect(url).toBe(
      'https://api.fda.gov/drug/label.json?search=openfda.generic_name:%22amoxicillin%22+AND+openfda.generic_name:%22clavulanate%22+AND+openfda.product_type:%22HUMAN%20PRESCRIPTION%20DRUG%22&limit=25&api_key=k123',
    );
    expect(redactApiKey(url)).toMatch(/api_key=REDACTED$/);
    expect(buildLabelQueryUrl('https://api.fda.gov/drug/label.json', ['cetirizine'], { prescriptionOnly: false })).not.toMatch(/product_type/);
  });

  it('cleans label text without altering clinical content', () => {
    const raw = ['4 CONTRAINDICATIONS Severe renal impairment (eGFR below 30 mL/min/1.73 m²) ≤ 30 – see Warnings • Hypersensitivity to metformin.'];
    expect(cleanLabelText(raw, 'Contraindications')).toBe('Severe renal impairment (eGFR below 30 mL/min/1.73 m²) <= 30 - see Warnings - Hypersensitivity to metformin.');
  });

  it('derives search terms for free-text drug names', () => {
    expect(entryFromName('sacubitril and valsartan').terms).toEqual(['sacubitril', 'valsartan']);
    expect(entryFromName('rivaroxaban', 'Anticoagulant/Antiplatelet')).toMatchObject({ name: 'Rivaroxaban', slug: 'rivaroxaban' });
  });
});

describe.skipIf(!reachable)(`live openFDA label fetch (${NET_REASON})`, () => {
  const client = new OpenFdaClient({ baseUrl: config.openfda.baseUrl, apiKey: config.openfda.apiKey });

  it('fetches and normalises the real metformin label', async () => {
    const r = await client.fetchBestLabel(findCatalogEntry('Metformin'));
    expect(r).not.toBeNull();
    const m = r.monograph;
    expect(m.schema).toBe('medrag.monograph.v1');
    expect(m.genericName.toLowerCase()).toContain('metformin');
    expect(m.provenance.setId).toMatch(/^[0-9a-f-]{36}$/);
    const keys = m.sections.map((s) => s.key);
    expect(keys).toContain('indications_and_usage');
    expect(keys).toContain('contraindications');
    expect(m.sections.find((s) => s.key === 'contraindications').text.toLowerCase()).toMatch(/renal|egfr/);
  });

  it('selects a single-ingredient label for a combination-capable ingredient', async () => {
    const r = await client.fetchBestLabel(findCatalogEntry('Lisinopril'));
    expect(r.monograph.genericName.toLowerCase()).toBe('lisinopril');
  });

  it('returns null for a name that has no FDA label', async () => {
    expect(await client.fetchBestLabel(entryFromName('notarealdrugnamexyz'))).toBeNull();
  });
});

describe.skipIf(!HAS_REAL_DATA)(`generated real monographs (${HAS_REAL_DATA ? 'data/medical_json' : NO_DATA_REASON})`, () => {
  it('each has provenance and >= 3 core clinical sections', () => {
    for (const m of realMonographs(100)) {
      expect(m.provenance.setId).toBeTruthy();
      expect(m.provenance.queryUrl).not.toMatch(/api_key=(?!REDACTED)/);
      const core = m.sections.filter((s) => CORE_SECTION_KEYS.includes(s.key) || ['purpose', 'directions', 'do_not_use'].includes(s.key));
      expect(core.length).toBeGreaterThanOrEqual(3);
    }
  });
});
