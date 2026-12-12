# المرحلة الأولى: المناقشة بتمشي إزاي (How it runs) — من جهة مشروع MedRAG

القاعدة الأساسية عند الدكتور: **"مش حفظ. أنا بسأل عن القرار، وإنت بتوريني مكانه في الكود."**

---

## الخطوة 1: التقييم بالفريق (قائمة الأفراد والمشروع)
- **المطلوب في الموقع:** التقييم بالفريق، وكل فريق له مشروعه وقائمة أفراده.
- **في مشروعنا:**
  - المشروع هو **MedRAG Agentic Assistant** (مساعد سريري دوائي يعتمد على Agentic RAG + ReAct Loop + نشرات OpenFDA الحقيقية).
  - كل فرد في الفريق لازم يكون فاهم جزءه وقادر يفتح ملفاته في الكود ويشرح سبب كل اختيار تقني فيه (راجع توزيع الأدوار في [pre.md](pre.md)).
  - التسجيل على `https://beflow-exam.onrender.com/register` بيحدد رقم الدور وبيطلع ورقة PDF تُطبع وتُحضر يوم المناقشة.

---

## الخطوة 2: عرض Demo حقيقي شغّال قدّام الدكتور (مش شرائح)
- **المطلوب في الموقع:** كل فريق يعرض مشروعه شغّال قدّامه (Demo حيّ).
- **في مشروعنا:**
  1. نفتح التطبيق شغّالاً (إما محلياً `http://localhost:5173` مع `npm run dev` حيث توجد **76** وثيقة و**6,641** chunk و**6,641** vector مفهرسة بالفعل، أو على رابط Vercel/Render بعد التأكد من تشغيل الفهرسة وLangSmith عليه).
  2. نُظهر الواجهة الفعلية:
     - الشريط الجانبي الأيسر: **Knowledge Base** (`72` نشرة FDA + `4` مراجع سريرية) + قائمة الجلسات المحفوظة في SQLite + رفع الملفات و**Fetch & Ingest Real OpenFDA Drug**.
     - منطقة الشات: إرسال سؤال حقيقي وظهور الإجابة الموثّقة بتاجات `[S1]`، `[S2]` القابلة للضغط وكروت المصادر.
     - اللوحة اليمنى (**Observability & RAG Inspector**): عرض خطوات **ReAct Trace**، التوكنز، التكلفة، شريط امتلاء **Context Window**، حالة `kb_version`، ورابط **LangSmith Trace** و**System Health**.

---

## الخطوة 3: شرح القرارات التقنية ("ليه اخترتوا كل حاجة، مش بس إنها موجودة")
كل قرار في مشروعنا لازم يتشرح بالسبب الهندسي والطبي بتاعه:
1. **ليه استخدمنا RAG مع Agentic ReAct بدل LLM لوحده أو Classic RAG؟**
   - الـ LLM لوحده معلوماته واقفة عند بيانات التدريب وممكن يهلوس جرعات غلط.
   - الـ Classic RAG بيبحث في كل رسالة حتى التحيات، وبيقف لو الدواء مش في القاعدة؛ أما **Agentic RAG** عندنا فبيقرر بنفسه: يرد مباشرة على التحية، أو يبحث دلالياً، أو يسرد المصادر، أو يسحب النشرة حياً من OpenFDA API.
2. **ليه `temperature: 0`؟**
   - لأن ده مجال طبي/صيدلي: محتاجين إجابات حتمية ومبنية على النص المرجعي فقط بدون إبداع أو تخمين.
3. **ليه قسّمنا النصوص بالـ Section أولاً ثم `CHUNK_SIZE=1000` و`CHUNK_OVERLAP=200` على حدود الكلمات (`separators: [' ', '']`)؟**
   - فصل الأقسام في `detectSections` بيمنع اختلاط قسم خطير زي `Contraindications` مع `Adverse Reactions` في نفس الـ Chunk.
   - التقسيم على الكلمات بيضمن بقاء الـ `200` حرف overlap فعلاً (عكس التقسيم على الجمل لو الجملة طويلة).
