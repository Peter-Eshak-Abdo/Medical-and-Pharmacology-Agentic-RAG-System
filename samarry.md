# الملخص الشامل لمشروع MedRAG Agentic Assistant (بالعربي المصري)

## 1. إيه هو المشروع ده؟ وفكرته إيه؟
**MedRAG Agentic Assistant** هو تطبيق ويب ذكي متخصص في **الصيدلة السريرية (Clinical Pharmacology)**، مبني بمعمارية **Agentic RAG (Retrieval-Augmented Generation)**.

### المشكلة اللي بيحلها:
الأطباء، الصيادلة، وطلبة الطب والصيدلة بيحتاجوا إجابات سريعة **وموثوقة** عن الأدوية (الاستخدامات، الجرعات، موانع الاستعمال، التحذيرات الخطيرة Boxed Warnings، التفاعلات الدوائية، وتعديلات الجرعة لمرضى الكلى والكبد).
- **الـ Chatbot العادي (زي ChatGPT لوحده):** ممكن يهبد/يهلوس جرعات غلط ومش بيوثق مصادره من نشرات رسمية.
- **الـ Classic RAG العادي:** بيعمل بحث واحد ثابت في قاعدة البيانات ويرد، وميقدرش يفكر أو يستخدم أدوات تانية لو المعلومة ناقصة.
- **الحل هنا (Agentic RAG):** بنعمل **Agent ذكي بنظام ReAct** بيقرأ السؤال، ويفكر ويقرر بنفسه:
  1. يبحث في قاعدة المعرفة المحلية (Pinecone) المبنية من **نشرات FDA الحقيقية (OpenFDA)** ومراجع طبية معتمدة.
  2. أو يعرض قايمة الأدوية الموجودة في السيستم.
  3. أو لو الدواء مش موجود محلياً، يكلم **OpenFDA API مباشرة (Live)** ويجيب النشرة الرسمية في لحظتها.
  4. ويوثق **كل جملة طبية** برقم المصدر `[S1]`, `[S2]`، ولو ملقاش دليل واضح **بيرفض الإجابة** بدل ما يألّف من ذاكرته.

> المشروع متصمم على نفس الخط الهندسي لفيديو *"How to Build an AI Agent from Scratch"* (Node.js + Express + LangChain + Pinecone `llama-text-embed-v2` + React + LangSmith)، ومُوسَّع للمجال الطبي بإضافات متقدمة زي: حماية نافذة السياق، الذاكرة الدائمة في SQLite، حل مشكلة الـ Stale History، ولوحة مراقبة حية جوه التطبيق.

---

## 2. التقنيات والأدوات المستخدمة (Tech Stack)

| الجزء | التقنية / المكتبة | الدور في المشروع |
|---|---|---|
| **البيئة واللغة** | Node.js (>=22), JavaScript (ESM) | تشغيل السيرفر والسكريبتات بدون Build TypeScript |
| **السيرفر والـ API** | Express 5, Zod, Multer, Express-Rate-Limit, CORS | بناء REST API، التحقق من المدخلات، رفع الملفات، وحماية من الضغط الزائد |
| **الـ Agent والـ AI** | LangChain v1 (`createAgent`), LangGraph | بناء حلقة ReAct، إدارة الأدوات، وحفظ حالة المحادثات |
| **الـ LLMs المدعومة** | OpenAI (`gpt-4o-mini`), Gemini (`gemini-3.5-flash-lite`), Groq (`llama-3.3-70b-versatile`), OpenRouter | "عقل" الـ Agent؛ كلها شغالة بـ `temperature: 0` عشان الإجابات تكون دقيقة وثابتة |
| **الـ Embeddings** | محلي (`Xenova/bge-small-en-v1.5`, 384-d) أو Pinecone Inference (`llama-text-embed-v2`, 1024-d) أو OpenAI / Gemini | تحويل النصوص والأسئلة لمتجهات (Vectors) للبحث بالمعنى |
| **قاعدة المتجهات** | SQLite محلي (`data/vectors.sqlite`) أو Pinecone Serverless (`cosine`) | تخزين الـ Chunks والبحث عن أقرب نتائج دلالياً (`VECTOR_STORE_BACKEND=local` أو `pinecone`) |
| **قاعدة البيانات المحلية** | SQLite (`better-sqlite3` v13) | حفظ سجل المصادر، الـ Chunks، الجلسات، الرسائل، ونسخة قاعدة المعرفة (`kb_version`)، وكمان Checkpoints بتاعة LangGraph |
| **حساب التوكنز** | `js-tiktoken` (`o200k_base`) | حساب عدد التوكنز محلياً قبل إرسالها للموديل لحماية الـ Context Window |
| **معالجة الملفات** | `pdf-parse` v2, `pdfkit`, `csv-parse` | قراءة ملفات PDF/CSV/JSON/TXT، وتوليد ملفات PDF منظمة لنشرات الأدوية |
| **الواجهة الأمامية** | React 19, Vite 8, Tailwind CSS v4, `lucide-react`, `react-markdown`, `remark-gfm` | واجهة طبية داكنة، تدعم الجداول والماركداون والعربي (`dir="auto"`) |
| **المراقبة والاختبار** | LangSmith, Vitest, Supertest | تتبع خطوات الـ Agent، واختبار كل الوحدات والـ API |

