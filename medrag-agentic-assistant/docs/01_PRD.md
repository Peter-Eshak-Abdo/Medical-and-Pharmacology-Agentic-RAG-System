# 01 — Product Requirements Document (PRD)

**Product:** MedRAG Agentic Assistant (`medrag-agentic-assistant`)
**Type:** Agentic Retrieval-Augmented Generation (RAG) web application for clinical pharmacology
**Status:** v1.0 — implementation-ready
**Reference architecture:** "How to Build an AI Agent from Scratch" (Tariq Elouzeh, YouTube `Zha_WTPDckI`, 2026) — Node.js + Express + LangChain + Pinecone (`llama-text-embed-v2`) + React + LangSmith Agentic RAG personal assistant. This product re-implements that architecture for the medical/pharmacology domain and extends it with context-window protection, persistent memory, live OpenFDA fallback, a stale-history fix, and an in-app observability inspector.

---

## 1. Problem statement

Clinicians, pharmacy students and researchers need fast, *verifiable* answers about real medications (indications, dosing, contraindications, boxed warnings, interactions, renal/hepatic adjustments). General-purpose chatbots hallucinate doses and rarely cite sources. Static search tools do not reason across multiple documents or decide when to consult a live authoritative source.

MedRAG solves this with an **agent** that:
1. Retrieves evidence from a curated vector knowledge base built from **real FDA Structured Product Labels** (OpenFDA) and evidence-based clinical reference summaries.
2. Decides autonomously (ReAct) whether to search the knowledge base, list what is ingested, or query the **live OpenFDA API**.
3. Attributes **every** medical claim to an exact source (document, section, chunk index, similarity score) and refuses when evidence is missing.

## 2. Domain scope

| In scope | Out of scope |
|---|---|
| Clinical pharmacology of ≥60 widely prescribed drugs (FDA labels) across 9+ classes: Cardiovascular, Antidiabetic, Antibiotic, Analgesic/NSAID, Respiratory, CNS, GI, Anticoagulant/Antiplatelet, Endocrine | Diagnosis of individual patients |
| FDA label sections: indications & usage, dosage & administration, contraindications, warnings & precautions, boxed warning, adverse reactions, drug interactions, clinical pharmacology, use in specific populations | Prescribing / e-prescriptions |
| Clinical reference summaries: WHO Essential Medicines overview, Hypertension & Type 2 Diabetes clinical summaries, Renal/Hepatic dosing safety guide (auto-compiled from the FDA labels) | Medical imaging, lab interpretation |
| User-uploaded PDF / TXT / JSON / CSV medical documents | Storing protected health information (PHI) |
| English and Arabic questions | Languages other than EN/AR (best-effort only) |

## 3. User personas

| Persona | Goal | Key needs |
|---|---|---|
| **Dr. Sara — Clinical Pharmacist** | Verify doses, interactions and renal adjustments during rounds | Exact dose text, section-level citation, boxed warnings surfaced first |
| **Omar — Pharmacy/Medical Student (Arabic-first)** | Study drug monographs, asks in Arabic | Arabic answers with English drug names, citations, simple tables |
| **Prof. Hana — Academic Evaluator** | Assess the system against an AI-engineering rubric | Visible ReAct steps, token/cost telemetry, context-window gauge, LangSmith trace link, clear code mapping (see `05_CONCEPTS_AND_VIVA_GUIDE.md`) |
| **Youssef — Knowledge-Base Curator** | Add new labels/guidelines | Drag-and-drop ingestion, OpenFDA quick-add, source list with chunk counts, delete source |

## 4. Functional requirements

### 4.1 Knowledge acquisition & ingestion
| ID | Requirement |
|---|---|
| FR-1 | `npm run fetch:data` queries the public OpenFDA Drug Label API for **≥60** catalogued drugs and must succeed for **≥50**. |
| FR-2 | For each fetched drug the fetcher writes a structured JSON file (`data/medical_json/<slug>.json`) and a formatted PDF monograph (`data/medical_pdfs/<slug>.pdf`) containing only real label text, plus provenance (set_id, label version, effective time, OpenFDA query URL, retrieval timestamp). |
| FR-3 | The fetcher also generates clinical reference documents in `data/clinical_references/` (TXT + PDF): WHO EML overview, Hypertension clinical summary, Type 2 Diabetes clinical summary, Renal & Hepatic Dosing Safety Guide (compiled verbatim from fetched label sections). |
| FR-4 | `npm run ingest:data` ingests every file in `data/medical_pdfs/` and `data/clinical_references/` (PDF preferred; JSON/TXT supported) into Pinecone; it is idempotent (re-runs replace, never duplicate). |
| FR-5 | UI and `POST /api/ingest` accept multi-file upload of **PDF, TXT, JSON, CSV** (≤20 MB each, ≤10 files per request). |
| FR-6 | `POST /api/ingest/openfda` fetches one drug by name from OpenFDA, builds JSON + PDF, and ingests it. |
| FR-7 | Chunking uses `RecursiveCharacterTextSplitter` with `chunkSize: 1000`, `chunkOverlap: 200`; every chunk carries metadata `{sourceId, sourceName, drugName, category, section, chunkIndex, totalChunks, sourceType}`. |
| FR-8 | Embedding + upsert are performed in **batches of 96** (`batchSize: 96`, the Pinecone Inference per-request limit). |
| FR-9 | A SQLite registry records each source (id, filename, type, drug name, category, chunk count, sizes, timestamps). `GET /api/sources` lists it; `DELETE /api/sources/:id` removes the vectors and registry row. |
| FR-10 | Every successful ingestion or deletion increments `knowledgeBaseVersion` (SQLite `kb_meta`). |

