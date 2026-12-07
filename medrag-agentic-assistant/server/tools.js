// The three ReAct tools. Created per turn so that the source registry ([S1]..[Sn]) is scoped to one answer.
import { tool } from 'langchain';
import { z } from 'zod';
import { CATEGORIES } from './drugCatalog.js';
import { SECTION_TITLES, SECTION_KEYS, SECTION_TITLE_BY_KEY, entryFromName, OPENFDA_DISCLAIMER } from './openfda.js';
import { findCatalogEntry } from './drugCatalog.js';

export const LIVE_SECTION_MAX_CHARS = 1500;
const DEFAULT_LIVE_SECTIONS = ['boxed_warning', 'indications_and_usage', 'dosage_and_administration', 'contraindications', 'warnings_and_cautions', 'drug_interactions'];

export const searchSchema = z.object({
  query: z
    .string()
    .min(3)
    .max(500)
    .describe("Focused clinical search query in ENGLISH (translate Arabic). Include the drug name and the clinical aspect, e.g. 'warfarin drug interactions bleeding risk'."),
  drugName: z.string().max(80).optional().describe("Exact drug name to restrict the search, e.g. 'Metformin'. Use when the question is about one specific drug."),
  category: z.enum(CATEGORIES).optional().describe('Therapeutic class filter.'),
  section: z.enum(SECTION_TITLES).optional().describe("Restrict to one label section, e.g. 'Contraindications'."),
});

export const listSchema = z.object({
  category: z.enum(CATEGORIES).optional().describe('Only list sources of this category.'),
  drugName: z.string().max(80).optional().describe('Substring match on drug name.'),
});

export const liveSchema = z.object({
  drugName: z.string().min(2).max(80).describe("Generic (INN) drug name in English, e.g. 'rivaroxaban'."),
  sections: z
    .array(z.enum(SECTION_KEYS))
    .min(1)
    .max(6)
    .optional()
    .describe('Label sections to return; default: boxed_warning, indications_and_usage, dosage_and_administration, contraindications, warnings_and_cautions, drug_interactions.'),
});

const titleCaseDrug = (s) => s.trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');