---

## 3. هيكل المجلدات والملفات (Project Layout)

كل الكود جوه مجلد `medrag-agentic-assistant/`:

### أ) الجذر والإعدادات:
- `.env.example` و `.env`: متغيرات البيئة والمفاتيح السرية.
- `package.json`: السكريبتات الرئيسية (`install:all`, `fetch:data`, `verify:data`, `ingest:data`, `dev`, `test`, `build`, `start`) باستخدام `concurrently`.
- `docs/`: 6 ملفات توثيق شاملة (`01_PRD`, `02_SYSTEM_ARCHITECTURE`, `03_REAL_DATA_PIPELINE`, `04_API_AND_TOOLS_SPEC`, `05_CONCEPTS_AND_VIVA_GUIDE`, `06_IMPLEMENTATION_PLAN`).

### ب) السيرفر (`server/`):
- `index.js`: نقطة البداية — يفتح SQLite، يفحص Pinecone، يجهز الخدمات، ويشغل Express على بورت `3001`.
- `app.js`: مصنع تطبيق Express (`createApp`)، فيه CORS، JSON parser، Rate Limiting، الراوترات، ومعالج الأخطاء الموحد.
- `config.js`: **المكان الوحيد** اللي بيقرأ `process.env` ويتحقق منه بـ Zod ويرجع كائن `config` مجمد (`Object.freeze`).
- `db.js`: تعريف جداول SQLite (في `data/medrag.sqlite` بوضع WAL) وكل دوال التعامل معاها (Transactions، مصادر، جلسات، رسائل، `kb_version`).
- `llm.js`: مصنع الـ Chat Model (يبدّل بين OpenAI/Gemini/Groq/OpenRouter) + جدول الأسعار (`PRICING`) وحساب التكلفة بالدولار.
- `embeddings.js`: مصنع الـ Embeddings وفيه كلاس `PineconeInferenceEmbeddings` المخصوص.
- `vectorStore.js`: إدارة Pinecone (فحص الـ Index والتأكد إن الأبعاد متطابقة، إنشاء تلقائي، رفع في دفعات 96، بحث Cosine بـ `scoreThreshold`، وحذف بالـ IDs).
- `ingestion.js`: قراءة الملفات (PDF/TXT/JSON/CSV)، اكتشاف الأقسام، التقطيع (`1000/200`)، التنسيق، والرفع المتكامل في Pinecone + SQLite.
- `openfda.js`: عميل OpenFDA API — بناء الاستعلامات، تقييم واختيار أفضل نشرة دواء، تنظيف النصوص، Throttling (<= 4 طلبات/ثانية) وإعادة المحاولة (Retry).
- `drugCatalog.js`: كتالوج فيه **72 دواء حقيقي** متقسمين على 9 فئات علاجية.
- `monographPdf.js`: توليد ملفات PDF احترافية من نشرات OpenFDA باستخدام `pdfkit`.
- `clinicalReferences.js`: توليد 4 مراجع سريرية (منها دليل تعديل جرعات الكلى والكبد المتجمع حرفياً من النشرات).
- `tokenCounter.js`: دوال عد التوكنز للرسائل والنصوص بـ `js-tiktoken`.
- `contextManager.js`: قلب حماية نافذة السياق وحل مشكلة الـ Stale History (هيتشرح بالتفصيل تحت).
- `prompts.js`: الـ System Prompt الصارم، برومبت التلخيص، وإخلاء المسؤولية الطبية.
- `tools.js`: الأدوات الـ 3 بتاعة الـ Agent متعرفة بـ Zod schemas.
- `agent.js`: تجميع `createAgent`، تشغيل الدورة `runAgentTurn`، استخراج خطوات ReAct، وتجميع التوكنز والتكلفة والـ Telemetry.
- `telemetry.js`: `TelemetryCallbackHandler` لحساب زمن كل خطوة (Latency) وربط روابط LangSmith.
- `errors.js`: كلاس `AppError` وأكواد الأخطاء القياسية.
- `routes/`: `health.js`, `ingest.js`, `sources.js`, `chat.js`, `sessions.js`.
- `scripts/`: `fetchRealMedicalData.js`, `ingestRealData.js`, `verifyData.js`.
- `tests/`: 7 ملفات اختبار تغطي كل أجزاء السيرفر.

