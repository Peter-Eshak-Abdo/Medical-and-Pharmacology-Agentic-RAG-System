# Recap شامل للمشروع والمناقشة — MedRAG Agentic Assistant

---

## 1. ملخص كلام الدكتور والمطلوب للتسليم

- **المشروعين المطلوبين:**
  1. **المشروع الأول (RAG System):** تبني نظام RAG زي اللي في الفيديو التاني، بس تغيّر وتزوّد الداتا والكونتكست والسورس اللي بيجيب منه البيانات (عندنا هنا: **72 نشرة دوائية حقيقية من OpenFDA + 4 مراجع سريرية** بدل بيانات عامة صغيرة).
     > **ملاحظة مهمة لمشروعنا:** مشروع **`MedRAG Agentic Assistant`** مبني على نفس الخط الهندسي للمشروع المرجعي (Node.js + Express + LangChain + Vector DB + React + LangSmith) ومُوسَّع في مجال **الصيدلة السريرية (Clinical Pharmacology)**، فبيجمع بين الـ **RAG المتكامل** والـ **Agentic ReAct Loop** في نظام واحد متكامل.

---

## 2. شرح المفاهيم الأساسية (المفهوم + مكانه في الكود)

_(تنبيه: في النص المنقول صوتياً كان فيه أخطاء إملائية من تحويل الصوت لنص زي: "باج" = **RAG**، "الإيه باج كيز" = **API Keys**، "رياكت" = **ReAct**، "إم سي بي" = **MCP**، "إل إل إم" = **LLM**، "سورس أتيبيوشن" = **Source Attribution**)._

### 2.1 يعني إيه LLM؟ وإزاي نادينا عليه في مشروعنا؟

- **المفهوم:** الـ **Large Language Model (LLM)** هو نموذج ذكاء اصطناعي متدرّب على التنبؤ بالتوكن التالي (Next-Token Prediction) بناءً على السياق. في مشروعنا بنستخدمه كـ **"عقل" الـ Agent** اللي بيفهم سؤال المستخدم، يقرر يختار أي أداة، يقرأ النتايج، ويصيغ الإجابة النهائية.
- **التطبيق في الكود:**
  - في [`server/llm.js`](medrag-agentic-assistant/server/llm.js) دالة `createChatModel(llmCfg)` بتعمل Abstract Factory تبدّل بين 4 مزودين بدون ما نغيّر سطر في كود الـ Agent:
    - **OpenAI:** الافتراضي `gpt-4o-mini` (عبر `ChatOpenAI`).
    - **Google Gemini:** الافتراضي `gemini-3.5-flash-lite` (عبر `ChatGoogleGenerativeAI`).
    - **Groq:** الافتراضي `llama-3.3-70b-versatile` (عبر `ChatOpenAI` مع `baseURL: https://api.groq.com/openai/v1`).
    - **OpenRouter:** الافتراضي `openai/gpt-4o-mini` (عبر `ChatOpenAI` مع `baseURL: https://openrouter.ai/api/v1`).
  - **ليه ضبطنا `temperature: 0`؟** لأننا في مجال طبي/صيدلي؛ `temperature: 0` بتخلي الإجابات حتمية (Deterministic) وثابتة ومتبعدش عن الأدلة، بدل ما يبدع أو يهلوس.

---

### 2.2 يعني إيه RAG؟ وإيه الفرق بين Classic RAG و Agentic RAG؟

- **المفهوم (`RAG` = Retrieval-Augmented Generation):**
  الـ LLM لوحده معلوماته واقفة عند تاريخ تدريبه، وممكن "يهلوس" (يألّف جرعات غلط) وميعرفش بياناتك الخاصة. في الـ RAG بنجيب للموديل المستندات/الفقرات الحقيقية المرتبطة بالسؤال من قاعدة معرفة (Knowledge Base) ونحطها جوه البرومبت قبل ما يجاوب، فيرد من **مصادر موثقة**.
- **الفرق بين Classic RAG و Agentic RAG:**
  - **Classic RAG:** خط ثابت دايماً: كل سؤال يتبعت للـ Vector DB ← يجيب `topK` فقرات ← يديهم للـ LLM ← يرد. حتى لو المستخدم قال "أهلاً" هيدور في الداتا! ولو الدواء مش موجود في القاعدة، النظام بيقف عاجز.
  - **Agentic RAG (مشروعنا):** الـ LLM هو اللي **بيقرر بنفسه** يعمل إيه حسب السؤال باستخدام حلقة ReAct و 3 أدوات في [`server/tools.js`](medrag-agentic-assistant/server/tools.js):
    1. لو تحية ("أهلاً") أو سؤال عن النظام ← يرد مباشرة من غير أي استدعاء لأداة.
    2. لو سؤال عن دواء أو تفاعل دوائي ← ينادي `search_medical_knowledge_base` (وممكن يفلتر باسم الدواء `drugName` أو الفئة `category` أو القسم `section`).
    3. لو السؤال "إيه الأدوية الموجودة عندك؟" ← ينادي `list_ingested_medical_sources` من SQLite.
    4. لو الدواء مش موجود في القاعدة المحلية (`NO_RESULTS`) ← ينادي `lookup_live_openfda_drug` عشان يسحب النشرة **حية (Live)** من OpenFDA API.

