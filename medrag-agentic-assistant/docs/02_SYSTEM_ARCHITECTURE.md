# 02 — System Architecture

## 1. High-level component diagram

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│  React 19 + Vite + Tailwind v4 client  (client/)                                    │
│  ┌──────────────┐  ┌───────────────────────────────┐  ┌───────────────────────────┐  │
│  │ Sidebar       │  │ Chat Workspace                │  │ Observability & RAG       │  │
│  │ sessions, KB, │  │ markdown answers, Source      │  │ Inspector: ReAct steps,   │  │
│  │ uploader,     │  │ Attribution Cards, suggested  │  │ tokens, context gauge,    │  │
│  │ OpenFDA add   │  │ queries                       │  │ latency, cost, LangSmith  │  │
│  └──────┬───────┘  └──────────────┬────────────────┘  └────────────┬──────────────┘  │
└─────────┼─────────────────────────┼────────────────────────────────┼─────────────────┘
          │ REST/JSON (Vite proxy /api → :3001)                       │
┌─────────▼─────────────────────────▼────────────────────────────────▼─────────────────┐
│ Express 5 API (server/app.js)  cors · json · rate-limit · zod validation · errors    │
│  /api/health  /api/ingest  /api/ingest/openfda  /api/sources  /api/chat  /api/sessions│
└───────┬───────────────┬─────────────────────┬─────────────────────────────┬──────────┘
        │               │                     │                             │
┌───────▼──────┐ ┌──────▼──────────────┐ ┌────▼───────────────────────┐ ┌───▼──────────┐
│ Ingestion     │ │ Context Manager      │ │ LangChain ReAct Agent       │ │ SQLite       │
│ ingestion.js  │ │ contextManager.js    │ │ agent.js (createAgent)      │ │ db.js        │
│ load → split  │ │ token count, budget, │ │  model ⇄ tools loop         │ │ sources,     │
│ (1000/200) →  │ │ summarize, compress, │ │  middleware = context mgr   │ │ chunks,      │
│ embed batch96 │ │ KB-version stamp     │ │  checkpointer = SqliteSaver │ │ sessions,    │
│ → upsert      │ └─────────▲───────────┘ │  tools.js (3 tools)         │ │ messages,    │
└───────┬──────┘            │              └──┬──────────┬──────────┬──┘ │ kb_meta      │
        │                   └─── wrapModelCall┘          │          │    └──────────────┘
┌───────▼────────────────────────────┐   ┌───────────────▼───┐  ┌───▼──────────────────┐
│ Pinecone serverless index (cosine)  │   │ OpenFDA Drug Label│  │ SQLite registry       │
│ dim 1024, llama-text-embed-v2 via   │   │ API (live HTTPS)  │  │ (list sources tool)   │
│ Pinecone Inference (or OpenAI/Gemini)│  └───────────────────┘  └──────────────────────┘
└─────────────────────────────────────┘
                     All LangChain runs ──────► LangSmith (tracing, project LANGSMITH_PROJECT)
