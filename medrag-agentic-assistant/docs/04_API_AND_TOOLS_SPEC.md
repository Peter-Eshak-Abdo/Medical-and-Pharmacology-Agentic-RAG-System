# 04 — REST API & Agent Tools Specification

Base URL: `http://localhost:3001/api` (client dev server proxies `/api`). All bodies are JSON (`Content-Type: application/json`) except `POST /api/ingest` (multipart). All responses are JSON.

## 1. Error envelope & codes

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human readable message", "details": [ { "path": "message", "message": "Too small" } ] } }
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | zod validation failed (body, params, query) |
| 400 | `UNSUPPORTED_FILE_TYPE` | upload extension not pdf/txt/json/csv |
| 400 | `EMPTY_DOCUMENT` | file parsed to < 20 characters of text |
| 400 | `INVALID_JSON` | malformed JSON body or JSON upload |
| 404 | `NOT_FOUND` | unknown route, session or source |
| 404 | `DRUG_NOT_FOUND` | OpenFDA has no label for the requested drug |
| 413 | `FILE_TOO_LARGE` | upload > 20 MB |
| 429 | `RATE_LIMITED` | express-rate-limit tripped |
| 502 | `UPSTREAM_ERROR` | OpenFDA / Pinecone / LLM provider error |
| 503 | `SERVICE_NOT_CONFIGURED` | LLM or Pinecone credentials missing / index unhealthy |
| 500 | `INTERNAL_ERROR` | unexpected (message generic, stack only in server log) |

## 2. Rate limits (express-rate-limit, `standardHeaders: 'draft-8'`)

| Scope | Window | Max |
|---|---|---|
| global `/api/*` | 15 min | 300 |
| `POST /api/chat` | 1 min | 30 |
| `POST /api/ingest`, `POST /api/ingest/openfda` | 1 min | 10 |

## 3. Endpoints

### 3.1 `GET /api/health`
200 always (status field tells the truth).
```json
{
  "status": "ok | degraded",
  "uptimeSec": 123,
  "llm": { "provider": "openai", "model": "gpt-4o-mini", "configured": true },
  "embeddings": { "provider": "pinecone", "model": "llama-text-embed-v2", "dimension": 1024 },
  "pinecone": { "configured": true, "index": "medrag", "ready": true, "indexDimension": 1024, "dimensionMatch": true, "metric": "cosine", "vectorCount": 5321, "error": null },
  "sqlite": { "ok": true, "sources": 74, "sessions": 3 },
  "langsmith": { "enabled": true, "project": "medrag-agentic-assistant" },
  "memory": { "backend": "sqlite" },
  "knowledgeBase": { "version": 75, "documents": 74, "chunks": 5321 },
  "context": { "maxContextTokens": 12000, "responseReserve": 2000 }
}
```

### 3.2 `POST /api/ingest` (multipart/form-data)
Fields: `files` (1–10 files, ≤20 MB each, pdf/txt/json/csv); optional text fields `category` (≤60 chars), `drugName` (≤80 chars).
201:
```json
{ "ingested": [ { "sourceId": "upload-3fa1c2d0-renal-guide", "name": "renal-guide.pdf", "type": "pdf", "chunks": 18, "characters": 14873, "sections": ["Full Text"], "replaced": false } ],
  "failed": [ { "name": "bad.csv", "code": "EMPTY_DOCUMENT", "message": "…" } ],
  "knowledgeBaseVersion": 76 }
```
If **all** files fail → 400 with the first failure's code.

### 3.3 `POST /api/ingest/openfda`
Body (zod): `{ drugName: string(2..80, /^[A-Za-z0-9 \-\/,.()+]+$/), category?: string(..60) }`
201:
```json
{ "source": { "sourceId": "rivaroxaban", "name": "rivaroxaban.pdf", "chunks": 142, "sections": ["Boxed Warning", "Indications and Usage", "…"] },
  "drug": { "drugName": "Rivaroxaban", "genericName": "RIVAROXABAN", "brandNames": ["XARELTO"], "setId": "…", "effectiveTime": "…" },
  "knowledgeBaseVersion": 77 }
```
404 `DRUG_NOT_FOUND` if no label.