### ج) الواجهة (`client/src/`):
- `App.jsx`: الحالة العامة (الجلسات، قاعدة المعرفة، الرسائل، الحالة الصحية، التنبيهات).
- `api.js`: غلاف لكل استدعاءات `/api/*`.
- `components/Sidebar.jsx`: القائمة الجانبية (الجلسات + زر استشارة جديدة + لوحة قاعدة المعرفة).
- `components/SessionList.jsx`: قائمة الاستشارات المحفوظة مع إمكانية الحذف.
- `components/KnowledgeBasePanel.jsx`: عرض المستندات المرفوعة مقسمة بالفئات، عدد الـ Chunks، وحذف مصدر.
- `components/FileUploader.jsx`: رفع ملفات Drag-and-Drop (PDF, TXT, JSON, CSV).
- `components/OpenFdaQuickAdd.jsx`: خانة لجلب وإضافة أي دواء من OpenFDA بضغطة زر.
- `components/ChatWorkspace.jsx`: منطقة الشات الرئيسية والكتابة.
- `components/MessageBubble.jsx`: عرض الرسائل بالماركداون والجداول ودعم الضغط على أرقام المصادر `[S1]` ودعم اتجاه النص العربي `dir="auto"`.
- `components/SourceCards.jsx`: كروت المصادر القابلة للفتح أسفل كل إجابة (توضح اسم الملف، القسم، رقم الـ Chunk، نسبة التشابه Score، والمعاينة).
- `components/SuggestedQueries.jsx`: أسئلة جاهزة مقترحة (بالإنجليزي والعربي) لبداية سريعة.
- `components/InspectorPanel.jsx`: اللوحة اليمين للمراقبة الحية (خطوات ReAct، التوكنز، شريط امتلاء الـ Context Window، التكلفة، الزمن، حالة LangSmith).

### د) البيانات (`data/`):
- `medical_json/`: 72 ملف JSON لنشرات الأدوية المسحوبة من OpenFDA.
- `medical_pdfs/`: 72 ملف PDF مصممة بشكل موحد (`== Section ==`).
- `clinical_references/`: 4 ملفات مراجع سريرية (بصيغتي TXT و PDF).
- `fetch_report.json`: تقرير آخر عملية سحب من OpenFDA.
- `uploads/`: نسخ من الملفات اللي المستخدم رفعها من الواجهة.
- `medrag.sqlite` و `vectors.sqlite` و `checkpoints.sqlite`: قواعد بيانات التشغيل.

---

## 4. خط أنابيب البيانات الحقيقية (Real Data Pipeline)

**القاعدة الذهبية في المشروع:** مفيش أي بيانات مألّفة أو Mock أو Dummy نهائياً. كل كلمة طبية مصدرها OpenFDA أو المراجع السريرية الموثقة.

