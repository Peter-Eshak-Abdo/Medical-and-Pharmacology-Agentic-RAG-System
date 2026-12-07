# خطوات الحصول على المفاتيح السرية (Secrets) في ملف `.env.example`

قبل أي حاجة، انسخ ملف `.env.example` لملف جديد اسمه `.env` جوه مجلد `medrag-agentic-assistant`:

```bash
cd medrag-agentic-assistant
cp .env.example .env
```

> **تنبيه مهم:** ملف `.env` متجاهَل في Git (`.gitignore`). إياك ترفعه على GitHub أو تشارك مفاتيحك مع حد.

---

## 1. مفتاح Pinecone (`PINECONE_API_KEY`) — **إجباري فقط لو هتستخدم Pinecone**

> **ملاحظة:** لو موقع `app.pinecone.io` مش بيفتح عندك أو مش حابب تستخدم Pinecone، المشروع بيدعم دلوقتي التشغيل المحلي بالكامل (**Local SQLite Vector Store + Local Embeddings**) من غير مفتاح Pinecone خالص وبدون أي حدود استهلاك للـ Embeddings:
> ```env
> VECTOR_STORE_BACKEND=local
> EMBEDDING_PROVIDER=local
> EMBEDDING_MODEL=Xenova/bge-small-en-v1.5
> EMBEDDING_DIMENSION=384
> SCORE_THRESHOLD=0.55
> ```
> ساعتها هتحتاج فقط مفتاح الـ LLM (زي `GOOGLE_API_KEY`) ومش هتحتاج `PINECONE_API_KEY`. (والمشروع مضبوط عندك على الوضع المحلي ده بالفعل).

لو عايز تستخدم Pinecone السحابي:

المشروع بيستخدم Pinecone كقاعدة بيانات متجهة (Vector DB)، وكمان بيستخدم خدمة **Pinecone Inference** (`llama-text-embed-v2`) كـ Embedding افتراضي، يعني المفتاح ده هيشغلك الاثنين مع بعض.

1. ادخل على موقع Pinecone: https://app.pinecone.io
2. سجل حساب جديد (أو اعمل Login) — الخطة المجانية (Starter) كافية جداً.
3. بعد الدخول، من القائمة الجانبية على الشمال اضغط على **API Keys**.
4. اضغط على **Create API Key**، اكتب أي اسم (مثلاً `medrag`)، واضغط **Create**.
5. انسخ المفتاح اللي هيظهرلك فوراً (بيبدأ عادةً بـ `pcsk_...`).
6. افتح ملف `.env` وحط المفتاح قدام:
   ```env
   PINECONE_API_KEY=pcsk_xxxxxxxxxxxxxxxxxxxx
   ```
7. سيب باقي إعدادات Pinecone زي ما هي في `.env.example` (`PINECONE_INDEX=medrag-agentic-assistant`, `PINECONE_AUTO_CREATE=true`, `EMBEDDING_PROVIDER=pinecone`, `EMBEDDING_DIMENSION=1024`) — البرنامج هينشئ الـ Index أوتوماتيك أول ما يشتغل.

---

## 2. مفتاح نموذج الذكاء الاصطناعي (`LLM API Key`) — **إجباري (تختار واحد فقط)**

النظام بيدعم 4 مزودين (Providers). اختار **واحد بس** منهم حسب المتاح معاك، وحط مفتاحه واضبط `LLM_PROVIDER`:

### الخيار (أ): OpenAI (`OPENAI_API_KEY`) — الافتراضي
1. ادخل على: https://platform.openai.com/api-keys
2. سجل دخول بحساب OpenAI (تأكد إن الحساب فيه رصيد Billing حتى لو بسيط عشان الـ API يشتغل).
3. اضغط على **Create new secret key**.
4. اكتب اسم للمفتاح واضغط **Create secret key**.
5. انسخ المفتاح (`sk-...`) وحطه في `.env`:
   ```env
   LLM_PROVIDER=openai
   OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxx
   ```
   *(لو بتستخدم Proxy أو سيرفر متوافق مع OpenAI، حط الرابط بتاعه في `OPENAI_BASE_URL`، غير كده سيبه فاضي).*

