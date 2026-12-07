# 06 — Implementation Plan (atomic, ordered, verifiable)

Each step lists the files touched and the **verification gate** that must pass before moving on. Commands run from the repository root unless stated.

## Phase 0 — Setup
| # | Task | Files | Gate |
|---|---|---|---|
| 0.1 | Root `package.json` with scripts `install:all`, `fetch:data`, `verify:data`, `ingest:data`, `ingest:real-data`, `dev`, `build`, `test`, `start`; devDependency `concurrently` | `package.json` | `npm install` exits 0 |
| 0.2 | Server `package.json` (ESM, `"type":"module"`), deps pinned with caret; `@pinecone-database/pinecone@^5.1.2` (peer of `@langchain/pinecone@1`); `better-sqlite3@^13.2.0` with `"overrides": {"better-sqlite3": "$better-sqlite3"}` (N-API prebuilds, no compiler needed) | `server/package.json` | `npm --prefix server install` exits 0, `npm --prefix server ls` no `ERR`/`invalid` |
| 0.3 | Client scaffold (Vite 8 + React 19 + Tailwind v4 via `@tailwindcss/vite`) | `client/*` | `npm --prefix client install` exits 0 |
| 0.4 | `.env.example`, `.gitignore` (`.env`, `node_modules`, `data/*.sqlite*`, `data/uploads`, `client/dist`) | root | `git check-ignore .env` prints `.env` |
| 0.5 | `server/config.js` (zod env schema, defaults per `.env.example`, degraded-mode flags) | | `node -e "import('./server/config.js').then(m=>console.log(m.config.chunkSize))"` prints `1000` |

## Phase 1 — Real data pipeline
| # | Task | Files | Gate |
|---|---|---|---|
| 1.1 | Drug catalogue (72 entries, 9 classes) | `server/drugCatalog.js` | unit: ≥60 entries, unique slugs |
| 1.2 | OpenFDA client: URL builder, throttle queue, retry, 404→null, candidate scoring, `normalizeLabel`, `cleanLabelText` | `server/openfda.js` | `tests/openfda.test.js` |
| 1.3 | PDF writer (`writeMonographPdf`, `writeReferencePdf`) using `== Title ==` headings and page footers | `server/monographPdf.js` | `tests/pdf.test.js` (round-trip via pdf-parse) |
| 1.4 | Clinical references (static evidence texts + `compileRenalHepaticGuide(monographs)`) | `server/clinicalReferences.js` | text contains cited sources |
| 1.5 | Fetch script with report + ≥50 gate | `server/scripts/fetchRealMedicalData.js` | `npm run fetch:data` → "succeeded ≥ 50" |
| 1.6 | Verify script | `server/scripts/verifyData.js` | `npm run verify:data` exits 0 |

## Phase 2 — Ingestion & Pinecone
| # | Task | Files | Gate |
|---|---|---|---|
| 2.1 | Token counter (`js-tiktoken` `o200k_base`, memoised encoder) | `server/tokenCounter.js` | used by tests 3.x |
| 2.2 | Loaders (PDF/TXT/JSON/CSV) + `detectSections` + `chunkSections` (1000/200) | `server/ingestion.js` | `tests/loaders.test.js`, `tests/chunking.test.js` |
| 2.3 | SQLite schema + repositories | `server/db.js` | `tests/db.test.js` |
| 2.4 | Embeddings factory incl. `PineconeInferenceEmbeddings` (batch ≤96, fresh params) | `server/embeddings.js` | `node -e` construct without network |
| 2.5 | Vector store: `ensureIndex/healthCheck` (dimension + probe embed), `upsertDocuments` (batches of 96), `search` (threshold), `deleteByIds` | `server/vectorStore.js` | with keys: `npm run ingest:data` |
| 2.6 | `ingestFile`, `ingestBuffer`, `deleteSource` orchestration (transactions, kb bump) | `server/ingestion.js` | with keys: sources table populated |
| 2.7 | Bulk ingest script | `server/scripts/ingestRealData.js` | with keys: prints total chunks > 3 000 |