### 3.4 `GET /api/sources`
Query: `?q=<text>` (optional name/drug filter).
```json
{ "sources": [ { "id": "metformin", "name": "metformin.pdf", "type": "pdf", "origin": "openfda", "drugName": "Metformin", "category": "Antidiabetic", "chunkCount": 57, "charCount": 48211, "bytes": 61234, "createdAt": "…", "updatedAt": "…", "metadata": { "setId": "…" } } ],
  "totals": { "documents": 74, "chunks": 5321, "drugs": 70, "categories": { "Antidiabetic": 8 } },
  "knowledgeBaseVersion": 75 }
```

### 3.5 `DELETE /api/sources/:id`
Params: `id` string 1..200. 200 `{ "deleted": "metformin", "vectorsDeleted": 57, "knowledgeBaseVersion": 76 }`; 404 if unknown.

### 3.6 `POST /api/chat`
Body (zod): `{ sessionId?: uuid, message: string(1..4000 trimmed) }`
200:
```json
{
  "sessionId": "1d6c…",
  "title": "Metformin contraindications",
  "answer": "**Contraindications** … severe renal impairment (eGFR below 30 mL/min/1.73 m2) [S1] …\n\n⚕️ For educational …",
  "sources": [ { "id": "S1", "sourceId": "metformin", "sourceName": "metformin.pdf", "section": "Contraindications", "chunkIndex": 12, "totalChunks": 57, "drugName": "Metformin", "category": "Antidiabetic", "score": 0.6123, "preview": "…", "origin": "knowledge_base" } ],
  "reactSteps": [
    { "index": 1, "type": "thought", "content": "The user asks about metformin contraindications; search the KB." },
    { "index": 2, "type": "tool_call", "tool": "search_medical_knowledge_base", "input": { "query": "metformin contraindications", "drugName": "Metformin" } },
    { "index": 3, "type": "tool_result", "tool": "search_medical_knowledge_base", "output": "Found 6 chunks ≥0.35 …", "latencyMs": 412 },
    { "index": 4, "type": "final", "content": "…", "latencyMs": 2311 }
  ],
  "telemetry": { "inputTokens": 4120, "outputTokens": 312, "totalTokens": 4432, "costUsd": 0.000805, "latencyMs": 3120, "llmCalls": 2, "toolCalls": 1,
                 "contextWindow": { "usedTokens": 3890, "maxTokens": 12000, "percent": 32.4, "summarized": false, "compressedToolOutputs": 0, "droppedMessages": 0 },
                 "provider": "openai", "model": "gpt-4o-mini", "embeddingModel": "llama-text-embed-v2", "kbVersion": 75, "staleHistoryRefreshed": false,
                 "langsmith": { "enabled": true, "project": "medrag-agentic-assistant", "runId": "…", "url": "https://smith.langchain.com/…" } }
}
```
`thought` steps come from the text content an AI message emits alongside its tool calls (models may emit none; then a synthesized thought "Decided to call <tool>" is **not** fabricated — the step is simply omitted).

### 3.7 `GET /api/sessions`
`{ "sessions": [ { "id", "title", "createdAt", "updatedAt", "messageCount", "totalTokens", "totalCostUsd" } ] }` newest first.

### 3.8 `GET /api/sessions/:id`
`{ "session": {…, "summary": "…", "lastKbVersion": 75}, "messages": [ { "id", "role", "content", "sources": [], "telemetry": {}, "reactSteps": [], "kbVersion", "createdAt" } ] }`

### 3.9 `DELETE /api/sessions/:id`
`{ "deleted": "<id>" }` — removes SQLite rows and the LangGraph thread checkpoints (`checkpointer.deleteThread(id)`).

## 4. Agent tools (`server/tools.js`)

All tools are `tool(fn, {name, description, schema})` from `langchain` with **zod** schemas. Output is a string (LLM-facing) wrapped as `<tool_evidence tool="…">…</tool_evidence>`; structured source refs are pushed into the per-turn registry `turnState.sources`.