---

### 2.3 يعني إيه Tokens؟ وإزاي بنعدّها ونحسب تكلفتها؟

- **المفهوم:** الـ LLM مش بيقرأ الكلمات كحروف؛ بيقطع النص لوحدات صغيرة اسمها **Tokens** (الكلمة الإنجليزية غالباً ~1.3 توكن، والعربي بياخد توكنز أكتر). حدود الموديل (Context Window) وحساب الفاتورة (Billing) بيتحسبوا بالتوكنز.
- **التطبيق في الكود:**
  - **العدّ المحلي للميزانية ([`server/tokenCounter.js`](medrag-agentic-assistant/server/tokenCounter.js)):** بنستخدم مكتبة `js-tiktoken` بترميز `o200k_base` في دوال `countTokens()` و `countMessageTokens()` (تحسب النص + أسماء الأدوات + مدخلات الأدوات JSON + `MESSAGE_OVERHEAD = 4`) عشان نعرف حجم السياق **قبل** ما نبعته للـ API.
  - **حساب الفوترة الفعلي ([`server/agent.js`](medrag-agentic-assistant/server/agent.js) و [`server/llm.js`](medrag-agentic-assistant/server/llm.js)):** بعد ما الرد يرجع، بنجمع `usage_metadata` (`input_tokens` و `output_tokens`) من كل استدعاءات الـ LLM في الدورة (بما فيها استدعاء التلخيص)، ونحسب التكلفة بالدولار في `estimateCostUsd()` باستخدام جدول الأسعار `PRICING` (لكل 1 مليون توكن).

---

### 2.4 يعني إيه Context Window؟ وإزاي بنحمي الأداء من الامتلاء (Context Protection)؟

- **المفهوم:** الـ **Context Window** هي أقصى مساحة ذاكرة (عدد توكنز) يقدر الـ LLM يشوفها في المرة الواحدة (الـ System Prompt + ملخص الجلسة + الرسائل السابقة + مخرجات الأدوات + السؤال الحالي + مساحة للرد الجديد).
- **المشكلة لو أهملناها:**
  1. لو المحادثة طولت أو الأدوات رجعت نصوص طويلة من نشرات FDA، هتحصل حاجة من اتنين: يا إما الخطأ `Context Length Exceeded` والسيستم يقع، يا إما الأداء يقل والـ LLM يتوه في النص الطويل (Lost in the Middle) والتكلفة تزيد جداً.
- **الحل الهندسي في مشروعنا ([`server/contextManager.js`](medrag-agentic-assistant/server/contextManager.js)):**
  عملنا **LangChain Middleware (`wrapModelCall`)** بيتنفذ **قبل كل استدعاء للـ LLM جوه حلقة ReAct** (مش بس أول الرسالة!) وبيمشي على 5 خطوات ذكية بدون ما يمسح التاريخ الكامل المحفوظ في قاعدة البيانات:
  1. **ضغط مخرجات الأدوات القديمة (`compressToolMessage`):** نتايج البحث في الأدوار القديمة بتكون ضخمة؛ الميدلوير بيختصرها لملخص سطر واحد مع الحفاظ على أرقام المصادر `[S#]` وعناوين الأقسام.
  2. **حل مشكلة الـ Stale History (التاريخ القديم المضلل):**
     - _السيناريو:_ المستخدم سأل عن دواء مش موجود فالـ Agent قال "مش موجود". بعدها المستخدم رفع الدواء للقاعدة وسأل تاني في نفس الشات. لو الموديل شاف إجابته القديمة "مش موجود"، ممكن يكررها من غير ما يدور!
     - _الحل:_ كل رسالة بتتسجل معاها `kb_version`. لو `kb_version` زاد، الميدلوير بيبدّل الإجابات القديمة بـ `[Superseded: ...]`، وبيحقن في الـ System Prompt تنبيه `KNOWLEDGE BASE UPDATE` يجبر الـ Agent يدور من جديد.
  3. **حساب الميزانية:** الميزانية المتاحة = `MAX_CONTEXT_TOKENS` (افتراضياً `12000`) − `RESPONSE_TOKEN_RESERVE` (`2000`) = **`10,000` توكن**.
  4. **التلخيص التدريجي (`createSummarizer`):** لو السياق عدى الميزانية، بياخد أقدم الأدوار (بيسيب آخر دورين `KEEP_RECENT_TURNS=2` طازة) ويلخصهم في **Clinical Session Summary** بحد أقصى `SUMMARY_MAX_TOKENS=600` (عبر الـ LLM، ولو فشل بينزل تلقائياً لـ `extractiveSummary`)، وبيحفظ الملخص في جدول `sessions` في SQLite عشان مايتحسبش تاني.
  5. **القص الاضطراري كحل أخير:** لو لسه فوق الميزانية (مثلاً أداة رجعت نص ضخم في الدور الحالي)، بيقص من أطول `ToolMessage` في الدور الحالي بس، **ومستحيل** يمسح سؤال المستخدم أو يكسر زوج `(tool_call, tool_result)`.