```

## 2. Request flows

### 2.1 Ingestion pipeline

| Step | Module / function | Input → Output | Notes |
|---|---|---|---|
| 1 | `routes/ingest.js` (multer memory storage) or `scripts/ingestRealData.js` | file bytes + original name | ≤20 MB, ext ∈ {pdf, txt, json, csv} |
| 2 | `ingestion.js → loadFile()` | bytes → `RawDoc {text, sections[], meta}` | PDF via `pdf-parse` `PDFParse.getText()`; JSON: monograph schema → sections, generic JSON → flattened `key: value`; CSV via `csv-parse` → one "row block" per record (`col: value` lines); TXT as-is |
| 3 | `ingestion.js → detectSections()` | text → `[{section, text}]` | Recognises `== SECTION ==` headings written by our PDF generator and the FDA section titles; fallback single section `full_text` |
| 4 | `ingestion.js → chunkSections()` | sections → `Document[]` | `RecursiveCharacterTextSplitter({chunkSize:1000, chunkOverlap:200, separators:[" ",""]})` (word boundaries so the 200-char overlap is real), per section, so chunks never mix sections; each chunk is prefixed with a 1-line header `[<Drug> — <Section>]` (≤80 chars, counted in the 1000) for retrieval quality |
| 5 | `ingestion.js → ingestDocuments()` | Documents → batches of 96 | `vectorStore.upsertDocuments()` embeds each batch (`embedDocuments`, `inputType: passage`) then upserts the batch; deterministic ids `<sourceId>::<chunkIndex>` |
| 6 | `db.js` | registry rows | `sources` + `chunks` rows inserted in one transaction; replaces older version of same `sourceId` (vectors deleted first) |
| 7 | `db.bumpKbVersion()` | kb_version+1 | Used by context manager stale-history fix |

### 2.2 Chat / ReAct loop

| # | Actor | Action |
|---|---|---|
| 1 | Client | `POST /api/chat {sessionId?, message}` |
| 2 | `routes/chat.js` | validate (zod); create session if needed; insert user message row with current `kb_version` |
| 3 | `agent.js → runAgentTurn()` | builds per-request tools (closure holds turn source registry), `createAgent({model, tools, systemPrompt, middleware:[contextWindowMiddleware], checkpointer})` |
| 4 | LangGraph | loads thread state from checkpointer by `thread_id = sessionId`; appends `HumanMessage` |
| 5 | `contextManager` middleware (`wrapModelCall`) | on **every** model call: compress previous-turn tool outputs → stale-history check & KB stamp → count tokens → summarize oldest turns if over budget → hard-trim as last resort → records `contextUsage` |
| 6 | LLM | returns either `tool_calls` (ACT) or final answer |
| 7 | ToolNode | executes tool(s); results appended as `ToolMessage`s; loop to 5 |
| 8 | Final AI message | `runAgentTurn` extracts answer, `reactSteps[]` (from new messages + callback timings), token usage (sum `usage_metadata`), cost, latency, `sources[]` cited |
| 9 | `routes/chat.js` | stores assistant message (+sources, telemetry, steps), updates session totals and `last_kb_version`; returns response |
| 10 | LangSmith | trace of the whole run tagged with `thread_id`, provider, kb version |

ReAct budget: `recursionLimit = 2 * AGENT_MAX_ITERATIONS + 1` (default iterations 6). Exceeding returns a safe message plus partial steps.

## 3. Folder / file tree (exact)

```
medrag-agentic-assistant/
├── package.json                 # root scripts (concurrently)
├── README.md
├── CLAUDE.md                    # autonomous coding rules
├── .antigravityrules            # identical copy of CLAUDE.md
├── .env.example                 # environment contract (no secrets)
├── .gitignore
├── docs/
│   ├── 01_PRD.md
│   ├── 02_SYSTEM_ARCHITECTURE.md
│   ├── 03_REAL_DATA_PIPELINE.md
│   ├── 04_API_AND_TOOLS_SPEC.md
│   ├── 05_CONCEPTS_AND_VIVA_GUIDE.md
│   └── 06_IMPLEMENTATION_PLAN.md
├── data/
│   ├── medical_json/            # <slug>.json  (generated by fetch:data, real OpenFDA)
│   ├── medical_pdfs/            # <slug>.pdf   (generated monographs)
│   ├── clinical_references/     # *.txt + *.pdf clinical reference documents
│   ├── fetch_report.json        # summary of last fetch run
│   ├── uploads/                 # copies of UI-uploaded files
│   ├── medrag.sqlite            # registry, sessions, messages (runtime)
│   └── checkpoints.sqlite       # LangGraph SqliteSaver (runtime)
├── server/
│   ├── package.json
│   ├── vitest.config.js
│   ├── index.js                 # boot: config → db → services → app.listen
│   ├── app.js                   # createApp(services): express app factory
│   ├── config.js                # zod-validated env → frozen config object
│   ├── db.js                    # better-sqlite3 schema + repository functions
│   ├── llm.js                   # chat model factory + pricing table
│   ├── embeddings.js            # embeddings factory (PineconeInferenceEmbeddings, OpenAI, Gemini)
│   ├── vectorStore.js           # Pinecone client, health check, batch upsert, threshold search, delete
│   ├── ingestion.js             # loaders, section detection, chunking, ingest orchestration
│   ├── openfda.js               # OpenFDA client: query building, throttling, normalization
│   ├── drugCatalog.js           # 72 real drugs with therapeutic classes
│   ├── monographPdf.js          # pdfkit monograph + reference PDF writer
│   ├── clinicalReferences.js    # evidence-based reference texts + renal/hepatic compiler
│   ├── tokenCounter.js          # js-tiktoken counting helpers
│   ├── contextManager.js        # context-window protection + stale-history fix (middleware)
│   ├── prompts.js               # system prompt, summarizer prompt, disclaimer
│   ├── tools.js                 # 3 LangChain tools with zod schemas
│   ├── agent.js                 # ReAct agent assembly + runAgentTurn + telemetry extraction
│   ├── telemetry.js             # callback handler (timings), cost, LangSmith helpers
│   ├── errors.js                # AppError class + error codes
│   ├── routes/
│   │   ├── health.js
│   │   ├── ingest.js
│   │   ├── sources.js
│   │   ├── chat.js
│   │   └── sessions.js
│   ├── scripts/
│   │   ├── fetchRealMedicalData.js
│   │   ├── ingestRealData.js
│   │   └── verifyData.js
│   └── tests/
│       ├── chunking.test.js
│       ├── loaders.test.js
│       ├── contextManager.test.js
│       ├── db.test.js
│       ├── openfda.test.js
│       ├── pdf.test.js
│       └── api.test.js
└── client/
    ├── package.json
    ├── index.html
    ├── vite.config.js
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── index.css            # @import "tailwindcss" + theme tokens
        ├── api.js               # fetch wrapper
        ├── hooks/useLocalStorage.js
        └── components/
            ├── Sidebar.jsx
            ├── SessionList.jsx
            ├── KnowledgeBasePanel.jsx
            ├── FileUploader.jsx
            ├── OpenFdaQuickAdd.jsx
            ├── ChatWorkspace.jsx
            ├── MessageBubble.jsx
            ├── SourceCards.jsx
            ├── SuggestedQueries.jsx
            └── InspectorPanel.jsx
