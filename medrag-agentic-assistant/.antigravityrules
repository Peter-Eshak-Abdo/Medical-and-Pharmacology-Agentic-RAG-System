# CLAUDE.md — Autonomous coding rules for MedRAG Agentic Assistant

These rules bind Claude Code CLI and Google Antigravity (`.antigravityrules` is an identical copy). Read `docs/01`–`docs/06` before changing code. The docs are the contract; if code and docs disagree, fix the code or update the doc in the same change.

## 1. Commands (run from repo root)

| Purpose | Command |
|---|---|
| Install everything | `npm run install:all` |
| Fetch real FDA data (network to api.fda.gov) | `npm run fetch:data` |
| Validate generated data | `npm run verify:data` |
| Ingest into Pinecone (needs keys) | `npm run ingest:data` (alias `npm run ingest:real-data`) |
| Dev (server :3001 + client :5173) | `npm run dev` |
| Tests (server vitest + client build) | `npm run test` |
| Production build | `npm run build` then `npm start` (Express serves `client/dist`) |
| Single server test file | `npm --prefix server exec vitest run tests/<file>.test.js` |

## 2. Environment contract

- Only `.env` at the repo root (copied from `.env.example`). Loaded by `server/config.js`; never read `process.env` elsewhere.
- Never commit `.env`, never print keys, never send keys to the client, never hard-code keys in code, tests, docs or examples.
- Missing LLM/Pinecone keys ⇒ server still boots in **degraded** mode; `/api/health` explains; `/api/chat` returns 503 `SERVICE_NOT_CONFIGURED`.
- Required for full function: one LLM key matching `LLM_PROVIDER`, `PINECONE_API_KEY`; optional `LANGSMITH_*`, `OPENFDA_API_KEY`.

## 3. Absolute prohibitions

1. **No mock, stub, fake, dummy, placeholder or lorem-ipsum data** in application code, data files, UI, or seed scripts. Medical content comes only from openFDA labels or cited clinical references (`server/clinicalReferences.js`).
2. No `TODO`, `FIXME`, commented-out code, or unimplemented branches.
3. No test that asserts against invented drug facts. Tests use real generated files from `data/` or real live responses; tests requiring network or keys must **skip with an explicit reason**, never fake the response.
4. Do not change `chunkSize 1000`, `chunkOverlap 200`, `batchSize 96`, `topK 8`, `scoreThreshold 0.35` defaults without updating docs 01/03/04/05.
5. Do not bypass the context-window middleware or call the chat model outside `server/agent.js` / `server/contextManager.js` (summarizer).
6. Do not weaken medical guardrails in `server/prompts.js` (evidence-only, citations, refusal, disclaimer).

## 4. Code conventions

- Node ≥ 22, ESM only (`import`), no TypeScript build step. React 19 function components + hooks.
- Validate every HTTP input with zod in the route; throw `AppError(code, message, status)` from `server/errors.js`.
- All SQLite access through `server/db.js` repository functions; multi-row writes inside `db.transaction`.
- Pinecone ids are `<sourceId>::<chunkIndex>`; keep them in the `chunks` table.
- Any ingestion or deletion must call `bumpKbVersion()`.
- Keep modules small and pure where possible so they are unit-testable without network.

## 5. Mandatory verification gates (run after each module)

| After changing | Run | Must see |
|---|---|---|
| `ingestion.js`, `tokenCounter.js` | `npm --prefix server exec vitest run tests/chunking.test.js tests/loaders.test.js` | all pass |
| `contextManager.js` | `npm --prefix server exec vitest run tests/contextManager.test.js` | all pass |
| `db.js`, `agent.js` checkpointer | `npm --prefix server exec vitest run tests/db.test.js` | all pass |
| `openfda.js`, `monographPdf.js`, `clinicalReferences.js`, fetch script | `npm --prefix server exec vitest run tests/openfda.test.js tests/pdf.test.js` then `npm run fetch:data && npm run verify:data` | pass; ≥50 drugs |
| `routes/*`, `app.js`, `tools.js`, `errors.js` | `npm --prefix server exec vitest run tests/api.test.js` | all pass |
| `client/**` | `npm --prefix client run build` | no warnings, no errors |
| anything | `npm run test` | all green |

## 6. Completion criteria (definition of done)

- `npm run install:all`, `npm run fetch:data` (≥50 drugs), `npm run verify:data`, `npm run test`, `npm run build` all exit 0 with no warnings.
- `grep -rnE "TODO|FIXME|lorem|dummy" server/*.js server/routes server/scripts client/src` returns nothing.
- With keys: `npm run ingest:data` succeeds, `/api/health` → `status: "ok"`, and the demo script in `docs/05_CONCEPTS_AND_VIVA_GUIDE.md` §4 passes end to end (including the stale-history scenario and an Arabic question).
- Docs updated for any behaviour change.
