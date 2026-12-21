# aster-search

محرك البحث بتاع Aster، وركر على Cloudflare بيدوّر في كذا مصدر بالتوازي ويرجّع نتايج مدموجة ومنضّفة.
الـ engine (`reasoning-engine`) بيستخدمه لما المستخدم يفعّل Search، عن طريق `aster-worker`.

```
aster-worker ──GET /search?q=...──▶ aster-search ─┬─ ويكيبيديا (عربي/إنجليزي)   ← مجاني
                                                  ├─ ويكاموس (للكلمات القصيرة)    ← مجاني
                                                  ├─ StackOverflow (أسئلة البرمجة) ← مجاني
                                                  ├─ Math.StackExchange (الرياضيات) ← مجاني
                                                  ├─ SearXNG (ويب عام، بتشغّله إنت) ← اختياري
                                                  └─ Brave Search (ويب عام)       ← اختياري (مفتاح)
```

## الـ API
- `GET /search?q=...&lang=ar|en&limit=5` أو `POST /search` بجسم `{ "q": "...", "lang": "...", "limit": 5 }`
- الرد: `{ query, results: [{ title, url, snippet, source }], providers, took_ms }`
- `GET /health`
- `q` من حرفين لـ 200 حرف. `lang` بيتحدد تلقائي لو ما اتبعتش (عربي لو فيه حروف عربي). `limit` من 1 لـ 8.
- لو `SEARCH_KEY` متحط، لازم هيدر `x-api-key` بنفس القيمة وإلا الرد 401.

## إزاي بيشتغل
- كل مصدر بيتنادى بالتوازي بمهلة 4 ثواني. لو مصدر وقع، البحث بيكمّل بالباقي.
- الاختيار حسب السؤال: ويكيبيديا دايمًا، ويكاموس لو السؤال 3 كلمات أو أقل، StackOverflow لو فيه كلمات برمجة، Math.StackExchange لو فيه كلمات رياضيات، وBrave لو فيه مفتاح.
- الدمج بـ Reciprocal Rank Fusion بوزن لكل مصدر. نفس الصفحة من مصدرين بتتحسب مرة واحدة وبتتقدم.
- كل النصوص بتتنضّف: بيتشال HTML والرموز الغريبة، والـ snippet بيتقص عند 400 حرف، والروابط http/https بس.
  والـ engine بيتعامل مع النتايج كبيانات مش تعليمات.
- Brave بيشتغل بـ `safesearch=strict` لأن Aster تطبيق تعليمي.

## النشر (زي aster-worker)
1. ارفع الريبو على GitHub باسم `aster-search` (ارفع **محتوى** الفولدر مش الفولدر نفسه).
2. في GitHub: Settings ← Applications ← Cloudflare Workers and Pages ← Configure، وضيف ريبو `aster-search` لو كنت مختار ريبوهات محددة.
3. Cloudflare ← Workers & Pages ← Create application ← Import a repository ← `aster-search`.
   الاسم `aster-search`، Build command فاضي، Deploy command `npx wrangler deploy`.
4. افتح `https://aster-search.<subdomain>.workers.dev/health` والمفروض يظهر `{"ok":true,"name":"aster-search",...}`.
5. جرّب: `https://aster-search.<subdomain>.workers.dev/search?q=python%20list%20append`

## SearXNG (ويب عام من غير مفاتيح)
SearXNG محرك تجميعي بيجمع نتايج من محركات كتير. بنستخدمه عن طريق الـ JSON API: `GET /search?q=...&format=json`.

**لازم تشغّل نسختك**: السيرفرات العامة غالبًا بتقفل صيغة JSON وبتحجب الطلبات الآلية (بيرد 403)، ومش مضمونة.
وهو محتاج مكان شغال طول الوقت، فتشغيله على جهازك الشخصي مش عملي (VPS صغير أو أي استضافة بتدعم Docker).

1. على السيرفر: انسخ فولدر `searxng/` من الريبو ده، وغيّر `secret_key` في `config/settings.yml`، وبعدين:
   `docker compose up -d`
2. اختبر: `curl "http://localhost:8888/search?q=test&format=json"`
   - **200 ومعاه results**: تمام.
   - **403**: صيغة JSON مش متفعّلة، راجع `search.formats` في `settings.yml` وأعد تشغيل الحاوية (وتأكد إن الملف اللي الحاوية بتقراه هو اللي عدّلته).
3. **اعمل الرابط متاح لوركر Cloudflare** (لازم HTTPS عام): دومين مع reverse proxy، أو Cloudflare Tunnel.
   ومتسيبوش مفتوح للكل: SearXNG نفسه مفيهوش تسجيل دخول. لو بتستخدم Cloudflare Access، حط هيدرات الـ Service Token في الـ Secret
   `SEARXNG_HEADERS` بالشكل `{"CF-Access-Client-Id":"...","CF-Access-Client-Secret":"..."}` وبيتبعتوا مع كل طلب.
4. في aster-search: `SEARXNG_URL` (متغير) = رابط نسختك من غير `/` في الآخر. افتح `/health` وهتلاقي `"searxng": true`.
5. جرّب `/search?q=python%20list%20append` وشوف `providers` فيها `searxng`.

لو SearXNG وقع أو رد 403، البحث بيكمّل بباقي المصادر من غير ما يطلع خطأ.

### لو SearXNG مستضاف على Blitz
- استخدم `searxng/config/settings.yml` من الريبو: **غيّر `secret_key`** لنص عشوائي طويل. القيمة الافتراضية كانت بتخلّي التطبيق يكراش.
- Blitz بينيّم التطبيق لو مفيش طلبات، فالوركر ده فيه **Cron كل 25 دقيقة** (`[triggers]` في `wrangler.toml`) بينادي `/healthz` على SearXNG، فمش محتاج ping من برا.
- رابط Blitz عام ومفيهوش تسجيل دخول: متنشرهوش، ومتحطهوش في الواجهة، وخليه بس في `SEARXNG_URL`. الحماية الفعلية على `aster-search` عن طريق `SEARCH_KEY`.

## الأمان وحماية الاستخدام
1. اعمل مفتاح طويل عشوائي وحطه كـ Secret اسمه `SEARCH_KEY` هنا **وفي aster-worker** (Settings ← Variables and Secrets).
   من غيره أي حد يعرف الرابط يقدر يستخدم محركك ويستهلك حصة Brave.
2. لتفعيل بحث الويب العام: اعمل حساب Brave Search API وحط المفتاح كـ Secret اسمه `BRAVE_API_KEY`.
   راجع خطتهم وحدودهم الحالية قبل الاعتماد عليه.
3. ويكيبيديا وStackExchange مجانيين بحدود معقولة، والطلبات المتكررة بتتخزن في كاش Cloudflare لمدة ساعة.

## تطوير
`npm test` (8 اختبارات، من غير مكتبات). لإضافة مصدر جديد: اعمل ملف في `src/providers/` بيرجّع `[{ title, url, snippet, source }]`
وضيفه في `search()` في `src/index.js` بوزن.
