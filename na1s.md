# النواقص والفجوات مقارنةً بمتطلبات الدكتور (`beflow-exam.onrender.com`)

هذا الملف يحدد بدقة كل نقطة مطلوبة في موقع الامتحان ومقارنتها بالوضع الفعلي الحالي في المشروع:

---

## 1. نواقص حرجة للـ Demo العملي غداً (لازم تتظبط قبل المناقشة)

1. **الـ Knowledge Base على السيرفر المنشور (Render) فاضية (`v0`, `0 Docs`, `0 Chunks`, `0 vectors`)**
   - **الوضع الحالي:** محلياً على جهازك الداتا مفهرسة كاملة (`76` مستند و`6,641` chunk و`6,641` vector)، لكن على Render بتظهر `0` لأن ملفات `data/*.sqlite` مستثناة في `.gitignore` وRender لم يشغّل `npm run ingest:data` وقت البناء، وكود `server/index.js` لا يقوم بفهرسة تلقائية عند تشغيل السيرفر على قاعدة فارغة.
   - **التأثير:** الدكتور طالب **Demo حقيقي شغّال قدّامه**؛ لو فتحت رابط Vercel (`https://client-one-xi-42.vercel.app`) والداتا `0`، أي بحث في القاعدة المحلية هيرجع `NO_RESULTS`.
   - **الحل:** إما تعديل **Build Command** على Render ليشمل `npm --prefix server run ingest:data` (بما أن الـ 72 PDF و4 مراجع موجودين أصلاً في Git)، أو العرض محلياً من جهازك (`npm run dev` ← `http://localhost:5173`).

2. **LangSmith Tracing مقفول (`tracing off`)**
   - **الوضع الحالي:**
     - في `medrag-agentic-assistant/.env` المحلي (سطر 69): `LANGSMITH_TRACING=false` رغم وجود `LANGSMITH_API_KEY`.
     - وعلى Render: متغيرات LangSmith غير مفعلة في **Environment Variables**.
   - **التأثير:** في محور 06 (Observability)، لو الدكتور طلب يشوف **trace** فعلي في LangSmith أو في الـ Inspector، زر `Open trace` مش هيظهر طول ما التتبع مقفول.
   - **الحل:** تفعيل `LANGSMITH_TRACING=true` في `.env` المحلي وفي إعدادات Environment على Render مع `LANGSMITH_API_KEY` و`LANGSMITH_PROJECT`.

---

## 2. اختلافات تقنية في التنفيذ (مش أخطاء، بس لازم تعرفوا تردوا عليها صح)

3. **MCP (Model Context Protocol) غير مطبّق في الكود**
   - **الوضع الحالي:** الأدوات الثلاث في `medrag-agentic-assistant/server/tools.js` مكتوبة كـ **In-process LangChain Tools** (`tool(...)`) وليست MCP Server/Client (لا يوجد `@modelcontextprotocol/sdk` أو `@langchain/mcp-adapters`).
   - **التقييم في الموقع:** الدكتور كاتب *"يعني إيه MCP؟ ولو استخدمتوه — بيوصّل بإيه؟"*. يعني مش إجباري، لكن لازم ما تقولوش "استخدمنا MCP"؛ القول الصحيح هو: *"فاهمين MCP كـ standard protocol، لكن في مشروعنا اخترنا In-process LangChain Tools عشان مشاركة `turnState` الخاص بأرقام المصادر `[S#]` في نفس اللحظة، والـ services (`vectorStore` و`openfda`) جاهزة تتغلف في MCP Server لو حبينا نشاركها خارجياً."*

4. **LangGraph مستخدم عبر `createAgent` وليس كـ `StateGraph` يدوي**
   - **الوضع الحالي:** الكود في `medrag-agentic-assistant/server/agent.js` يستخدم `createAgent` من `langchain` + `SqliteSaver` من `@langchain/langgraph-checkpoint-sqlite` + `GraphRecursionError` (فهو فعلياً يشغّل LangGraph تحت الغطاء)، لكن مفيش كود يدوي لـ `new StateGraph(...)` و`addNode` و`addEdge` في الملف.
   - **ما يجب تجهيزه:** لو الدكتور سأل *"الـ nodes والـ edges والـ state بيقابلوا إيه؟"* تفتحوا `agent.js` + `contextManager.js` وتوضحوا إن `createAgent` بيبني graph من عقدة `model` (مغلفة بـ `wrapModelCall` middleware) وعقدة `tools` و`State` فيه `messages` محفوظة في `SqliteSaver`.

5. **Console Logs وقت الـ Runtime في Terminal محدودة**
   - **الوضع الحالي:** `server/index.js` يطبع startup logs فقط، و`server/app.js` يطبع الأخطاء، و`contextManager.js` يطبع تحذير فقط لو فشل تلخيص الـ LLM. لكن مفيش `console.log` تفصيلي لكل طلب شات أو tool call في الـ terminal أثناء التشغيل (لأن الـ Telemetry كلها متجمعة وترجع JSON للـ `InspectorPanel` في الواجهة ولـ LangSmith).
   - **الحل:** عند سؤال الدكتور *"ورّيني logs أو traces في البيئة الحالية"*، نعرض له:
     1) **Observability & RAG Inspector** في الواجهة (الـ ReAct steps + التوكنز + التكلفة + Context Window).
     2) رابط **LangSmith Trace** الحي (بعد تفعيله).
     3) **Terminal logs** الخاصة ببدء السيرفر (`KB version`, `VectorDB ready`, `LangSmith: on`).
     *(اختيارياً: لو حابين سطر `console.log` في الـ terminal عند كل chat turn، يمكن إضافته بسهولة في `routes/chat.js`).*

---

## 3. متطلبات تنظيمية وتوثيقية ناقصة ليوم المناقشة (من صفحة الموقع و`/register`)

6. **التحضير النظري غير الموجود في الكود:**
   - **AI Pyramid** (شرح الطبقات الأربع من المحاضرة).
   - **الفرق بين RAG و Fine-tuning** ودور **Training Data**.
   - **صياغة Business Model واضح:** المشروع كود تقني بدون نظام دفع/اشتراكات، فالفريق لازم يتفق على وصف موحد للـ Business Model لو اتسأل فيه (مثلاً اشتراك B2B للصيدليات والعيادات مع تتبع تكلفة التوكنز).

7. **التسجيل على `/register` وإرفاق الإثباتات قبل الامتحان:**
   - تسجيل بيانات الفريق بالعربي والإنجليزي لكل عضو.
   - كتابة اسم ووصف المشروع الأول (بشكل مركز يوضح المشكلة والمستخدم والتقنيات).
   - إرفاق **لينكات الإثباتات** (GitHub repo + Demo شغّال بعد إصلاح Render أو فيديو demo) + **حتى 3 screenshots** (يُفضّل أخذها بعد تفعيل LangSmith وظهور الـ 76 مستند في Knowledge Base).
   - **طباعة ورقة التسجيل PDF** لإحضارها في المناقشة.