```

## 4. Data schemas

### 4.1 SQLite (`data/medrag.sqlite`, WAL mode, foreign keys ON)

```sql
CREATE TABLE IF NOT EXISTS sources (
  id            TEXT PRIMARY KEY,          -- slug, e.g. "metformin-hydrochloride" or "upload-<sha8>-<name>"
  name          TEXT NOT NULL,             -- display filename, e.g. "metformin-hydrochloride.pdf"
  type          TEXT NOT NULL CHECK (type IN ('pdf','txt','json','csv')),
  origin        TEXT NOT NULL CHECK (origin IN ('openfda','reference','upload')),
  drug_name     TEXT,                      -- e.g. "Metformin"
  category      TEXT,                      -- e.g. "Antidiabetic"
  chunk_count   INTEGER NOT NULL DEFAULT 0,
  char_count    INTEGER NOT NULL DEFAULT 0,
  bytes         INTEGER NOT NULL DEFAULT 0,
  sha256        TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',-- provenance (set_id, effective_time, url …)
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
  id          TEXT PRIMARY KEY,            -- "<sourceId>::<chunkIndex>" (= Pinecone vector id)
  source_id   TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  section     TEXT NOT NULL,
  char_count  INTEGER NOT NULL,
  token_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id                  TEXT PRIMARY KEY,    -- uuid v4 == LangGraph thread_id
  title               TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  last_kb_version     INTEGER NOT NULL DEFAULT 0,
  summary             TEXT NOT NULL DEFAULT '',
  summarized_turns    INTEGER NOT NULL DEFAULT 0,
  total_input_tokens  INTEGER NOT NULL DEFAULT 0,
  total_output_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_usd      REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id       TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  role             TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content          TEXT NOT NULL,
  sources_json     TEXT NOT NULL DEFAULT '[]',
  telemetry_json   TEXT NOT NULL DEFAULT '{}',
  react_steps_json TEXT NOT NULL DEFAULT '[]',
  kb_version       INTEGER NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- kb_meta('kb_version','0') seeded on first open
```

LangGraph checkpoints live in `data/checkpoints.sqlite`, managed by `SqliteSaver` (tables `checkpoints`, `writes`).

### 4.2 Pinecone vector record

```json
{
  "id": "metformin-hydrochloride::12",
  "values": [/* 1024 floats */],
  "metadata": {
    "text": "[Metformin — Contraindications] Severe renal impairment (eGFR below 30 mL/min/1.73 m2) ...",
    "sourceId": "metformin-hydrochloride",
    "sourceName": "metformin-hydrochloride.pdf",
    "sourceType": "pdf",
    "origin": "openfda",
    "drugName": "Metformin",
    "category": "Antidiabetic",
    "section": "Contraindications",
    "chunkIndex": 12,
    "totalChunks": 57
  }
}
```

### 4.3 Monograph JSON (`data/medical_json/<slug>.json`)

```json
{
  "schema": "medrag.monograph.v1",
  "slug": "metformin",
  "drugName": "Metformin",
  "category": "Antidiabetic",
  "genericName": "METFORMIN HYDROCHLORIDE",
  "brandNames": ["GLUCOPHAGE"],
  "manufacturer": "…",
  "routes": ["ORAL"],
  "pharmClass": ["Biguanide [EPC]"],
  "rxcui": ["860975"],
  "provenance": {
    "source": "openFDA Drug Label API (FDA Structured Product Labeling)",
    "queryUrl": "https://api.fda.gov/drug/label.json?search=…",
    "setId": "…", "labelId": "…", "version": "…", "effectiveTime": "20240115",
    "retrievedAt": "2026-12-06T22:00:00.000Z",
    "disclaimer": "openFDA … Do not rely on openFDA to make decisions regarding medical care …"
  },
  "sections": [
    { "key": "boxed_warning", "title": "Boxed Warning", "text": "…" },
    { "key": "indications_and_usage", "title": "Indications and Usage", "text": "…" }
  ]
}
```

### 4.4 In-memory turn objects

```ts
SourceRef   = { id: "S1", sourceId, sourceName, section, chunkIndex, totalChunks, drugName, category,
                score: number /*cosine 0..1*/, preview: string /*≤300 chars*/, origin: "knowledge_base"|"live_openfda", url?: string }
ReactStep   = { index, type: "thought"|"tool_call"|"tool_result"|"final", tool?, input?, output?, content?, latencyMs?, tokens? }
Telemetry   = { inputTokens, outputTokens, totalTokens, costUsd, latencyMs, llmCalls, toolCalls,
                contextWindow: { usedTokens, maxTokens, percent, summarized: boolean, compressedToolOutputs: number, droppedMessages: number },
                model, provider, embeddingModel, kbVersion, staleHistoryRefreshed: boolean,
                langsmith: { enabled, project, runId, url|null } }
```

## 5. Configuration contract (`.env`)

See `.env.example`. All parsed by `server/config.js` with zod; invalid values fail fast at boot with a readable message; missing provider keys produce **degraded mode** (health shows what is missing; chat → 503).

## 6. Key design decisions

| Decision | Rationale |
|---|---|
| `createAgent` (LangChain v1) instead of hand-rolled loop | Official ReAct implementation on LangGraph; supports middleware + checkpointer; traced natively in LangSmith |
| Context protection as `wrapModelCall` middleware | Runs before *every* model call in the ReAct loop (not only at turn start), so tool-heavy turns are protected too; the persisted thread keeps the full audit history while the model sees a budgeted view |
| Own `PineconeInferenceEmbeddings` class | `@langchain/pinecone`'s `PineconeEmbeddings.embedQuery` permanently mutates `params.inputType` to `query`, so later document embeddings would be embedded as queries; the SDK's `embed` also mutates its params object. Our class passes a fresh `{inputType, truncate, dimension}` per call and enforces batch ≤96 |
| Section-scoped chunking | A chunk never mixes "Contraindications" with "Adverse Reactions", so citations name an exact section |
| Deterministic vector ids | Idempotent re-ingestion and exact deletion without metadata-filter deletes (not supported on all serverless plans) |
| Per-turn source numbering `[S1..Sn]` | Citations map 1:1 to Source Attribution Cards for that answer |
| SQLite (`better-sqlite3`) | Zero-ops persistence, synchronous transactions, survives restarts |