### الخطوة 1: سحب البيانات (`npm run fetch:data`)
السكريبت بيلف على الـ 72 دواء في `drugCatalog.js` (تغطي: القلب، السكر، المضادات الحيوية، المسكنات، الجهاز التنفسي، الجهاز العصبي، الجهاز الهضمي، مسيلات الدم، والغدد الصماء):
1. بيبعت بحث على `https://api.fda.gov/drug/label.json` لروشتات الأدوية (`HUMAN PRESCRIPTION DRUG`)، ولو ملقاش بيبحث بدون قيد (عشان الأدوية الـ OTC زي Cetirizine).
2. بيقارن المرشحين بنظام نقاط: `+50` لو المادة الفعالة مطابقة تماماً، `+5` لكل قسم طبي موجود، `+3` لو فيه `boxed_warning`، والأحدث تاريخاً (`effective_time`).
3. بينظف النص ويحول الحروف اللي مش مدعومة في خط Helvetica في PDFkit (زي `≥` لـ `>=`) بدون أي تغيير في المعنى الطبي.
4. بيكتب JSON + PDF لكل دواء + 4 مراجع سريرية:
   - `who-essential-medicines-overview`
   - `hypertension-clinical-summary`
   - `type2-diabetes-clinical-summary`
   - `renal-hepatic-dosing-safety-guide` (بيستخرج الجمل الحرفية المتعلقة بالكلى والكبد من كل الأدوية المسحوبة).
5. بيشترط نجاح **50 دواء على الأقل** عشان يعتبر العملية ناجحة.

### الخطوة 2: التحقق من البيانات (`npm run verify:data`)
يتأكد إن كل ملف JSON فيه على الأقل 3 أقسام طبية صالحة، وإن كل ملف PDF سليم (يبدأ بـ `%PDF`، حجمه > 2KB، وفيه >= 1000 حرف ويحتوي على اسم الدواء).

### الخطوة 3: التقطيع والرفع (`npm run ingest:data`)
1. **قراءة الملف واكتشاف الأقسام (`detectSections`):**
   - بيفصل كل قسم لوحده (`Boxed Warning`, `Indications and Usage`, `Contraindications`...) عشان الـ Chunk الواحد **عمره ما يخلط قسمين ببعض**، وبكده الاستشهاد يكون دقيق على مستوى القسم.
2. **التقطيع (`chunkSections`):**
   - `CHUNK_SIZE = 1000` حرف، `CHUNK_OVERLAP = 200` حرف.
   - التقطيع بيتم على حدود الكلمات (`separators: [" ", ""]`) لأن LangChain لو قطع على جمل أطول من 200 حرف الـ Overlap بيضيع!
   - كل Chunk بيتحط في أوله سطر تعريفي: `[Metformin — Contraindications]` لتحسين جودة البحث.
3. **الـ Embeddings (`PineconeInferenceEmbeddings`):**
   - الكلاس ده مكتوب مخصوص في `server/embeddings.js` لأن كلاس مكتبة `@langchain/pinecone` فيه مشكلة إنه بيعدل `params.inputType` بشكل دائم لـ `query`، فكان هيبوظ رفع المستندات بعد أول سؤال. الكلاس بتاعنا بيبعت `inputType: "passage"` عند رفع المستندات، و `inputType: "query"` عند بحث المستخدم (Asymmetric Retrieval).
4. **الرفع لـ Pinecone و SQLite:**
   - الرفع بيتم في دفعات أقصاها **96** Chunk (`INGEST_BATCH_SIZE=96` — الحد الأقصى لـ Pinecone Inference).
   - كل Vector له ID ثابت: `<sourceId>::<chunkIndex>` (مثلاً `metformin::12`)، فلو رفعت نفس الملف تاني بيمسح القديم ويعوضه بدون أي تكرار (Idempotent).
   - بعد الرفع، بيخزن تفاصيل المصدر والـ Chunks في SQLite وبيرفع رقم `kb_version` بمقدار `1`.

---

## 5. إزاي الـ ReAct Agent والأدوات بيشتغلوا؟