## Phase 3 — Context manager & memory
| # | Task | Files | Gate |
|---|---|---|---|
| 3.1 | `splitIntoTurns`, `compressToolMessage`, `isNotFoundAnswer`, `buildKbStamp`, `extractiveSummary` | `server/contextManager.js` | `tests/contextManager.test.js` |
| 3.2 | `buildModelContext` budget algorithm (compress → stale fix → summarize → drop) | same | budget never exceeded; current turn intact; tool-call/tool-message pairs never split |
| 3.3 | `createContextWindowMiddleware` (`wrapModelCall`) + LLM summarizer with extractive fallback; persists summary in `sessions` | same | test with extractive summarizer |
| 3.4 | Checkpointer factory: `SqliteSaver.fromConnString(data/checkpoints.sqlite)` or `new MemorySaver()` | `server/agent.js` | `tests/db.test.js` persistence check |

## Phase 4 — ReAct agent & tools
| # | Task | Files | Gate |
|---|---|---|---|
| 4.1 | Prompts (system, summarizer, disclaimer, EN/AR not-found sentences) | `server/prompts.js` | — |
| 4.2 | Three tools with zod schemas, per-turn source registry | `server/tools.js` | `tests/api.test.js` (schema rejects bad input) |
| 4.3 | LLM factory (`openai|gemini|groq|openrouter`, temperature 0) + pricing | `server/llm.js` | — |
| 4.4 | Telemetry callback handler (llm/tool timings, run id), cost, LangSmith URL | `server/telemetry.js` | — |
| 4.5 | `runAgentTurn` → `{answer, sources (cited only), reactSteps, telemetry}` | `server/agent.js` | with keys: manual demo AC-9 |

## Phase 5 — Express server
| # | Task | Files | Gate |
|---|---|---|---|
| 5.1 | `errors.js` (AppError + codes) and error middleware (zod, multer, JSON parse) | | `tests/api.test.js` |
| 5.2 | Routes health/ingest/sources/chat/sessions | `server/routes/*.js` | `tests/api.test.js` |
| 5.3 | `app.js` (factory, rate limits, static client in production) + `index.js` (boot, graceful shutdown) | | `npm --prefix server start` → `GET /api/health` 200 |

## Phase 6 — React dark UI
| # | Task | Files | Gate |
|---|---|---|---|
| 6.1 | Layout 3 columns, theme tokens, `api.js` | `client/src/*` | `npm --prefix client run build` |
| 6.2 | Sidebar: sessions (persistent), New Consultation, KB panel (counts, drug tags, delete), uploader (DnD multi-file), OpenFDA quick-add | components | build |
| 6.3 | Chat: markdown + GFM, RTL auto, Source Attribution Cards (collapsible), suggested queries, loading state | components | build |
| 6.4 | Inspector: ReAct steps, token stats, context gauge, latency, cost, LangSmith link/status, health summary | components | build, zero warnings |

## Phase 7 — End-to-end verification
| # | Command | Expected |
|---|---|---|
| 7.1 | `npm run install:all` | exit 0 |
| 7.2 | `npm run fetch:data` | ≥50 drugs, report written |
| 7.3 | `npm run verify:data` | exit 0 |
| 7.4 | `npm run test` | all server tests pass (live-network tests auto-skip only if `api.fda.gov` unreachable, and say so) + client build |
| 7.5 | `npm run build` | `client/dist` produced, no warnings |
| 7.6 | (keys) `npm run ingest:data` | all PDFs ingested; `/api/health` vectorCount > 0 |
| 7.7 | (keys) `npm run dev` + demo script in doc 05 | AC-9 … AC-12 pass |
| 7.8 | `grep -rnE "TODO|FIXME|lorem|dummy|mock" server/*.js server/routes server/scripts client/src` | no matches |