---

### 2.5 الـ API Keys: بتيجي منين؟ وإزاي بنأمنها؟

- **أماكن الحصول على المفاتيح** (مشروحة بالتفصيل في [`env.md`](env.md)):
  - **مفتاح الـ LLM (تختار واحد حسب `LLM_PROVIDER`):**
    - `GOOGLE_API_KEY` (Gemini) ← من [Google AI Studio](https://aistudio.google.com/apikey) (فيه باقة مجانية).
    - `OPENAI_API_KEY` ← من [OpenAI Platform](https://platform.openai.com/api-keys).
    - `GROQ_API_KEY` ← من [Groq Console](https://console.groq.com/keys) (سريع وفيه باقة مجانية).
    - `OPENROUTER_API_KEY` ← من [OpenRouter](https://openrouter.ai/keys).
  - **مفتاح قاعدة المتجهات السحابية (لو هتستخدم Pinecone بدل الوضع المحلي):**
    - `PINECONE_API_KEY` ← من [app.pinecone.io](https://app.pinecone.io) (الخطة المجانية كافية، وبيشغل Vector DB + Pinecone Inference Embeddings).
    - _ملاحظة:_ في الوضع المحلي (`VECTOR_STORE_BACKEND=local` + `EMBEDDING_PROVIDER=local`) **مش محتاج مفتاح Pinecone خالص**.
  - **مفاتيح اختيارية:**
    - `OPENFDA_API_KEY` ← من [open.fda.gov](https://open.fda.gov/apis/authentication/) (بدونه متاح 1,000 طلب/يوم، ومعاه 120,000 طلب/يوم).
    - `LANGSMITH_API_KEY` ← من [smith.langchain.com](https://smith.langchain.com) لتتبع خطوات الـ Agent.
- **حماية المفاتيح في الكود:**
  1. المفاتيح بتتحط في ملف `.env` فقط، والملف ده متجاهل في `.gitignore` عشان عمره ما يترفع على GitHub.
  2. [`server/config.js`](medrag-agentic-assistant/server/config.js) هو **الملف الوحيد** في المشروع كله اللي بيقرأ `process.env`، وبيتحقق من القيم بـ **Zod** وبيرجع `config` مجمد (`Object.freeze`).
  3. المفاتيح عمرها ما بتتبعت للـ Frontend (React)، ومفتاح OpenFDA بيتعمله Redact (`redactApiKey` في `server/openfda.js`) قبل ما يتخزن أي رابط في الـ provenance.
  4. **وضع التشغيل المتدهور (Degraded Mode):** لو مفتاح ناقص، السيرفر مش بيقع؛ بيفتح عادي ويوضح في `GET /api/health` إيه المفتاح الناقص، ولو حاولت تبعت شات بيرجع `503 SERVICE_NOT_CONFIGURED`.

---

### 2.6 إزاي بنينا الـ RAG System بتاعنا؟ (Pipeline كامل)

```text
OpenFDA API / Uploads (PDF, TXT, JSON, CSV)
   │
   ▼ 1. Load & Detect Sections (server/ingestion.js)
      فصل الأقسام (Boxed Warning, Indications, Contraindications...)
   │
   ▼ 2. Section-Scoped Chunking (1000 chars / 200 overlap)
      تقطيع على حدود الكلمات + إضافة عنوان تعريفي [Drug - Section]
   │
   ▼ 3. Embeddings (server/embeddings.js)
      تحويل كل Chunk لـ Vector (384-d محلي BGE أو 1024-d Pinecone llama-text-embed-v2)
   │
   ▼ 4. Vector Store Upsert (server/vectorStore.js)
      تخزين في vectors.sqlite (محلي) أو Pinecone Serverless (في دفعات 96)
      مع ID ثابت: <sourceId>::<chunkIndex> + تسجيل Metadata في medrag.sqlite
   │
   ▼ 5. Query & Retrieval (عند سؤال المستخدم)
      تحويل السؤال لـ Vector ← حساب Cosine Similarity ← فلترة بـ SCORE_THRESHOLD ← إرجاع أعلى TOP_K=8
```

تفاصيل النقاط الهندسية المهمة في المناقشة:

1. **مصادر البيانات (Data Sources):**
   - `npm run fetch:data` بيسحب **72 دواء حقيقي** عبر [`server/drugCatalog.js`](medrag-agentic-assistant/server/drugCatalog.js) و [`server/openfda.js`](medrag-agentic-assistant/server/openfda.js) من `https://api.fda.gov/drug/label.json`، ويختار أفضل نشرة بنظام نقاط (`scoreLabel`: مطابقة المادة الفعالة، عدد الأقسام الطبية، وجود Boxed Warning، وأحدث تاريخ `effective_time`)، ويحولها لـ JSON + PDF منظم عبر `pdfkit` في [`server/monographPdf.js`](medrag-agentic-assistant/server/monographPdf.js).
   - بالإضافة إلى **4 مراجع سريرية** في [`server/clinicalReferences.js`](medrag-agentic-assistant/server/clinicalReferences.js) (منها دليل تعديل الجرعات لمرضى الكلى والكبد مُجمّع حرفياً من النشرات).
   - وكمان المستخدم يقدر يرفع ملفات `PDF / TXT / JSON / CSV` أو يضيف أي دواء جديد مباشرة من OpenFDA من الواجهة.
2. **ليه Chunking وليه `1000 / 200` على حدود الكلمات؟**
   - موديلات الـ Embedding ليها حد أقصى للتوكنز، وكمان لو حطيت نشرة دواء كاملة في Vector واحد المعنى بيتشتت والبحث بيفشل.
   - بنفصل كل قسم لوحده في `detectSections()` عشان **الـ Chunk الواحد عمره ما يخلط قسمين ببعض** (مثلاً مايخلطش `Contraindications` مع `Adverse Reactions`).
   - في `createSplitter()` استخدمنا `separators: [' ', '']` (حدود الكلمات) بـ `CHUNK_SIZE=1000` و `CHUNK_OVERLAP=200`. **ليه؟** لأن `RecursiveCharacterTextSplitter` في LangChain بيبني الـ Overlap من وحدات التقسيم الكاملة؛ فلو الجملة في نشرة FDA أطول من 200 حرف الـ Overlap كان بيطلع صفر! التقسيم على الكلمات بيضمن إن الـ 200 حرف overlap يفضلوا حقيقيين.
   - كل Chunk بيتحط في أوله سطر `[Metformin - Contraindications]` لتحسين البحث.
3. **الـ Embeddings والـ Vector DB والـ Cosine Similarity:**
   - **Asymmetric Retrieval:** في `PineconeInferenceEmbeddings` (`server/embeddings.js`) بنبعت `inputType: 'passage'` وقت رفع المستندات و `inputType: 'query'` وقت السؤال (وكتبنا الكلاس ده مخصوص لأن كلاس المكتبة كان بيغير `params.inputType` بشكل دائم لـ `query`). وبالمثل في `GeminiRetrievalEmbeddings` (`RETRIEVAL_DOCUMENT` vs `RETRIEVAL_QUERY`) وفي `LocalTransformersEmbeddings` (`Xenova/bge-small-en-v1.5`, 384-d) بيضيف بادئة BGE الخاصة بالبحث في `embedQuery`.
   - **التخزين المزدوج (Dual Vector Backend في [`server/vectorStore.js`](medrag-agentic-assistant/server/vectorStore.js)):**
     - **الوضع المحلي (`VECTOR_STORE_BACKEND=local`):** بيخزن المتجهات المُطبّعة (L2-normalized `Float32Array`) جوه SQLite (`data/vectors.sqlite`)، وبكده **Cosine Similarity** بتتحسب بسرعة بـ `dotProduct(a, b)`! ده بيسمح بتشغيل المشروع بالكامل أوفلاين من غير مفتاح Pinecone.
     - **وضع Pinecone السحابي (`VECTOR_STORE_BACKEND=pinecone`):** Serverless index بمقياس `cosine` ورفع في دفعات `INGEST_BATCH_SIZE=96` (أقصى حد لـ Pinecone Inference) وبـ ID ثابت `<sourceId>::<chunkIndex>` عشان إعادة الرفع تكون Idempotent ومفيش تكرار.
   - **ليه `SCORE_THRESHOLD` و `TOP_K=8`؟**
     - الـ `Cosine Similarity` بتقيس تشابه اتجاه المعنى من `0` لـ `1`.
     - بنرفض أي Chunk أقل من `SCORE_THRESHOLD` (`0.55` في الوضع المحلي مع `bge-small-en-v1.5`، أو `0.35` في Pinecone مع `llama-text-embed-v2`) عشان نمنع النتائج الضعيفة إنها توصل للـ LLM (تقليل الهلوسة + توفير التوكنز).

---

### 2.7 يعني إيه Source Attribution؟ وإزاي شغال عندنا؟

- **المفهوم:** إن كل معلومة يقولها الـ Agent لازم تتنسب لمصدرها الأصلي بدقة، عشان المستخدم (الطبيب/الصيدلي) يقدر يتأكد منها.
- **التطبيق في الكود:**
  1. في [`server/tools.js`](medrag-agentic-assistant/server/tools.js)، لما أداة البحث أو OpenFDA ترجع نتائج، كل Chunk بياخد رقم تسلسلي خاص بالدور ده (`[S1]`, `[S2]`, ...) وبيتحط في كائن `turnState.sources` مع `{ sourceId, sourceName, section, chunkIndex, totalChunks, drugName, category, score, preview, origin, url }`.
  2. الـ System Prompt في [`server/prompts.js`](medrag-agentic-assistant/server/prompts.js) بيلزم الـ LLM إن كل جملة طبية تنتهي بالتاج بتاعها `[S1]`، وإن النصوص جوه `<tool_evidence>` هي بيانات مرجعية فقط (حماية من Prompt Injection).
  3. في [`server/agent.js`](medrag-agentic-assistant/server/agent.js)، دالة `citedSources(answer, turnState.sources)` بترجع **فقط** المصادر اللي الـ Agent استشهد بيها فعلاً في الإجابة النهائية.
  4. في الواجهة ([`MessageBubble.jsx`](medrag-agentic-assistant/client/src/components/MessageBubble.jsx) و [`SourceCards.jsx`](medrag-agentic-assistant/client/src/components/SourceCards.jsx))، التاجات `[S1]` بتظهر كأزرار قابلة للضغط تفتح كروت المصادر اللي تحت الرد (وفيها اسم الملف، القسم، رقم الـ Chunk، نسبة التشابه Score، ومعاينة النص).

---

### 2.8 يعني إيه ReAct Design Pattern؟

- **المفهوم:** **ReAct** اختصار لـ **Reasoning + Acting**. بدل ما الـ LLM يجاوب في خطوة واحدة وخلاص، بيمشي في حلقة تفكير وتنفيذ متكررة:
  1. **Thought (تفكير):** يفهم السؤال ويقرر محتاج أي معلومة أو أداة.
  2. **Action (فعل):** ينادي على أداة (Tool Call) بمعاملات متحقق منها بـ **Zod Schema**.
  3. **Observation (ملاحظة):** يقرأ نتيجة الأداة (`ToolMessage`).
  4. **Repeat or Final Answer:** لو المعلومة ناقصة يعمل بحث تاني بفلاتر مختلفة أو يلجأ لـ OpenFDA Live؛ ولو اكتفى يكتب الإجابة النهائية الموثقة.
- **التطبيق في الكود:**
  - مبني بـ `createAgent` من LangChain على **LangGraph** في [`server/agent.js`](medrag-agentic-assistant/server/agent.js).
  - محكوم بحد أقصى للدورات `AGENT_MAX_ITERATIONS=6` (`recursionLimit = 2 * 6 + 1 = 13`) عشان ميدخلش في Loop لا نهائية.
  - دالة `extractReactSteps()` بتستخرج كل خطوة (Thought / Tool Call / Tool Result / Final) بالزمن (`latencyMs`) والتوكنز، وبتتعرض لايف في لوحة **InspectorPanel** على يمين الشاشة.

---

### 2.9 يعني إيه MCP (Model Context Protocol)؟ وهل مستخدم في المشروع؟

- **المفهوم:** **MCP (Model Context Protocol)** هو بروتوكول قياسي مفتوح (قدمته Anthropic) بيشتغل كأنه **"وصلة USB-C للذكاء الاصطناعي"**.
  - الفكرة إن بدل ما كل تطبيق ذكاء اصطناعي يكتب كود ربط مخصص (Custom Glue Code) لكل قاعدة بيانات أو API أو ملف، البروتوكول بيفصل بين:
    - **MCP Host / Client:** التطبيق اللي فيه الـ LLM (زي IDE أو AI Assistant).
    - **MCP Server:** سيرفر خفيف (عبر `stdio` أو `HTTP/SSE`) بيعرض قدرات موحدة: **Tools** (دوال يناديها الموديل)، **Resources** (ملفات/بيانات يقرأها)، و **Prompts** (قوالب جاهزة).
  - ميزته الكبرى هي **إعادة الاستخدام (Interoperability):** نفس الـ MCP Server تقدر تشغله مع Claude أو Cursor أو Antigravity أو تطبيقك من غير ما تعيد كتابة الأدوات.
- **الوضع في مشروعنا (مهم جداً للأمانة العلمية في المناقشة):**
  - في كود `medrag-agentic-assistant` الحالي، الـ 3 أدوات (`search_medical_knowledge_base`, `list_ingested_medical_sources`, `lookup_live_openfda_drug`) مبنيين كـ **In-process LangChain Tools** في [`server/tools.js`](medrag-agentic-assistant/server/tools.js) باستخدام `tool(..., { schema: zodSchema })` مش كـ MCP Server منفصل.
  - **الفرق اللي تقوله للدكتور لو سأل:**
    - الـ **LangChain Tool** مرتبطة بنفس العملية (In-process) بتاعة السيرفر وبتاخد `turnState` مباشرة (مناسبة جداً هنا عشان تسجيل `[S1]..[Sn]` لكل Turn).
    - الـ **MCP** هو طبقة بروتوكول قياسية خارجية لو حابين نشارك نفس أدوات البحث في OpenFDA أو قاعدة المعرفة الطبية مع أكتر من Client/Agent مختلفين؛ وسهل جداً تغليف `vectorStore.search` و `openfda.fetchBestLabel` جوه MCP Server وتوصيلهم بـ `@langchain/mcp-adapters`.

---

### 2.10 الذاكرة الدائمة والمراقبة والأمان الطبي (Memory, Observability & Guardrails)

1. **الذاكرة الدائمة (`SQLite`):**
   - [`data/medrag.sqlite`](medrag-agentic-assistant/data/medrag.sqlite) (عبر `better-sqlite3` في `server/db.js`): بتحفظ الجداول `sources`، `chunks`، `sessions` (شاملة الـ `summary` وإجمالي التوكنز والتكلفة)، `messages` (الرسائل والمصادر وخطوات ReAct)، و `kb_meta` (`kb_version`).
   - [`data/checkpoints.sqlite`](medrag-agentic-assistant/data/checkpoints.sqlite) (عبر LangGraph `SqliteSaver` في `server/agent.js`): بتحفظ حالة الـ Agent لكل `thread_id` (= `sessionId`) بحيث لو قفلت السيرفر وشغلته تاني، المحادثة تفضل شغالة من مكانها (وممكن تبدّلها بـ `MEMORY_BACKEND=memory` للتجربة في الرامات).
2. **المراقبة (Observability):**
   - **داخل التطبيق (`InspectorPanel.jsx`):** بيعرض خطوات ReAct خطوة بخطوة، عدد Input/Output Tokens، التكلفة بالدولار، زمن التنفيذ، شريط امتلاء الـ Context Window، حالة الـ `kb_version`، وهل حصل Stale History Refresh أو Summarization.
   - **خارجياً (`LangSmith`):** لو `LANGSMITH_TRACING=true`، كل Run بيتسجل في LangSmith مع Tags (`medrag`, `provider:...`, `kb:...`) وبيظهر زر **Open trace** في الواجهة.
3. **الضوابط الطبية والأمان (`server/prompts.js` و `server/app.js`):**
   - ممنوع الإجابة من الذاكرة العامة؛ لازم كل جملة طبية بدليل `[S#]`.
   - لو فيه **Boxed Warning** لازم يظهر في أول الرد.
   - لو مفيش دليل، الـ Agent بيرفض الإجابة بصيغة واضحة (`NOT_FOUND_EN` / `NOT_FOUND_AR`).
   - دعم اللغة العربية: الرد بالعربي مع إبقاء اسم الدواء العلمي بالإنجليزي، والبحث في القاعدة بالإنجليزي.
   - كل إجابة سريرية بتنتهي بإخلاء مسؤولية طبية (`DISCLAIMER_EN` / `DISCLAIMER_AR`).
   - حماية الـ API بـ `express-rate-limit` (300 طلب / 15 دقيقة عموماً، 30 للشات/دقيقة، 10 للرفع/دقيقة)، التحقق بـ Zod، وحدود Multer (10 ملفات × 20MB).

---

## 3. إزاي المشروع اتبنى؟ (المعمارية وهيكل الملفات)

### التقنيات المستخدمة (Tech Stack)

- **Backend:** Node.js (>=22, ESM)، Express 5، Zod، `better-sqlite3`، Multer، `js-tiktoken`، `pdf-parse`، `pdfkit`، `csv-parse`.
- **AI & RAG:** LangChain v1 (`createAgent`, `createMiddleware`, `tool`)، LangGraph (`SqliteSaver` / `MemorySaver`)، `@huggingface/transformers` (للتشغيل المحلي بـ `bge-small-en-v1.5`)، Pinecone SDK، OpenAI / Google Gemini / Groq / OpenRouter.
- **Frontend:** React 19، Vite 8، Tailwind CSS v4، `lucide-react`، `react-markdown`، `remark-gfm`.
- **Testing & Observability:** Vitest، Supertest، LangSmith.

### هيكل المجلدات والملفات الأساسية (`medrag-agentic-assistant/`)

| المجلد / الملف                                                                    | دوره                                                                                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `server/index.js` & `server/app.js`                                               | تشغيل السيرفر على بورت `3001`، تهيئة SQLite والـ Vector Store، وتطبيق الـ Middleware والـ Rate Limits والـ Routes.       |
| `server/config.js`                                                                | قراءة `.env` والتحقق منها بـ Zod وتجميد الإعدادات.                                                                       |
| `server/llm.js` & `server/embeddings.js`                                          | مصانع نماذج الشات والـ Embeddings (محلي / Pinecone / OpenAI / Gemini) وحساب الأسعار.                                     |
| `server/vectorStore.js`                                                           | إدارة Pinecone أو `vectors.sqlite` المحلي (تهيئة، فحص الأبعاد، رفع بالدفعات، بحث Cosine بـ Threshold، حذف).              |
| `server/ingestion.js`                                                             | قراءة PDF/TXT/JSON/CSV، اكتشاف الأقسام، التقطيع `1000/200`، والتخزين المزدوج في Vector DB + SQLite.                      |
| `server/openfda.js`, `drugCatalog.js`, `monographPdf.js`, `clinicalReferences.js` | سحب الـ 72 دواء من OpenFDA، تقييم النشرات، توليد PDFs، وتجميع المراجع السريرية.                                          |
| `server/tools.js`, `prompts.js`, `agent.js`                                       | الأدوات الـ 3، الـ System Prompt الصارم، وبناء حلقة ReAct.                                                               |
| `server/tokenCounter.js` & `contextManager.js`                                    | عدّ التوكنز، حماية نافذة السياق كـ Middleware، التلخيص، وحل مشكلة Stale History.                                         |
| `server/db.js` & `telemetry.js`                                                   | جداول SQLite، قياس زمن الخطوات، وربط LangSmith.                                                                          |
| `server/routes/*.js`                                                              | نقاط الـ API: `/api/health`, `/api/chat`, `/api/ingest`, `/api/ingest/openfda`, `/api/sources`, `/api/sessions`.         |
| `client/src/components/*`                                                         | الواجهة: الشات، كروت المصادر، رفع الملفات، إضافة دواء من OpenFDA، الجلسات، ولوحة الـ Inspector.                          |
| `docs/*`                                                                          | 6 ملفات توثيق كاملة (PRD، المعمارية، خط البيانات، الـ API، دليل المناقشة `05_CONCEPTS_AND_VIVA_GUIDE.md`، وخطة التنفيذ). |

---

## 4. طريقة التشغيل (خطوة بخطوة)

### المتطلبات

- **Node.js 22 أو أحدث** + `npm`.
- على Windows: يفضّل المسار ميكونش فيه علامة `&` عشان أوامر npm على cmd متبوظش.

### أول مرة (من الصفر)

```bash
cd medrag-agentic-assistant
cp .env.example .env          # في PowerShell: Copy-Item .env.example .env
npm run install:all           # تثبيت مكتبات الجذر + السيرفر + الواجهة
```

بعد كده افتح `.env` واضبط المفاتيح حسب الوضع اللي هتشتغل بيه:

- **الوضع المحلي السريع (المضبوط حالياً في المشروع — بدون الحاجة لمفتاح Pinecone):**

  ```env
  LLM_PROVIDER=gemini
  LLM_MODEL=gemini-3.5-flash-lite
  GOOGLE_API_KEY=AIza...

  VECTOR_STORE_BACKEND=local
  EMBEDDING_PROVIDER=local
  EMBEDDING_MODEL=Xenova/bge-small-en-v1.5
  EMBEDDING_DIMENSION=384
  SCORE_THRESHOLD=0.55
  ```

- **أو وضع Pinecone السحابي (زي الفيديو المرجعي تماماً):**

  ```env
  LLM_PROVIDER=openai # أو gemini / groq / openrouter
  OPENAI_API_KEY=sk-...

  VECTOR_STORE_BACKEND=pinecone
  EMBEDDING_PROVIDER=pinecone
  EMBEDDING_MODEL=llama-text-embed-v2
  EMBEDDING_DIMENSION=1024
  PINECONE_API_KEY=pcsk_...
  SCORE_THRESHOLD=0.35
  ```

ثم نفّذ خط أنابيب البيانات وتشغيل التطبيق:

```bash
npm run fetch:data            # سحب 72 دواء من OpenFDA + توليد JSON/PDF + 4 مراجع سريرية
npm run verify:data           # التأكد من سلامة البيانات (>= 50 دواء سليم)
npm run ingest:data           # تقطيع وفهرسة كل الملفات في Vector DB + SQLite
npm run dev                   # تشغيل السيرفر (:3001) والواجهة (:5173) مع بعض
```

### التشغيل في كل مرة بعد كده

لو البيانات اتسحبت واترفعت بالفعل (وزي ما هو موجود حالياً في مجلد `data/`):

```bash
cd medrag-agentic-assistant
npm run dev
```

وبعدين افتح:

- **الواجهة:** `http://localhost:5173`
- **فحص الصحة (Health Check):** `http://localhost:3001/api/health` (تأكد إن `"status": "ok"`).

### تشغيل الاختبارات وبناء الإنتاج

```bash
npm run test                  # يشغّل 8 ملفات اختبار Vitest للسيرفر + بناء Vite للواجهة
npm run build                 # بناء ملفات الواجهة داخل client/dist
npm start                     # تشغيل السيرفر في وضع الإنتاج على بورت 3001
```

---

## 5. أسئلة المناقشة المتوقعة (Viva Q&A) + سكريبت تسجيل الفيديو

### أهم أسئلة الدكتور وإجاباتها المختصرة الذكية

1. **إزاي ناديت على الـ LLM؟**
   > "بنينا Factory في `server/llm.js` (`createChatModel`) بـ `temperature: 0` عشان الدقة الطبية، وبنمرره لدالة `createAgent` من LangChain عشان يشتغل في حلقة ReAct. الميزة إننا نقدر نبدّل بين Gemini و OpenAI و Groq و OpenRouter من `.env` من غير ما نعدّل كود الـ Agent."
2. **إزاي بنيت الـ RAG System؟**
   > "سحبنا 72 نشرة حقيقية من OpenFDA + 4 مراجع سريرية. فصلنا كل نشرة حسب أقسامها الطبية (`detectSections`) عشان الـ Chunk ميتخلطش فيه قسمين، وقطعناها لـ `1000` حرف بـ `200` overlap على حدود الكلمات. حولناها لـ Vectors بـ `bge-small-en-v1.5` (أو `llama-text-embed-v2` على Pinecone) وخزناها بـ ID ثابت `<sourceId>::<chunkIndex>`. عند السؤال بنحسب Cosine Similarity ونفلتر بـ `SCORE_THRESHOLD` عشان ميرجعش للـ LLM إلا أعلى 8 فقرات موثوقة."
3. **عملت إيه عشان الكونتكست ويندو متأثرش على الأداء؟**
   > "ركبنا Middleware (`wrapModelCall` في `server/contextManager.js`) يشتغل قبل **كل** استدعاء للموديل: بيضغط نتايج الأدوات القديمة لسطر واحد، بيعد التوكنز بـ `js-tiktoken` (`o200k_base`) مقابل ميزانية `MAX_CONTEXT_TOKENS - RESPONSE_TOKEN_RESERVE`، ولو المحادثة طولت بيلخص الأدوار القديمة في `Clinical Session Summary` ويحفظه في SQLite مع إبقاء آخر دورين طازة، وكحل أخير بيقص مخرجات الأداة الحالية من غير ما يمسح سؤال المستخدم."
4. **إزاي منعت الهلوسة وحققت الـ Source Attribution؟**
   > "عن طريق 4 طبقات: (1) `temperature: 0`، (2) `SCORE_THRESHOLD` لمنع النتائج الضعيفة، (3) System Prompt بيلزم الموديل يرد فقط من `<tool_evidence>` ويحط تاج `[S#]` آخر كل جملة طبية ويرفض الإجابة لو ملقاش دليل، (4) دالة `citedSources` بترجع المصادر المستشهد بيها فعلاً وبتظهر في كروت قابلة للضغط فيها القسم ورقم الـ Chunk والـ Score."
5. **إيه ميزة Agentic RAG بتاعك عن RAG عادي؟ وإيه هو ReAct؟**
   > "الـ Agent بيشتغل بنمط **ReAct (Reason → Act → Observe)**: بيفكر ويختار الأداة المناسبة؛ يرد فوراً على التحيات، أو يسأل SQLite عن الأدوية المتاحة، أو يبحث دلالياً بالمعنى، أو يكلم OpenFDA Live لو الدواء مش متخزن عندنا. ولو غيرنا قاعدة المعرفة في نص المحادثة، نظام `kb_version` بيحل مشكلة الـ Stale History ويجبر الـ Agent يدور تاني."
6. **يعني إيه MCP وهل مشروعك بيستخدمه؟**
   > "MCP هو Model Context Protocol — بروتوكول قياسي مفتوح بيربط أي AI Client بـ MCP Servers خارجية (Tools/Resources/Prompts) بدل كتابة كود ربط مخصص لكل منصة. في مشروعنا الحالي الأدوات الـ 3 مكتوبة كـ In-process LangChain Tools (`server/tools.js`) بـ Zod schemas عشان تتشارك `turnState` الخاص بأرقام المصادر `[S#]` في نفس الـ request، لكن نفس الوظائف في `vectorStore.js` و `openfda.js` جاهزة تتحول لـ MCP Server لو حبينا نربطها بـ Clients خارجيين."