4. **ليه فلترنا بـ `SCORE_THRESHOLD` (`0.55` محلياً / `0.35` مع Pinecone) وحددنا `TOP_K=8`؟**
   - لمنع المقاطع الضعيفة في المعنى من الوصول للـ LLM، فبنقلل الهلوسة ونوفّر Context Window والتكلفة.
5. **ليه بنينا Context Protection Middleware (`wrapModelCall`) + حل الـ Stale History؟**
   - لحماية الـ `MAX_CONTEXT_TOKENS=12000` (ميزانية `10,000` بعد حجز `2,000` للرد) عبر ضغط مخرجات الأدوات القديمة، وتلخيص الأدوار القديمة في `Clinical Session Summary`، وتحديث `kb_version` عشان لو اتضاف دواء جديد في نص الشات الـ Agent ما يكررش إجابة قديمة بـ "غير موجود".
6. **ليه استخدمنا SQLite + `SqliteSaver` بجانب Vector DB؟**
   - الـ Vector DB للبحث الدلالي بالمعنى، بينما `medrag.sqlite` بتحفظ بيانات المصادر والجلسات والتلخيص و`kb_version`، و`checkpoints.sqlite` (`SqliteSaver`) بتحفظ حالة LangGraph لكل `thread_id` حتى بعد إعادة تشغيل السيرفر.

---

## الخطوة 4: الإشارة لمكان القرار في الكود ("لو مفيش كود، القرار مش محسوب")
جدول ربط مباشر بين كل قرار وملفه/دالته في المشروع لفتحه فوراً أمام الدكتور:

| القرار | مكانه في الكود |
|---|---|
| تشغيل الموديل (`temperature: 0`) وتبديل المزودين وحساب السعر | `medrag-agentic-assistant/server/llm.js` (`createChatModel`, `PRICING`, `estimateCostUsd`) |
| تجميع الـ Agent وحلقة ReAct وحد الدورات `recursionLimit` | `medrag-agentic-assistant/server/agent.js` (`runAgentTurn`, `createAgent`, `createCheckpointer`) |
| تعريف الأدوات الـ 3 بـ Zod وتوليد `[S#]` | `medrag-agentic-assistant/server/tools.js` (`createTools`, `searchSchema`, `listSchema`, `liveSchema`) |
| فصل الأقسام والتقطيع `1000/200` وبناء المستندات | `medrag-agentic-assistant/server/ingestion.js` (`detectSections`, `createSplitter`, `ingestBuffer`) |
| تحويل النص لـ Vectors والبحث الدلالي بـ Threshold | `medrag-agentic-assistant/server/embeddings.js` + `vectorStore.js` (`MedicalVectorStore.search`) |
| حماية نافذة السياق والضغط والتلخيص وStale History | `medrag-agentic-assistant/server/contextManager.js` (`createContextWindowMiddleware`, `buildModelContext`) |
| الـ System Prompt وقواعد المنع والـ Citation والـ Disclaimer | `medrag-agentic-assistant/server/prompts.js` (`buildSystemPrompt`, `SUMMARIZER_PROMPT`) |
| تتبع الخطوات وLangSmith والزمن | `medrag-agentic-assistant/server/telemetry.js` (`TelemetryCallbackHandler`, `getLangSmithRunUrl`) |
| فحص إعدادات البيئة بالـ Zod ووضع الأمان | `medrag-agentic-assistant/server/config.js` (`buildConfig`) |

---

## الخطوة 5 و6: تقييم الفهم الشامل والـ Patterns المختارة
- الدكتور بيقيّم فهم الفريق لكل المحاور السبعة المطبّقة فعلاً في المشروع.
- مش مطلوب إن مشروعنا يستخدم نفس أدوات مشروع تاني بالحرف — المطلوب نوضح **ليه** اخترنا كل pattern:
  - مثلاً: استخدمنا `createAgent` (المبني على LangGraph) + `wrapModelCall` middleware بدل كتابة `StateGraph` يدوي؛ واستخدمنا In-process LangChain Tools بدل MCP Server مستقل عشان مشاركة `turnState` الخاصة بأرقام المصادر `[S#]` في نفس الدور (ومع ذلك نكون فاهمين الفكرة والمقارنة لو سأل).
