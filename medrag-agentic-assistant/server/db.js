// SQLite persistence: source registry, chunk registry, sessions, messages and KB version.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('pdf','txt','json','csv')),
  origin        TEXT NOT NULL CHECK (origin IN ('openfda','reference','upload')),
  drug_name     TEXT,
  category      TEXT,
  chunk_count   INTEGER NOT NULL DEFAULT 0,
  char_count    INTEGER NOT NULL DEFAULT 0,
  bytes         INTEGER NOT NULL DEFAULT 0,
  sha256        TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
  id          TEXT PRIMARY KEY,
  source_id   TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  section     TEXT NOT NULL,
  char_count  INTEGER NOT NULL,
  token_count INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source_id);
CREATE TABLE IF NOT EXISTS sessions (
  id                  TEXT PRIMARY KEY,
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
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id);
CREATE TABLE IF NOT EXISTS kb_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO kb_meta(key, value) VALUES ('kb_version', '0');
`;

const now = () => new Date().toISOString();
const parseJson = (s, fallback) => {
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};

function mapSource(r) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    origin: r.origin,
    drugName: r.drug_name,
    category: r.category,
    chunkCount: r.chunk_count,
    charCount: r.char_count,
    bytes: r.bytes,
    sha256: r.sha256,
    metadata: parseJson(r.metadata_json, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapSession(r) {
  return {
    id: r.id,
    title: r.title,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastKbVersion: r.last_kb_version,
    summary: r.summary,
    summarizedTurns: r.summarized_turns,
    totalInputTokens: r.total_input_tokens,
    totalOutputTokens: r.total_output_tokens,
    totalTokens: r.total_input_tokens + r.total_output_tokens,
    totalCostUsd: r.total_cost_usd,
    messageCount: r.message_count,
  };
}

function mapMessage(r) {
  return {
    id: r.id,
    sessionId: r.session_id,
    role: r.role,
    content: r.content,
    sources: parseJson(r.sources_json, []),
    telemetry: parseJson(r.telemetry_json, {}),
    reactSteps: parseJson(r.react_steps_json, []),
    kbVersion: r.kb_version,
    createdAt: r.created_at,
  };
}

export function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);

  const stmt = {
    getKb: db.prepare(`SELECT value FROM kb_meta WHERE key = 'kb_version'`),
    bumpKb: db.prepare(`UPDATE kb_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'kb_version'`),
    upsertSource: db.prepare(`
      INSERT INTO sources (id, name, type, origin, drug_name, category, chunk_count, char_count, bytes, sha256, metadata_json, created_at, updated_at)
      VALUES (@id, @name, @type, @origin, @drugName, @category, @chunkCount, @charCount, @bytes, @sha256, @metadataJson, @now, @now)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, type=excluded.type, origin=excluded.origin, drug_name=excluded.drug_name,
        category=excluded.category, chunk_count=excluded.chunk_count, char_count=excluded.char_count, bytes=excluded.bytes,
        sha256=excluded.sha256, metadata_json=excluded.metadata_json, updated_at=excluded.updated_at`),
    getSource: db.prepare(`SELECT * FROM sources WHERE id = ?`),
    listSources: db.prepare(`SELECT * FROM sources ORDER BY category COLLATE NOCASE, drug_name COLLATE NOCASE, name COLLATE NOCASE`),
    deleteSource: db.prepare(`DELETE FROM sources WHERE id = ?`),
    insertChunk: db.prepare(`INSERT INTO chunks (id, source_id, chunk_index, section, char_count, token_count) VALUES (@id, @sourceId, @chunkIndex, @section, @charCount, @tokenCount)`),
    deleteChunks: db.prepare(`DELETE FROM chunks WHERE source_id = ?`),
    chunkIds: db.prepare(`SELECT id FROM chunks WHERE source_id = ? ORDER BY chunk_index`),
    totals: db.prepare(`SELECT COUNT(*) AS documents, COALESCE(SUM(chunk_count),0) AS chunks, COUNT(DISTINCT drug_name) AS drugs FROM sources`),
    categoryCounts: db.prepare(`SELECT COALESCE(category,'Uncategorized') AS category, COUNT(*) AS n FROM sources GROUP BY 1`),
    insertSession: db.prepare(`INSERT INTO sessions (id, title, created_at, updated_at, last_kb_version) VALUES (?, ?, ?, ?, ?)`),
    getSession: db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) AS message_count FROM sessions s WHERE s.id = ?`),
    listSessions: db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) AS message_count FROM sessions s ORDER BY s.updated_at DESC`),
    deleteSession: db.prepare(`DELETE FROM sessions WHERE id = ?`),
    updateSessionAfterTurn: db.prepare(`
      UPDATE sessions SET updated_at=@now, last_kb_version=@kbVersion,
        total_input_tokens = total_input_tokens + @inputTokens,
        total_output_tokens = total_output_tokens + @outputTokens,
        total_cost_usd = total_cost_usd + @costUsd
      WHERE id=@id`),
    updateSummary: db.prepare(`UPDATE sessions SET summary=@summary, summarized_turns=@summarizedTurns WHERE id=@id`),
    insertMessage: db.prepare(`
      INSERT INTO messages (session_id, role, content, sources_json, telemetry_json, react_steps_json, kb_version, created_at)
      VALUES (@sessionId, @role, @content, @sourcesJson, @telemetryJson, @reactStepsJson, @kbVersion, @now)`),
    listMessages: db.prepare(`SELECT * FROM messages WHERE session_id = ? ORDER BY id`),
    userTurnKbVersions: db.prepare(`SELECT kb_version FROM messages WHERE session_id = ? AND role = 'user' ORDER BY id`),
  };

  const api = {
    raw: db,
    close: () => db.close(),

    getKbVersion: () => Number(stmt.getKb.get().value),
    bumpKbVersion: () => {
      stmt.bumpKb.run();
      return Number(stmt.getKb.get().value);
    },

    getSource: (id) => {
      const r = stmt.getSource.get(id);
      return r ? mapSource(r) : null;
    },
    listSources: () => stmt.listSources.all().map(mapSource),
    getChunkIds: (sourceId) => stmt.chunkIds.all(sourceId).map((r) => r.id),
    getKbTotals: () => {
      const t = stmt.totals.get();
      const categories = Object.fromEntries(stmt.categoryCounts.all().map((r) => [r.category, r.n]));
      return { documents: t.documents, chunks: t.chunks, drugs: t.drugs, categories };
    },
    /** Replace a source and its chunk rows atomically, then bump the KB version. */
    replaceSource: db.transaction((source, chunks) => {
      stmt.deleteChunks.run(source.id);
      stmt.upsertSource.run({
        id: source.id,
        name: source.name,
        type: source.type,
        origin: source.origin,
        drugName: source.drugName ?? null,
        category: source.category ?? null,
        chunkCount: chunks.length,
        charCount: source.charCount ?? 0,
        bytes: source.bytes ?? 0,
        sha256: source.sha256,
        metadataJson: JSON.stringify(source.metadata ?? {}),
        now: now(),
      });
      for (const c of chunks) stmt.insertChunk.run(c);
      stmt.bumpKb.run();
      return Number(stmt.getKb.get().value);
    }),
    deleteSource: db.transaction((id) => {
      const info = stmt.deleteSource.run(id);
      if (info.changes === 0) return null;
      stmt.bumpKb.run();
      return Number(stmt.getKb.get().value);
    }),

    createSession: (id, title) => {
      const ts = now();
      stmt.insertSession.run(id, title, ts, ts, api.getKbVersion());
      return api.getSession(id);
    },
    getSession: (id) => {
      const r = stmt.getSession.get(id);
      return r ? mapSession(r) : null;
    },
    listSessions: () => stmt.listSessions.all().map(mapSession),
    deleteSession: (id) => stmt.deleteSession.run(id).changes > 0,
    updateSessionAfterTurn: ({ id, kbVersion, inputTokens = 0, outputTokens = 0, costUsd = 0 }) =>
      stmt.updateSessionAfterTurn.run({ id, kbVersion, inputTokens, outputTokens, costUsd, now: now() }),
    updateSessionSummary: ({ id, summary, summarizedTurns }) => stmt.updateSummary.run({ id, summary, summarizedTurns }),

    addMessage: ({ sessionId, role, content, sources = [], telemetry = {}, reactSteps = [], kbVersion }) => {
      const info = stmt.insertMessage.run({
        sessionId,
        role,
        content,
        sourcesJson: JSON.stringify(sources),
        telemetryJson: JSON.stringify(telemetry),
        reactStepsJson: JSON.stringify(reactSteps),
        kbVersion,
        now: now(),
      });
      return Number(info.lastInsertRowid);
    },
    listMessages: (sessionId) => stmt.listMessages.all(sessionId).map(mapMessage),
    /** KB version that was current when each user turn of the session was asked (index = turn number). */
    getUserTurnKbVersions: (sessionId) => stmt.userTurnKbVersions.all(sessionId).map((r) => r.kb_version),

    healthCheck: () => {
      try {
        db.prepare('SELECT 1').get();
        const t = stmt.totals.get();
        const sessions = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
        return { ok: true, sources: t.documents, sessions };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
  };
  return api;
}