لما تبعت رسالة على `POST /api/chat`:
1. بيتنشئ `Agent` باستخدام `createAgent` من LangChain مع 3 أدوات محددة بـ Zod:
   - **`search_medical_knowledge_base`**:
     - بيبحث في Pinecone (`TOP_K=8`, `SCORE_THRESHOLD=0.35`).
     - بيقبل فلاتر اختيارية: `drugName`, `category`, `section`.
     - لو بحثت باسم دواء معين ومالقاش، بيعيد البحث مرة واحدة بدون فلتر الدواء عشان لو المعلومة موجودة جوه دليل عام (زي دليل الكلى أو السكر).
     - لو السؤال بالعربي، الـ System Prompt بيجبر الـ Agent يترجم جملة البحث للإنجليزي الأول لأن نشرات FDA بالإنجليزي.
   - **`list_ingested_medical_sources`**:
     - بيقرأ من SQLite مباشرة عشان يرد على أسئلة زي "إيه الأدوية المتاحة عندك؟".
   - **`lookup_live_openfda_drug`**:
     - بيستخدمها **بس** لو البحث في قاعدة المعرفة المحلية مرجعش نتيجة (`NO_RESULTS`) أو النتايج مش كافية.
     - بيجيب النشرة حية من OpenFDA API وبيعلّمها بـ `[Live OpenFDA API]` وبيقترح على المستخدم يضيفها لقاعدة المعرفة.
2. **حلقة التفكير (ReAct Loop):**
   - الـ Agent بيلف في دايرة: **تفكير (Thought) ← استدعاء أداة (Tool Call) ← ملاحظة النتيجة (Observation)**، لحد ما يجمع الأدلة الكافية ويكتب الإجابة النهائية، بحد أقصى **6 دورات (`AGENT_MAX_ITERATIONS=6`)**.
   - لو السؤال مجرد تحية ("أهلاً" / "hi") أو سؤال عن البرنامج نفسه، الـ Agent بيرد مباشرة من غير ما يستخدم أدوات.
3. **تنسيق المصادر (`[S#]`):**
   - كل Chunk بيرجع من الأداة بيتغلف في `<tool_evidence>` ويتعطى رقم تسلسلي `[S1]`, `[S2]`...
   - الإجابة النهائية بترجع فيها المصادر **المستشهد بيها فعلاً فقط** (`citedSources`) عشان المستخدم ميشوفش مصادر ملهاش لازمة.

---

## 6. حماية نافذة السياق وحل مشكلة الـ Stale History (`contextManager.js`)

دي واحدة من أهم الميزات الهندسية في المشروع، وشغالة كـ **Middleware (`wrapModelCall`)** يعني بتتنفذ **قبل كل استدعاء للـ LLM** جوه حلقة ReAct (مش بس في أول الرسالة):

1. **ضغط مخرجات الأدوات القديمة (Tool Output Compression):**
   - نتايج البحث بتاعة الأدوار اللي فاتت في المحادثة بتكون طويلة جداً وواخدة توكنز كتير، فالميدلوير بيختصرها لملخص سطر واحد مع الاحتفاظ برموز الاستشهاد `[S#]` وأسماء الأقسام.
2. **حل مشكلة الـ Stale History (التاريخ القديم المضلل):**
   - **المشكلة:** تخيل المستخدم سأل عن دواء مش موجود في القاعدة، فالـ Agent رد "مش موجود". بعدها المستخدم رفع الدواء في القاعدة، وسأل نفس السؤال تاني في نفس الشات. الـ LLM ممكن يشوف رده القديم "مش موجود" في الهيستوري ويكرره من غير ما يدور تاني!
   - **الحل:** كل رسالة مستخدم بتتسجل ومعاها رقم `kb_version` وقتها. لو الميدلوير لقى إن `kb_version` الحالي أكبر من `kb_version` وقت الجلسة:
     - بيستبدل ردود "مش موجود" القديمة في السياق بملاحظة `[Superseded — KB updated]`.
     - بيحقن رسالة تحديث في الـ System Prompt: `KNOWLEDGE BASE UPDATE` بالنسخة الجديدة وعدد المستندات.
     - بيلزم الـ Agent يبحث في قاعدة المعرفة من جديد قبل ما يرد.
3. **حساب الميزانية والتلخيص التلقائي:**
   - الميزانية المتاحة = `MAX_CONTEXT_TOKENS` (12,000) - `RESPONSE_TOKEN_RESERVE` (2,000) = **10,000 توكن**.
   - لو المحادثة عدت الميزانية، بياخد أقدم الأدوار (بيسيب آخر دورين `KEEP_RECENT_TURNS=2`) ويلخصهم في **Clinical Session Summary** (باستخدام الـ LLM أو بطريقة `extractive` كبديل لو فشل) ويحفظ الملخص في SQLite عشان ميضيعش مع الوقت.