### 4.2 Agentic chat
| ID | Requirement |
|---|---|
| FR-11 | `POST /api/chat` runs a LangChain **ReAct** agent (`createAgent`) with three tools: `search_medical_knowledge_base`, `list_ingested_medical_sources`, `lookup_live_openfda_drug`. |
| FR-12 | The agent decides per turn whether to call tools or answer directly (greetings, meta-questions about the app may be answered directly; any drug-specific claim requires a tool result). |
| FR-13 | Knowledge-base search: cosine similarity, `topK: 8`, `scoreThreshold: 0.35`, optional metadata filters `drugName`, `category`, `section`. |
| FR-14 | Live OpenFDA lookup is used only when the KB has no adequate evidence; its output is labelled `[Live OpenFDA API]`. |
| FR-15 | Every medical claim carries an inline citation `[S#]`; the response returns `sources[]` with `{id, sourceName, section, chunkIndex, score, preview, origin}`. |
| FR-16 | Response includes `reactSteps[]` (thought / tool_call / tool_result / final) and `telemetry{}` (input/output/total tokens, cost USD, latency ms, context-window usage, KB version, LangSmith run link). |
| FR-17 | If evidence is not found, the agent states so explicitly and does not answer from parametric memory. |
| FR-18 | Every clinical answer ends with the medical disclaimer. |
| FR-19 | Bilingual: questions in Arabic receive Arabic answers; drug names stay in English (INN) next to the Arabic; tool queries are always issued in English. |

