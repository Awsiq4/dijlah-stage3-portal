# بوابة طلبة المرحلة الثالثة — جامعة دجلة

بوابة طلابية لطلبة **المرحلة الثالثة** — قسم **هندسة الليزر والإلكترونيات البصرية**، كلية الهندسة، **جامعة دجلة**، العام الدراسي **2026–2027**.

- الموقع المنشور: **https://dj3.top**
- الواجهة عربية بالكامل واتجاهها RTL، والتوقيت Asia/Baghdad.
- برمجة وتطوير: **Aws Faris**.

## التقنيات

| الطبقة | المستخدم |
| --- | --- |
| الواجهة والخادم | Next.js 15 (App Router) + React 19 + TypeScript، CSS عادي، أيقونات `lucide-react` |
| قاعدة البيانات | PostgreSQL (Neon) عبر `pg` |
| الملفات (PDF) | Vercel Blob |
| النشر | Vercel |
| الدخول | جلسات خادم + كلمة مرور، مفاتيح الدخول Passkeys/WebAuthn (`@simplewebauthn`)، MFA لحساب المالك |
| عرض PDF | `pdfjs-dist` داخل البوابة |
| الإشعارات | بوت Telegram عبر webhook، وطابور اختياري عبر Upstash QStash |

## ما يعمل حالياً

### للطلبة
- شريط تنقل سفلي: **الرئيسية، المواد، الجدول، التبليغات، المزيد**.
- **المواد** (`/subjects`) وصفحة كل مادة، ومنها تُفتح المحاضرات (`/lectures/[id]`) وأسئلة السنوات السابقة (`/questions/[id]`) داخل قارئ PDF في البوابة. الرابطان `/lectures` و`/questions` يحوّلان إلى `/subjects`، و`/exams/midterm` يحوّل إلى ملف الـPDF الأصلي، وأي رابط آخر غير موجود يعرض صفحة 404 عربية.
- **الجدول** الأسبوعي (`/schedule`) و**التبليغات** (`/announcements`: عامة / الشعبة / التدريسيين، مع الأولوية والتثبيت).
- صفحة **المزيد** (`/more`) تجمع:
  - هذا الأسبوع (`/this-week`): واجبات وكويزات وتغييرات جدول الشعبة.
  - الامتحانات والكويزات (`/exams`)، ومنها ملف PDF الأصلي لجدول امتحانات نصف الفصل الأول (`/exams/midterm/original`).
  - الواجبات (`/assignments`) وآخر موعد للتسليم.
  - الإشعارات وقنوات التليجرام (`/notifications`): تفعيل إشعارات البوت والقنوات الرسمية للمرحلة والشعب والمواد.
  - حول القسم، حول البوابة، إضافة البوابة كاختصار/تطبيق (`/install`)، الدعم والاقتراحات (`/support`).
- اختيار الشعبة A/B/C/F والوضع المظلم/الفاتح يُحفظان في المتصفح فقط؛ أما المحتوى المنشور فيُجلب من قاعدة البيانات عبر `/api/public/content`.
- يظهر في التذييل: «بوابة طلابية مستقلة — ليست الموقع الرسمي للجامعة» و«برمجة وتطوير: Aws Faris».

### لوحة الإدارة (`/admin`)
- تسجيل دخول بجلسة خادم، مفاتيح الدخول (تعمل على `https://dj3.top` فقط)، استعادة كلمة المرور، وتفعيل الحسابات بروابط `/admin/setup`.
- صلاحيات على الخادم (RBAC) بالأدوار: `super_admin`، `editor`، `viewer`، `general_representative`، `section_representative`، `teacher`.
- نشر المحتوى وإدارته: المحاضرات وملفاتها، الجدول، الامتحانات، الواجبات، التبليغات، أسئلة السنوات السابقة، رفع PDF.
- إدارة الحسابات، سجل التدقيق (audit)، إحصاءات ونشاط المالك.

### بوت Telegram
- استقبال التحديثات عبر `/api/telegram/webhook` مع التحقق من السر.
- اشتراك الطلبة في الإشعارات حسب الشعبة، وربط حسابات الإدارة بالبوت.
- إرسال الإشعارات عند النشر مع منع التكرار، وتدفقات نشر الواجبات والامتحانات من البوت.
- استعلامات التقويم للطلبة، الدعم، وإحصاءات استخدام للمالك.