4. **القص الاضطراري كحل أخير:**
   - لو لسه السياق كبير، بيحذف أقدم أدوار أو يقص نتايج أدوات ضخمة، لكن **مستحيل** يحذف سؤال المستخدم الحالي أو يحذف Call لـ Tool بدون النتيجة بتاعتها.

---

## 7. الذاكرة الدائمة وقواعد البيانات (`SQLite`)

المشروع بيستخدم ملفين SQLite في مجلد `data/`:
1. **`data/medrag.sqlite`** (فيها 5 جداول):
   - `sources`: بيانات كل مصدر (الاسم، النوع، المصدر `openfda/reference/upload`، اسم الدواء، الفئة، عدد الـ Chunks، SHA-256، الميتاداتا).
   - `chunks`: ربط كل Chunk برقم الفيكتور في Pinecone (`<sourceId>::<chunkIndex>`).
   - `sessions`: جلسات المحادثة (الـ UUID، العنوان، الملخص، إجمالي التوكنز والتكلفة، `last_kb_version`).
   - `messages`: سجل كل رسالة ومعاها المصادر والـ Telemetry وخطوات ReAct المحفوظة كـ JSON.
   - `kb_meta`: تخزين `kb_version`.
2. **`data/checkpoints.sqlite`**:
   - بيديرها `SqliteSaver` من LangGraph عشان حالة المحادثة (State) تفضل محفوظة حتى لو قفلت السيرفر وشغلته تاني. (ولو غيرت `MEMORY_BACKEND=memory` في `.env` هيشتغل في الرامات بس زي الفيديو المرجعي).

---

## 8. نقاط الـ API والحماية (`REST API`)

السيرفر شغال على `http://localhost:3001/api` (والواجهة في التطوير بتعمل Proxy من `5173` لـ `3001`):

- `GET /api/health`: بيرجع `200` دايماً، وبيوضح حالة الـ LLM، الـ Embeddings، مطابقة أبعاد Pinecone وعدد المتجهات، SQLite، LangSmith، ونسخة قاعدة المعرفة (`ok` أو `degraded`).
- `POST /api/chat`: بياخد `{ sessionId?, message }` ويرجع `{ sessionId, title, answer, sources, reactSteps, telemetry }`.
- `POST /api/ingest`: رفع ملفات (`multipart/form-data`، لحد 10 ملفات × 20MB، بصيغ PDF/TXT/JSON/CSV).
- `POST /api/ingest/openfda`: بياخد `{ drugName, category? }` ويجيب النشرة من OpenFDA ويعملها PDF ويرفعها لـ Pinecone فوراً.
- `GET /api/sources` و `DELETE /api/sources/:id`: عرض المصادر أو حذف مصدر (يمسح من Pinecone و SQLite ويزود `kb_version`).
- `GET /api/sessions`, `GET /api/sessions/:id`, `DELETE /api/sessions/:id`: إدارة جلسات المحادثة ومسحها من SQLite ومن LangGraph checkpoints.

### الحماية ووضع التشغيل المتدهور (Degraded Mode):
- **Rate Limiting:** 300 طلب كل 15 دقيقة عموماً، 30 طلب/دقيقة للشات، 10 طلبات/دقيقة للرفع.
- **Validation & Errors:** كل المدخلات بتتراجع بـ Zod وأي خطأ بيرجع بشكل موحد `{ error: { code, message, details } }`.
- **Degraded Mode:** لو نسيت تحط مفتاح الـ LLM أو Pinecone، السيرفر **مش بيقع**؛ بيفتح عادي ويقولك في `/api/health` إيه المفتاح الناقص، ولو حاولت تبعت شات بيرجع `503 SERVICE_NOT_CONFIGURED`.

---

## 9. الضوابط الطبية والأمان (Medical Safety & Guardrails)