### 4.1 `search_medical_knowledge_base`
```js
z.object({
  query: z.string().min(3).max(500).describe("Focused clinical search query in ENGLISH (translate Arabic). Include the drug name and the clinical aspect, e.g. 'warfarin drug interactions bleeding risk'."),
  drugName: z.string().max(80).optional().describe("Exact drug name to restrict the search, e.g. 'Metformin'. Use when the question is about one specific drug."),
  category: z.enum(CATEGORIES).optional().describe("Therapeutic class filter."),
  section: z.enum(SECTION_TITLES).optional().describe("Restrict to one label section, e.g. 'Contraindications'.")
})
```
Behaviour: `vectorStore.search(query, {topK: TOP_K=8, scoreThreshold: SCORE_THRESHOLD=0.35, filter})` where filter is `{drugName:{$eq}, category:{$eq}, section:{$eq}}` (only provided keys). If a `drugName` filter yields 0 results, retry once without the filter (drug may be in a reference document) and say so. Output:
```
<tool_evidence tool="search_medical_knowledge_base" kb_version="75">
Found 5 chunks with cosine similarity >= 0.35 (topK=8).
[S1] metformin.pdf | Section: Contraindications | Chunk 12/57 | Score: 0.6123
<chunk text>
---
[S2] …
</tool_evidence>
```
Empty: `NO_RESULTS: No chunks reached the similarity threshold 0.35 for "<query>". Consider lookup_live_openfda_drug if this is a specific drug.`

### 4.2 `list_ingested_medical_sources`
```js
z.object({
  category: z.enum(CATEGORIES).optional(),
  drugName: z.string().max(80).optional().describe("Substring match on drug name")
})
```
Reads SQLite `sources` (real registry). Output: KB version, document/chunk totals, then one line per source `- metformin.pdf | Metformin | Antidiabetic | 57 chunks | origin=openfda`. Caps at 120 lines with a "+N more" line.

### 4.3 `lookup_live_openfda_drug`
```js
z.object({
  drugName: z.string().min(2).max(80).describe("Generic (INN) drug name in English, e.g. 'rivaroxaban'"),
  sections: z.array(z.enum(OPENFDA_SECTION_KEYS)).min(1).max(6).optional()
    .describe("Which label sections to return; default indications, dosage, contraindications, boxed warning, warnings, interactions")
})
```
Calls `openfda.fetchBestLabel()`; each returned section is truncated to `LIVE_SECTION_MAX_CHARS=1500` with "… [truncated]". Each section becomes a source ref `{origin:"live_openfda", sourceName:"[Live OpenFDA API] <Drug> label (set_id …)", section, chunkIndex: 0, score: null, url}`. Output header: `[Live OpenFDA API] Real-time FDA label for <Drug> (effective <date>, set_id <id>). Not yet in the knowledge base — the user can ingest it with "Fetch & Ingest Real OpenFDA Drug".`

### 4.4 Tool selection policy (in system prompt)
1. Drug/clinical fact → `search_medical_knowledge_base` first (always, even if earlier turns answered something similar).
2. "What do you have / which drugs are loaded" → `list_ingested_medical_sources`.
3. KB returned `NO_RESULTS` or clearly irrelevant chunks for a specific drug → `lookup_live_openfda_drug`.
4. Greetings, thanks, or questions about how the assistant works → answer directly, no tools, no citations needed.
5. Maximum 6 tool iterations per turn.

## 5. Context manager contract (`server/contextManager.js`)

```js
createContextWindowMiddleware({ db, countTokens, summarizer, config }) → AgentMiddleware
buildModelContext({ messages, systemPrompt, session, userTurnKbVersions, kbInfo, budget, summarizer }) → Promise<{ messages, systemPrompt, report, summaryUpdate? }>
splitIntoTurns(messages) → Turn[]            // Turn = { human, rest: BaseMessage[] }
compressToolMessage(toolMessage) → ToolMessage // digest keeps [S#] headers and section names only
isNotFoundAnswer(text) → boolean             // EN + AR "not found" detectors
buildKbStamp({ version, documents, chunks, stale, sessionKbVersion }) → string
extractiveSummary(turns, maxTokens) → string  // deterministic fallback summarizer
```
`report = { usedTokens, maxTokens, percent, summarized, compressedToolOutputs, droppedMessages, staleHistoryRefreshed }`.