## ما لم يُنفَّذ
- **المساعد الذكي (AI/RAG)** غير موجود؛ أُزيلت صفحته من الواجهة. التصميم المقترح في `integrations/ai-rag-implementation.md`.
- صفحة `/admin-legacy` لوحة قديمة محمية بالدخول، محفوظة للرجوع فقط.

## التشغيل محلياً

```bash
npm install
cp .env.example .env.local   # ثم املأ القيم
npm run dev
```

افتح `http://localhost:3000`. من دون `DATABASE_URL` تظهر الصفحات العامة بلا محتوى منشور ولا تعمل لوحة الإدارة.

### متغيرات البيئة الأساسية
تُدخل القيم في Vercel أو `.env.local`، **ولا تُرفع إلى Git**. الشرح الكامل في `docs/OWNER_GUIDE.md`.

| المتغير | الغرض |
| --- | --- |
| `DATABASE_URL` | اتصال PostgreSQL (Neon) |
| `SESSION_SECRET` | توقيع جلسات الإدارة |
| `OWNER_MFA_SECRET` | تشفير بيانات MFA للمالك |
| `PORTAL_BASE_URL`، `PORTAL_ALLOWED_ORIGINS` | الأصل المعتمد وحماية CSRF |
| `BLOB_READ_WRITE_TOKEN` | رفع ملفات PDF |
| `TELEGRAM_BOT_ENABLED`، `TELEGRAM_BOT_TOKEN`، `TELEGRAM_BOT_USERNAME`، `TELEGRAM_WEBHOOK_SECRET` | تفعيل البوت والتحقق من الـwebhook |
| `QSTASH_URL`، `QSTASH_TOKEN` | طابور الإرسال (اختياري) |

### قاعدة البيانات
```bash
npm run db:schema          # تطبيق المخطط (هجرات إضافية فقط)
npm run db:rbac            # جداول الأدوار والصلاحيات
npm run create:super-admin # إنشاء حساب المدير الأول
npm run migrate:seed       # بيانات البداية، من دون حذف
```
ملفات SQL الإضافية (الدعم، Telegram، Passkeys، MFA، أسئلة السنوات السابقة، امتحانات نصف الفصل…) موجودة في `database/`.

### فحص حالة الموقع المنشور
- `https://dj3.top/api/health`: يفحص الاتصال الفعلي بقاعدة البيانات (`SELECT 1`) وتطبيق الهجرات وإعداد الدخول والبوت؛ `status` تكون `degraded` إذا تعذّر الاتصال، و`ragConnected:false` متوقَّع.
- `https://dj3.top/api/telegram/health`: حالة خدمة إشعارات Telegram.

## الفحوصات

```bash
npm run verify              # بنية المشروع والتنقل
npm run verify:schedule     # الجدول: 36 حصة
npm run verify:schedule:json # مطابقة الجدول مع references/schedule-2026-2027.json
npm test                    # اختبارات الوحدات والأمان (pg-mem)
npm run typecheck
npm run build
```

يشغّل CI في `.github/workflows/ci.yml` هذه الفحوصات مع `npm audit` واختبارات الدعم والبوت على كل PR نحو `main`.

## ملفات مهمّة
- `docs/OWNER_GUIDE.md`: الإعداد والنشر والتراجع (rollback).
- `docs/TELEGRAM_BOT_SETUP.md`، `docs/BOT_AUDIT_AND_PLAN.md`: إعداد البوت ومراجعته.
- `docs/PHASE1_SECURE_BACKEND.md`، `docs/PHASE2_RBAC_TELEGRAM.md`، `docs/PHASE3_LIVE_VERIFICATION.md`: مراحل البناء.
- `src/lib/server/`: منطق الخادم (الدخول، RBAC، النشر، الإشعارات، البوت).
- `references/` و`data/`: الجدول الأصلي ومصادر البيانات.

> وثائق مرحلة إعادة البناء الأولى (`START_HERE.txt`، `HANDOFF_TO_OTHER_AI.md`، `IMPLEMENTATION_STATUS.md`، مخطط Cloudflare D1، `MANIFEST.sha256.json`) نُقلت إلى `docs/archive/` للرجوع فقط، ولا تصف الحالة الحالية.
