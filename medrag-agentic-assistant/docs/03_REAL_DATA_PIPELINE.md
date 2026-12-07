# 03 — Real Data Pipeline

> **Rule zero:** every byte of medical content in this project comes from (a) the public **openFDA Drug Label API** (FDA Structured Product Labeling), (b) verbatim excerpts of those labels compiled into reference documents, or (c) evidence-based clinical reference summaries that cite their primary public sources. No synthetic, dummy, or placeholder content is permitted.

## 1. Source: openFDA Drug Label API

| Item | Value |
|---|---|
| Endpoint | `https://api.fda.gov/drug/label.json` |
| Auth | none required; optional `OPENFDA_API_KEY` appended as `api_key=` (raises daily quota from 1 000 to 120 000 requests/IP) |
| Limits (no key) | 240 requests/minute, 1 000/day per IP |
| Query syntax | `search=<field>:"<term>"+AND+<field>:"<term>"`, `limit` ≤ 1000, `skip` |
| Response | `{ meta: { disclaimer, terms, license, last_updated, results:{skip,limit,total} }, results: [ label ] }` |
| Not found | HTTP 404 with `{ error: { code: "NOT_FOUND" } }` → treat as "no label" (not an error) |

Each label object holds section arrays (`indications_and_usage: ["…"]`) and an `openfda` object (`generic_name[]`, `brand_name[]`, `manufacturer_name[]`, `route[]`, `product_type[]`, `pharm_class_epc[]`, `rxcui[]`, `substance_name[]`), plus `set_id`, `id`, `version`, `effective_time`.

## 2. Drug catalogue (`server/drugCatalog.js`)

72 real, widely prescribed medications in 9 classes. Each entry: `{ name, terms: [..], category }`. `terms` are the ingredient words that must all appear in `openfda.generic_name` (lower-cased); multi-ingredient products list each ingredient.

| Category | Drugs |
|---|---|
| Cardiovascular (14) | Lisinopril, Amlodipine, Atorvastatin, Losartan, Metoprolol, Hydrochlorothiazide, Furosemide, Rosuvastatin, Simvastatin, Carvedilol, Spironolactone, Digoxin, Valsartan, Diltiazem |
| Antidiabetic (8) | Metformin, Insulin Glargine, Insulin Lispro, Glipizide, Sitagliptin, Empagliflozin, Pioglitazone, Semaglutide |
| Antibiotic (10) | Amoxicillin, Amoxicillin–Clavulanate, Azithromycin, Ciprofloxacin, Levofloxacin, Doxycycline, Cephalexin, Sulfamethoxazole–Trimethoprim, Nitrofurantoin, Clindamycin |
| Analgesic/NSAID (7) | Ibuprofen, Acetaminophen, Naproxen, Celecoxib, Diclofenac, Meloxicam, Tramadol |
| Respiratory (6) | Albuterol, Montelukast, Fluticasone, Budesonide–Formoterol, Tiotropium, Cetirizine |
| CNS (10) | Sertraline, Escitalopram, Fluoxetine, Bupropion, Trazodone, Quetiapine, Alprazolam, Gabapentin, Levetiracetam, Lamotrigine |
| GI (5) | Omeprazole, Esomeprazole, Pantoprazole, Famotidine, Ondansetron |
| Anticoagulant/Antiplatelet (7) | Warfarin, Apixaban, Rivaroxaban, Dabigatran, Enoxaparin, Clopidogrel, Aspirin |
| Endocrine (5) | Levothyroxine, Methimazole, Prednisone, Dexamethasone, Alendronate |

## 3. Label selection algorithm (`openfda.js → fetchBestLabel(entry)`)