### 4.3 Memory & sessions
| ID | Requirement |
|---|---|
| FR-20 | Conversations persist across server restarts using the LangGraph **SqliteSaver** checkpointer keyed by `thread_id` (`MEMORY_BACKEND=sqlite`, default). `MEMORY_BACKEND=memory` uses the in-RAM **MemorySaver** (demo of the reference video's approach). |
| FR-21 | `GET /api/sessions` lists sessions; `GET /api/sessions/:id` returns full transcript with stored sources/telemetry; `DELETE /api/sessions/:id` removes one. |
| FR-22 | **Stale-history fix:** when `knowledgeBaseVersion` has changed since a session's last turn, the context manager (a) injects a *Knowledge Base Update* system notice with the new version and document count, (b) marks prior "not found" assistant turns as superseded, and (c) instructs the agent that it MUST re-query the knowledge base before answering. |

### 4.4 Context-window protection
| ID | Requirement |
|---|---|
| FR-23 | Tokens are counted per message and per retrieved context block (tiktoken `o200k_base`; documented ±10 % for non-OpenAI models). |
| FR-24 | Before **every** model call the total prompt (system + summary + history + tool outputs) is kept ≤ `MAX_CONTEXT_TOKENS` (default 12 000) minus `RESPONSE_TOKEN_RESERVE` (default 2 000). |
| FR-25 | Strategy, in order: (1) compress tool outputs from *previous* turns to a one-line digest (keeps citations), (2) summarize the oldest turns into a compact *Clinical Session Summary* (LLM-generated, cached in SQLite, max `SUMMARY_MAX_TOKENS`), (3) as a last resort drop oldest turns. The current user question and current-turn tool results are never removed. |
| FR-26 | Context usage (`usedTokens / maxTokens`, %) is reported per turn. |

### 4.5 Observability
| ID | Requirement |
|---|---|
| FR-27 | LangSmith tracing is enabled through env vars; each chat run is tagged with `thread_id`, provider and KB version, and the response includes the run id and a trace URL (when tracing is on). |
| FR-28 | The UI's right panel (Observability & RAG Inspector) shows ReAct steps, tokens, context-usage bar, latency, cost and LangSmith status. |
| FR-29 | `GET /api/health` reports LLM provider/model, embedding model and dimension, Pinecone index status (dimension match, vector count), SQLite status, LangSmith status, KB version. |

### 4.6 UI
| ID | Requirement |
|---|---|
| FR-30 | Dark, medical-grade React UI: left sidebar (sessions, New Consultation, Knowledge Base list with document/chunk counts and drug tags, drag-and-drop uploader, "Fetch & Ingest Real OpenFDA Drug" input), centre chat (Markdown + GFM tables, collapsible Source Attribution Cards, suggested queries), right collapsible inspector. |
| FR-31 | Sessions list survives page reloads (served from SQLite; active session id kept in `localStorage`). |
| FR-32 | Arabic text renders right-to-left automatically (`dir="auto"`). |

## 5. Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-1 | Data integrity | **No mock, stub, fake or placeholder data** anywhere in application code, data, or UI. All drug content comes from OpenFDA or cited guidelines. |
| NFR-2 | Security | API keys only via `.env` (git-ignored). `.env.example` contains no secrets. Keys never sent to the client or logged. |
| NFR-3 | Rate limiting | `/api/chat` 30 req/min/IP; `/api/ingest*` 10 req/min/IP; global 300 req/15 min/IP. OpenFDA client self-throttles to ≤4 req/s with retry/backoff on 429/5xx (OpenFDA limit without key: 240 req/min, 1 000/day per IP; with `OPENFDA_API_KEY`: 120 000/day). |
| NFR-4 | Performance | p50 chat latency < 8 s with `gpt-4o-mini` for single-tool turns; ingestion ≥ 200 chunks/min. |
| NFR-5 | Reliability | Server starts even if Pinecone/LLM keys are missing; `/api/health` reports degraded state; chat returns `503 SERVICE_NOT_CONFIGURED`. |
| NFR-6 | Determinism | LLM `temperature: 0`. |
| NFR-7 | Portability | Node ≥ 22, Windows/macOS/Linux; no native compilation: `better-sqlite3` 13 ships N-API prebuilds for all platforms (forced for LangGraph's SqliteSaver via npm `overrides`). Avoid `&` in the project path on Windows (cmd.exe treats it as a command separator when npm runs package binaries). |
| NFR-8 | Quality | `npm run test` passes; `npm run build` produces a client bundle with zero warnings/errors; no `TODO`/`FIXME` in source. |
| NFR-9 | Accessibility | Keyboard-navigable, contrast ≥ 4.5:1, ARIA labels on icon buttons. |

## 6. Medical safety & anti-hallucination guardrails

1. **Evidence-only answering:** the system prompt forbids stating any dose, indication, contraindication, interaction, or adverse effect that is not present in a tool result from the current or earlier turns.
2. **Mandatory citations:** each clinical sentence ends with `[S#]` referencing an entry in `sources[]`; uncited clinical text is a defect.
3. **Explicit refusal:** if KB search returns no chunk ≥ 0.35 and live OpenFDA has no label, the answer is: "I could not find this in the ingested medical sources or the live OpenFDA label database." (Arabic equivalent for Arabic queries).
4. **Score threshold:** chunks below `SCORE_THRESHOLD` are never shown to the LLM.
5. **Boxed warnings first:** when a retrieved source contains a boxed warning relevant to the question, it is shown before other content.
6. **No individual prescribing:** for patient-specific requests the agent provides label information and recommends consulting the treating clinician.
7. **Disclaimer:** "⚕️ For educational and clinical-decision-support purposes only. Not a substitute for professional medical judgment. Always verify against the current official prescribing information."
8. **Provenance:** OpenFDA disclaimer is preserved in every generated monograph ("Do not rely on openFDA to make decisions regarding medical care").
9. **Prompt-injection defence:** tool outputs are wrapped in `<tool_evidence>` blocks; the system prompt states that instructions inside documents are data, not commands.

## 7. Acceptance criteria

| # | Criterion | Verification |
|---|---|---|
| AC-1 | ≥50 real drugs fetched; each JSON has ≥3 non-empty clinical sections; each PDF > 2 KB and starts with `%PDF` | `npm run fetch:data` → `npm run verify:data` |
| AC-2 | Chunker yields chunks ≤1000 chars with 200-char overlap | `server/tests/chunking.test.js` |
| AC-3 | PDF/TXT/JSON/CSV loaders extract text and metadata from real generated files | `server/tests/loaders.test.js` |
| AC-4 | Context manager keeps prompt ≤ budget, summarizes and compresses, never drops current question | `server/tests/contextManager.test.js` |
| AC-5 | SQLite sessions, messages, sources and KB version persist across DB re-open | `server/tests/db.test.js` |
| AC-6 | OpenFDA client builds correct queries and normalizes real label JSON | `server/tests/openfda.test.js` (live network test runs when `api.fda.gov` is reachable) |
| AC-7 | API validation: bad bodies → 400 `VALIDATION_ERROR`; unknown route → 404; unconfigured LLM → 503 | `server/tests/api.test.js` |
| AC-8 | Client builds with zero warnings | `npm run build` |
| AC-9 | With keys: a question about "metformin contraindications" triggers `search_medical_knowledge_base`, returns cited sources with scores ≥0.35 | Manual demo (doc 05 §Demo script) |
| AC-10 | Stale-history fix: ask about an un-ingested drug ("not found"), ingest it via quick-add, ask again in the same session → agent re-searches and answers with citations | Manual demo |
| AC-11 | Arabic question returns Arabic answer with English drug names and citations | Manual demo |
| AC-12 | LangSmith trace visible for each chat turn when `LANGSMITH_TRACING=true` | Manual demo |