### الخيار (ب): Google Gemini (`GOOGLE_API_KEY`) — فيه باقة مجانية
1. ادخل على Google AI Studio: https://aistudio.google.com/apikey
2. سجل دخول بحساب Google بتاعك.
3. اضغط على **Create API key** واختار مشروع (أو اعمل Create API key in new project).
4. انسخ المفتاح (`AIza...`) وعدّل السطرين دول في `.env`:
   ```env
   LLM_PROVIDER=gemini
   GOOGLE_API_KEY=AIzaSyxxxxxxxxxxxxxxxxxxxx
   ```

### الخيار (ج): Groq (`GROQ_API_KEY`) — سريع وفيه باقة مجانية
1. ادخل على: https://console.groq.com/keys
2. سجل دخول بحسابك.
3. اضغط على **Create API Key** واكتب اسم للمفتاح ثم **Submit**.
4. انسخ المفتاح (`gsk_...`) وعدّل السطرين دول في `.env`:
   ```env
   LLM_PROVIDER=groq
   GROQ_API_KEY=gsk_xxxxxxxxxxxxxxxxxxxx
   ```

### الخيار (د): OpenRouter (`OPENROUTER_API_KEY`)
1. ادخل على: https://openrouter.ai/keys
2. سجل دخول واضغط على **Create Key**.
3. اكتب اسم المفتاح واضغط **Create**.
4. انسخ المفتاح (`sk-or-...`) وعدّل السطرين دول في `.env`:
   ```env
   LLM_PROVIDER=openrouter
   OPENROUTER_API_KEY=sk-or-xxxxxxxxxxxxxxxxxxxx
   ```

---

## 3. مفتاح OpenFDA (`OPENFDA_API_KEY`) — **اختياري**

البرنامج شغال مع OpenFDA من غير مفتاح عادي جداً (لك لحد **1,000 طلب في اليوم** و240 طلب في الدقيقة، وسحب البيانات كلها بياخد حوالي 100–150 طلب). لو عايز ترفع الحد لـ **120,000 طلب في اليوم**:

1. ادخل على صفحة التوثيق الخاصة بـ openFDA: https://open.fda.gov/apis/authentication/
2. انزل لقسم طلب المفتاح (Get an API Key / Sign up form).
3. اكتب إيميلك في الخانة واضغط إرسال (**Submit**).
4. افتح إيميلك، هيوصلك رسالة فيها الـ API Key فوراً.
5. انسخه وحطه في `.env`:
   ```env
   OPENFDA_API_KEY=xxxxxxxxxxxxxxxxxxxx
   ```

---

## 4. مفتاح LangSmith (`LANGSMITH_API_KEY`) — **اختياري (للمراقبة والـ Tracing)**

لو عايز تشوف تتبع حيّ لكل خطوات الـ ReAct Agent واستهلاك التوكنز في لوحة LangSmith:

1. ادخل على: https://smith.langchain.com
2. سجل حساب جديد (أو ادخل بحساب GitHub/Google).
3. من أسفل الشمال اضغط على أيقونة الإعدادات (**Settings** ⚙️).
4. اختار **API Keys** من القائمة.
5. اضغط على **Create API Key**، اكتب وصف (مثلاً `medrag`)، واختار **Personal Access Token** ثم اضغط **Create API Key**.
6. انسخ المفتاح (`lsv2_pt_...`) وعدّل السطور دي في `.env`:
   ```env
   LANGSMITH_TRACING=true
   LANGSMITH_API_KEY=lsv2_pt_xxxxxxxxxxxxxxxxxxxx
   LANGSMITH_PROJECT=medrag-agentic-assistant
   ```

---

## ملخص أقل إعدادات مطلوبة عشان البرنامج يشتغل بالكامل

يكفيك فقط مفتاحين:
1. `PINECONE_API_KEY` (من `app.pinecone.io`)
2. مفتاح واحد للـ LLM متطابق مع `LLM_PROVIDER` (مثلاً `GOOGLE_API_KEY` مع `LLM_PROVIDER=gemini` أو `OPENAI_API_KEY` مع `LLM_PROVIDER=openai`)

أما `OPENFDA_API_KEY` و `LANGSMITH_API_KEY` فاختياريين تماماً وتقدر تسيبهم فاضيين.