export function createTools({ vectorStore, db, openfda, config, turnState }) {
  const register = (ref) => {
    const id = `S${turnState.sources.length + 1}`;
    turnState.sources.push({ id, ...ref });
    return id;
  };

  const search = tool(
    async ({ query, drugName, category, section }) => {
      const filter = {};
      if (drugName) filter.drugName = (findCatalogEntry(drugName)?.name) ?? titleCaseDrug(drugName);
      if (category) filter.category = category;
      if (section) filter.section = section;
      const opts = { topK: config.rag.topK, scoreThreshold: config.rag.scoreThreshold };
      let { matches, belowThreshold } = await vectorStore.search(query, { ...opts, filter });
      let note = '';
      if (matches.length === 0 && Object.keys(filter).length) {
        ({ matches, belowThreshold } = await vectorStore.search(query, opts));
        note = `No chunks matched the metadata filter ${JSON.stringify(filter)}; results below are from an unfiltered search.\n`;
      }
      const kbVersion = db.getKbVersion();
      if (matches.length === 0) {
        return `<tool_evidence tool="search_medical_knowledge_base" kb_version="${kbVersion}">\nNO_RESULTS: No chunks reached the similarity threshold ${opts.scoreThreshold} for "${query}" (${belowThreshold} candidates were below the threshold). Consider lookup_live_openfda_drug if this is a specific drug.\n</tool_evidence>`;
      }
      const blocks = matches.map(({ doc, score }) => {
        const m = doc.metadata;
        const id = register({
          sourceId: m.sourceId,
          sourceName: m.sourceName,
          section: m.section,
          chunkIndex: m.chunkIndex,
          totalChunks: m.totalChunks,
          drugName: m.drugName || null,
          category: m.category || null,
          score: Number(score.toFixed(4)),
          preview: doc.pageContent.slice(0, 300),
          origin: 'knowledge_base',
        });
        return `[${id}] ${m.sourceName} | Section: ${m.section} | Chunk ${m.chunkIndex + 1}/${m.totalChunks} | Score: ${score.toFixed(4)}\n${doc.pageContent}`;
      });
      return `<tool_evidence tool="search_medical_knowledge_base" kb_version="${kbVersion}">\n${note}Found ${matches.length} chunks with cosine similarity >= ${opts.scoreThreshold} (topK=${opts.topK}).\n${blocks.join('\n---\n')}\n</tool_evidence>`;
    },
    {
      name: 'search_medical_knowledge_base',
      description:
        'Semantic (cosine similarity) search over the ingested medical knowledge base: real FDA drug-label monographs and clinical reference guides. Returns the most relevant chunks with citation tags [S#], source file, section, chunk index and similarity score. Use this FIRST for any drug or clinical question.',
      schema: searchSchema,
    },
  );

  const list = tool(
    async ({ category, drugName }) => {
      const all = db.listSources();
      const filtered = all.filter(
        (s) => (!category || s.category === category) && (!drugName || (s.drugName ?? '').toLowerCase().includes(drugName.toLowerCase())),
      );
      const totals = db.getKbTotals();
      const lines = filtered.slice(0, 120).map((s) => `- ${s.name} | ${s.drugName ?? '-'} | ${s.category ?? '-'} | ${s.chunkCount} chunks | origin=${s.origin}`);
      if (filtered.length > 120) lines.push(`+${filtered.length - 120} more`);
      return `Knowledge base version ${db.getKbVersion()}: ${totals.documents} documents, ${totals.chunks} chunks, ${totals.drugs} distinct drugs.\n${
        filtered.length ? `Matching sources (${filtered.length}):\n${lines.join('\n')}` : 'No sources match this filter.'
      }`;
    },
    {
      name: 'list_ingested_medical_sources',
      description:
        'Lists the documents currently ingested in the knowledge base (from the SQLite source registry): file name, drug, category, chunk count and origin. Use it to answer "what drugs/documents do you have" or to check coverage before searching.',
      schema: listSchema,
    },
  );

  const live = tool(
    async ({ drugName, sections }) => {
      const entry = findCatalogEntry(drugName) ?? entryFromName(drugName);
      const result = await openfda.fetchBestLabel(entry);
      if (!result) {
        return `[Live OpenFDA API] NO_RESULTS: openFDA has no drug label matching "${drugName}".`;
      }
      const { monograph, queryUrl } = result;
      const wanted = sections ?? DEFAULT_LIVE_SECTIONS;
      const chosen = monograph.sections.filter((s) => wanted.includes(s.key) || (s.key === 'warnings' && wanted.includes('warnings_and_cautions')));
      const picked = chosen.length ? chosen : monograph.sections.slice(0, 4);
      const p = monograph.provenance;
      const blocks = picked.map((s) => {
        const text = s.text.length > LIVE_SECTION_MAX_CHARS ? `${s.text.slice(0, LIVE_SECTION_MAX_CHARS)} ... [truncated]` : s.text;
        const id = register({
          sourceId: `live-openfda-${monograph.slug}`,
          sourceName: `[Live OpenFDA API] ${monograph.drugName} label (set_id ${p.setId})`,
          section: SECTION_TITLE_BY_KEY[s.key] ?? s.title,
          chunkIndex: 0,
          totalChunks: 1,
          drugName: monograph.drugName,
          category: null,
          score: null,
          preview: text.slice(0, 300),
          origin: 'live_openfda',
          url: queryUrl,
        });
        return `[${id}] [Live OpenFDA API] ${monograph.drugName} | Section: ${s.title}\n${text}`;
      });
      return `<tool_evidence tool="lookup_live_openfda_drug">\n[Live OpenFDA API] Real-time FDA label for ${monograph.drugName} (${monograph.genericName}; effective ${p.effectiveTime}; set_id ${p.setId}). Not yet in the knowledge base - the user can ingest it with "Fetch & Ingest Real OpenFDA Drug".\n${blocks.join('\n---\n')}\n${OPENFDA_DISCLAIMER}\n</tool_evidence>`;
    },
    {
      name: 'lookup_live_openfda_drug',
      description:
        'Real-time query of the official openFDA Drug Label API for a drug that is NOT in the knowledge base. Returns selected FDA label sections with citation tags. Use only after search_medical_knowledge_base returned NO_RESULTS or irrelevant chunks.',
      schema: liveSchema,
    },
  );

  return [search, list, live];
}