1. **Query A (prescription):** `search=openfda.generic_name:"<t1>"[+AND+openfda.generic_name:"<t2>"]+AND+openfda.product_type:"HUMAN PRESCRIPTION DRUG"&limit=25`.
2. If A returns 0 results: **Query B (any product type)** without the product_type clause (needed for OTC-only monographs such as cetirizine).
3. **Candidate scoring** — for each result:
   - discard if any `terms[i]` is missing from the joined lower-cased `generic_name`;
   - `+50` if the ingredient count of `generic_name` equals `terms.length` (single-ingredient match; ingredients split on ` and `, `,`, `/`);
   - `+5` for each **target section** present and non-empty (list in §4);
   - `+3` if `boxed_warning` present (richer safety content);
   - tie-break: most recent `effective_time`.
4. Pick the max score. Normalise via `normalizeLabel(label, entry, queryUrl)` → monograph JSON (doc 02 §4.3).
5. Throttle: a shared promise-queue guarantees ≥ 250 ms between requests (≤ 4 req/s). Retries: 3 attempts with exponential backoff (1 s, 2 s, 4 s) on HTTP 429/5xx/network errors. 404 → `null`.

## 4. Extracted sections (ordered as rendered)

| openFDA field | Rendered title |
|---|---|
| `boxed_warning` | Boxed Warning |
| `indications_and_usage` | Indications and Usage |
| `dosage_and_administration` | Dosage and Administration |
| `dosage_forms_and_strengths` | Dosage Forms and Strengths |
| `contraindications` | Contraindications |
| `warnings_and_cautions` (PLR format; the spec's "warnings_and_precautions") | Warnings and Precautions |
| `warnings` (older non-PLR labels) | Warnings |
| `precautions` | Precautions |
| `adverse_reactions` | Adverse Reactions |
| `drug_interactions` | Drug Interactions |
| `use_in_specific_populations` | Use in Specific Populations |
| `pregnancy`, `pediatric_use`, `geriatric_use` | Pregnancy / Pediatric Use / Geriatric Use |
| `overdosage` | Overdosage |
| `clinical_pharmacology`, `mechanism_of_action`, `pharmacokinetics` | Clinical Pharmacology / Mechanism of Action / Pharmacokinetics |
| OTC: `purpose`, `active_ingredient`, `do_not_use`, `ask_doctor`, `stop_use`, `directions` | Purpose / Active Ingredient / Do Not Use / Ask a Doctor / Stop Use / Directions |

Text cleaning (`cleanLabelText`): join array parts with blank lines; collapse runs of spaces; strip the leading duplicated heading (e.g. "1 INDICATIONS AND USAGE"); keep table text; normalise "•" bullets; strip characters outside the WinAnsi range that pdfkit's built-in Helvetica cannot render (replaced with closest ASCII: `≥`→`>=`, `≤`→`<=`, `µ`→`mc`, `–`/`—`→`-`, smart quotes → straight quotes). **No content is paraphrased or invented.** Sections > 40 000 characters are kept whole (some clinical pharmacology sections are long); chunking handles size.

## 5. Generated artifacts

| Path | Producer | Content |
|---|---|---|
| `data/medical_json/<slug>.json` | `fetchRealMedicalData.js` | Monograph JSON (doc 02 §4.3) |
| `data/medical_pdfs/<slug>.pdf` | `monographPdf.writeMonographPdf()` | Title block (drug, generic, brands, class, manufacturer, routes), provenance box (set_id, version, effective date, query URL, retrieved-at, openFDA disclaimer), then each section as `== <Section Title> ==` heading + body; page numbers in footer |
| `data/clinical_references/who-essential-medicines-overview.(txt|pdf)` | `clinicalReferences.js` | WHO Model List of Essential Medicines: purpose, selection criteria, 2023 (23rd) list facts, and which catalogue drugs appear on it, with citations |
| `data/clinical_references/hypertension-clinical-summary.(txt|pdf)` | same | BP categories & thresholds (2017 ACC/AHA; WHO 2021), first-line classes, targets; cites primary sources |
| `data/clinical_references/type2-diabetes-clinical-summary.(txt|pdf)` | same | Diagnostic criteria, glycaemic targets, metformin first-line + SGLT2i/GLP-1 RA organ-protection guidance (ADA Standards of Care), metformin eGFR thresholds (FDA 2016 safety communication) |
| `data/clinical_references/renal-hepatic-dosing-safety-guide.(txt|pdf)` | same, **compiled** | For every fetched drug: verbatim sentences from its label that mention renal/hepatic impairment, creatinine clearance or eGFR (from `use_in_specific_populations`, `dosage_and_administration`, `contraindications`, `warnings_and_cautions`, `precautions`), with the label set_id as citation |
| `data/fetch_report.json` | fetcher | `{ startedAt, finishedAt, requested, succeeded, failed:[{name, reason}], drugs:[{slug, name, category, sections, pdfBytes, setId}] }` |

PDF format rule (important for re-ingestion): section headings are written on their own line as `== Title ==`, which `ingestion.detectSections()` uses to restore exact section metadata after `pdf-parse` extraction.

## 6. Commands

| Command | Behaviour | Success gate |
|---|---|---|
| `npm run fetch:data` | Fetch all 72 catalogue drugs, write JSON + PDF, write clinical references, write report | exits 0 only if ≥50 drugs succeeded |
| `npm run verify:data` | Validates every JSON (schema, ≥3 sections with ≥40 chars) and PDF (`%PDF` magic, >2 KB, pdf-parse extracts ≥1 000 chars containing the drug name) | exits 0 only if ≥50 valid pairs |
| `npm run ingest:data` (alias `npm run ingest:real-data`) | Health-checks Pinecone/embeddings, then ingests every PDF in `data/medical_pdfs/` and `data/clinical_references/`; prints per-file chunk counts and a total | exits non-zero on first unrecoverable error |

## 7. Ingestion of user files

| Type | Loader | Section strategy | Metadata |
|---|---|---|---|
| PDF | `pdf-parse` v2 `new PDFParse({data}).getText()` | `== X ==` headings or FDA all-caps headings (`/^\d{0,2}\s*(BOXED WARNING|INDICATIONS AND USAGE|DOSAGE AND ADMINISTRATION|CONTRAINDICATIONS|WARNINGS AND PRECAUTIONS|ADVERSE REACTIONS|DRUG INTERACTIONS|…)\b/`) else `Full Text` | `drugName` from form field / title line / filename |
| TXT | UTF-8 decode | same detection | same |
| JSON | `medrag.monograph.v1` → sections directly; openFDA raw label (`results[]` or a single label) → normalised; any other JSON → flattened `path: value` lines, section `JSON Content` | from document |
| CSV | `csv-parse/sync` (`columns: true, skip_empty_lines: true, bom: true`) → each row rendered `col: value` lines; rows grouped into blocks; section `CSV Rows <a>-<b>` | `drugName` from a `drug`/`drug_name`/`name` column if present |

Uploaded originals are copied to `data/uploads/` for provenance. Duplicate uploads (same sha256 + name) replace the previous version (vectors deleted, re-upserted) and still bump `kb_version`.

## 8. Embedding & upsert

| Setting | Default | Notes |
|---|---|---|
| `EMBEDDING_PROVIDER` | `pinecone` | `pinecone` → Pinecone Inference `llama-text-embed-v2`; `openai` → `text-embedding-3-small`; `gemini` → `gemini-embedding-001` |
| `EMBEDDING_DIMENSION` | `1024` | must equal the index dimension; verified at boot by `describeIndex` **and** by embedding a probe string |
| Batch size | `96` | `INGEST_BATCH_SIZE`; Pinecone Inference accepts ≤96 inputs per embed call |
| `inputType` | `passage` for chunks, `query` for questions | asymmetric retrieval as recommended for llama-text-embed-v2 |
| Metric | `cosine` | index created with `metric: "cosine"` when `PINECONE_AUTO_CREATE=true` (serverless `aws/us-east-1` by default) |
