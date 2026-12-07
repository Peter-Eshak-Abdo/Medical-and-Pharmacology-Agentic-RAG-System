# MedRAG Agentic Assistant

A clinical pharmacology **Agentic RAG** assistant: a LangChain **ReAct** agent (Node.js/Express) that answers questions about **real FDA drug labels** stored in **Pinecone**, decides on its own when to search the knowledge base, list sources or query the **live openFDA API**, cites every claim (document, section, chunk, cosine score), protects its context window, remembers consultations in **SQLite**, and is fully observable via **LangSmith** and an in-app inspector. React + Tailwind dark UI. English and Arabic.

Architecture follows the reference video *"How to Build an AI Agent from Scratch"* (Node/Express + LangChain + Pinecone `llama-text-embed-v2` + React + LangSmith) and extends it for medicine. Full documentation is in [`docs/`](docs/) — start with [`docs/05_CONCEPTS_AND_VIVA_GUIDE.md`](docs/05_CONCEPTS_AND_VIVA_GUIDE.md).

## Requirements

- Node.js **22 or newer** (no C++ compiler needed: `better-sqlite3` 13 ships prebuilt N-API binaries) and npm
- On Windows, keep the project in a folder whose path has no `&` character (cmd.exe treats `&` as a command separator and npm scripts break)
- Internet access to `api.fda.gov` (data fetch), Pinecone, and your LLM provider

## Setup in 3 steps

### 1. Install and fetch the real data

```bash
npm run install:all      # root + server + client dependencies
npm run fetch:data       # downloads 72 real FDA labels from api.fda.gov -> data/medical_json + data/medical_pdfs (+ clinical reference guides)
npm run verify:data      # checks >= 50 valid JSON + PDF monographs
```

No key is needed for openFDA (limit 1 000 requests/day per IP; one full fetch uses about 100–150). Optional: `OPENFDA_API_KEY` from https://open.fda.gov/apis/authentication/.

### 2. Add your API keys

```bash
cp .env.example .env     # Windows PowerShell: Copy-Item .env.example .env
```

Edit `.env` (it is git-ignored — never commit it):

| What | Variables | Where to get it |
|---|---|---|
| LLM (pick one) | `LLM_PROVIDER=openai` + `OPENAI_API_KEY` · or `gemini` + `GOOGLE_API_KEY` · or `groq` + `GROQ_API_KEY` · or `openrouter` + `OPENROUTER_API_KEY` | platform.openai.com · aistudio.google.com · console.groq.com · openrouter.ai |
| Pinecone | `PINECONE_API_KEY` (index `medrag-agentic-assistant`, 1024-d, cosine, is created automatically) | app.pinecone.io |
| LangSmith (optional, recommended) | `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT` | smith.langchain.com |

Embeddings default to Pinecone Inference `llama-text-embed-v2` (1024 dimensions), so the Pinecone key covers them. To use OpenAI or Gemini embeddings instead, set `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL` and a matching `EMBEDDING_DIMENSION` **and** use a new index name (an index's dimension cannot change).

### 3. Ingest and run

```bash
npm run ingest:data      # chunks (1000/200), embeds and upserts (batches of 96) every PDF into Pinecone
npm run dev              # API on http://localhost:3001, UI on http://localhost:5173
```

Open http://localhost:5173. Check http://localhost:3001/api/health — `status` should be `ok`.

## Scripts

| Command | What it does |
|---|---|
| `npm run install:all` | Install root, server and client dependencies |
| `npm run fetch:data` | Fetch real FDA labels, write JSON + PDF monographs and clinical reference documents |
| `npm run verify:data` | Validate generated JSON/PDF files |
| `npm run ingest:data` (alias `ingest:real-data`) | Ingest all generated PDFs into Pinecone (idempotent) |
| `npm run dev` | Server (watch mode) + Vite dev server |
| `npm run test` | Server unit/integration tests (vitest) + client production build |
| `npm run build` / `npm start` | Build the client; serve API + built UI from Express on :3001 |

## What is tested

`npm run test` covers PDF/TXT/JSON/CSV parsing, chunking (size ≤ 1000, ~200-char overlap), context-window budgeting, summarization, truncation and the stale-history fix, SQLite registry/session persistence and LangGraph `SqliteSaver` restore-after-restart, the openFDA client (live tests run when `api.fda.gov` is reachable), API validation/error handling/rate limiting in degraded mode, and the client production build. Tests that need the fetched data or network say why when they skip. Agent answers themselves need your LLM and Pinecone keys and are checked with the demo script in `docs/05_CONCEPTS_AND_VIVA_GUIDE.md` §4.

## Project layout

```
docs/      PRD, architecture, data pipeline, API & tools spec, viva guide, implementation plan
server/    Express API, ReAct agent, tools, context manager, ingestion, openFDA client, scripts, tests
client/    React + Vite + Tailwind dark UI
data/      generated real data (medical_json, medical_pdfs, clinical_references) and SQLite files
```

## Safety

For education and clinical-decision support only. Not a substitute for professional judgment; always verify against current official prescribing information. Drug content comes from FDA Structured Product Labeling via openFDA ("Do not rely on openFDA to make decisions regarding medical care").