1. **الأدلة فقط (Evidence-Only):** ممنوع على الـ Agent يذكر جرعة أو تحذير أو تفاعل دوائي مش موجود في نتيجة أداة.
2. **التحذيرات الصندوقية أولاً (Boxed Warnings):** لو المصدر فيه Boxed Warning متعلق بالسؤال لازم يتعرض في الأول.
3. **الرفض الصريح:** لو مفيش Chunk عدى `SCORE_THRESHOLD` (0.35) و OpenFDA ملقاش نشرة، لازم يعتذر بوضوح إنه ملقاش دليل.
4. **دعم العربية:** الأسئلة بالعربي بتترد بالعربي مع الإبقاء على اسم الدواء العلمي بالإنجليزي جنبه (عشان الدقة الطبية)، والبحث في القاعدة بيتم بالإنجليزي.
5. **إخلاء المسؤولية الطبية:** كل إجابة سريرية بتنتهي بتنبيه إن المعلومات للتعليم ودعم القرار ومش بديل عن الطبيب المعالج.
6. **الحماية من Prompt Injection:** مخرجات الأدوات بتتحط جوه تاج `<tool_evidence>` والنظام متبرمج إن أي أوامر مكتوبة جوه المستندات هي "بيانات" مش "تعليمات".

---

## 10. المراقبة وحساب التكلفة (Observability & Cost Tracking)

- **لوحة الـ Inspector جوه الواجهة:** بتعرض لكل رد:
  - خطوات التفكير ReAct خطوة بخطوة (Thought / Tool Call / Tool Result / Final) بالزمن (ms).
  - عدد الـ Input Tokens و Output Tokens والتكلفة الفعلية بالدولار (`costUsd`).
  - شريط استهلاك نافذة السياق (`usedTokens / maxTokens` ونسبة مئوية)، وعدد الأدوار الملخصة والمضغوطة.
  - زر مباشر يفتح الـ Trace في **LangSmith** لو مفعل، وحالة الـ `kb_version`.

---

## 11. الاختبارات (Test Suite)

تشغيل `npm run test` بيشغل 7 ملفات اختبارات في `server/tests/` عبر Vitest + يتأكد من بناء الواجهة (`vite build`) بدون أي أخطاء:
1. `chunking.test.js`: بيتأكد إن الـ Chunks <= 1000 حرف وإن الـ Overlap ~200 حرف فعلياً.
2. `loaders.test.js`: اختبار قراءة ملفات PDF و TXT و JSON و CSV الحقيقية من مجلد `data/`.
3. `contextManager.test.js`: اختبار الميزانية، ضغط الأدوات القديمة، التلخيص، عدم حذف السؤال الحالي، واختبار سيناريو الـ Stale History Fix.
4. `db.test.js`: اختبار حفظ المصادر والجلسات والرسائل واستعادة الذاكرة عبر `SqliteSaver` بعد إعادة تشغيل القاعدة.
5. `openfda.test.js`: اختبار بناء استعلامات OpenFDA وتطبيع البيانات (وبيشغل اختبار حي لو الإنترنت واصل لـ `api.fda.gov`).
6. `pdf.test.js`: اختبار توليد الـ PDF والتأكد إنه سليم وقابل للاستخراج.
7. `api.test.js`: اختبار كل نقاط الـ API، التحقق بـ Zod، أكواد الأخطاء، الـ Rate Limiting، والـ Degraded Mode.

---

## 12. أسئلة سريعة مهمة (لو هتعمل عرض أو مناقشة Viva)

- **ليه عملنا Chunking أصلاً؟** لأن موديل الـ Embedding له حد أقصى، وكمان لو حطيت نشرة كاملة في Vector واحد المعنى بيتشتت والبحث بيبوظ. التقطيع بيدي دقة عالية واستشهاد محدد بالقسم.
- **ليه Overlap 200 حرف؟** عشان لو جملة مهمة (زي تحذير جرعة الكلى) جت على آخر الـ Chunk متتقطعش نصين وتضيع من البحث.
- **ليه Cosine Similarity و Threshold 0.35؟** الـ Cosine بيقيس اتجاه المعنى بغض النظر عن طول النص، وعتبة `0.35` بتمنع النتائج الضعيفة إنها توصل للـ LLM فتقلل الهلوسة وتوفر توكنز.
- **ليه Agentic RAG مش RAG عادي؟** لأن الأسئلة بتختلف: سؤال محتاج بحث في القاعدة، سؤال محتاج عرض الأدوية الموجودة، سؤال محتاج Live OpenFDA، وسؤال مجرد سلام مش محتاج بحث أصلاً.
