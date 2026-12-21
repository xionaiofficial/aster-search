// aster-search: محرك البحث بتاع Aster. بيدوّر في كذا مصدر بالتوازي ويرجّع نتايج مدموجة ومنضّفة.
//   GET  /search?q=...&lang=ar|en&limit=5     (أو POST بجسم JSON { q, lang, limit })
//   GET  /health
// لو متحط SEARCH_KEY (secret) لازم الطلب يبعت هيدر x-api-key بنفس القيمة.
import { hasArabic, safeEqual } from "./util.js";
import { wikiSearch } from "./providers/wikipedia.js";
import { stackSearch } from "./providers/stackexchange.js";
import { braveSearch } from "./providers/brave.js";
import { searxngSearch } from "./providers/searxng.js";
import { mergeResults } from "./rank.js";

const CODE_HINT = /\b(python|javascript|typescript|java|c\+\+|c#|sql|html|css|react|node|git|regex|api|bug|compile|exception|stack ?trace|function|array|loop)\b|برمجة|بايثون|كود|خطأ برمجي/i;
const MATH_HINT = /\b(equation|integral|derivative|probability|matrix|theorem|proof|polynomial|algebra|geometry|calculus|limit|factorial)\b|معادلة|تفاضل|تكامل|احتمال|هندسة|جبر|مصفوفة/i;

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function search({ q, lang, limit }, env = {}, signal) {
  const ar = lang === "ar" || (lang !== "en" && hasArabic(q));
  const words = q.split(/\s+/).filter(Boolean).length;
  const tasks = [];
  const add = (name, weight, promise) => tasks.push(promise.then((items) => ({ name, weight, items })));

  add("wikipedia", 0.9, wikiSearch({ project: "wikipedia", lang: ar ? "ar" : "en", q, limit: 4, signal }));
  if (words <= 3) add("wiktionary", 0.4, wikiSearch({ project: "wiktionary", lang: ar ? "ar" : "en", q, limit: 2, signal }));
  if (CODE_HINT.test(q)) add("stackoverflow", 0.7, stackSearch({ site: "stackoverflow", q, limit: 3, signal }));
  if (MATH_HINT.test(q)) add("math", 0.7, stackSearch({ site: "math", q, limit: 3, signal }));
  if (env.SEARXNG_URL) add("searxng", 1.0, searxngSearch({ url: env.SEARXNG_URL, headers: env.SEARXNG_HEADERS, q, limit: 5, lang: ar ? "ar" : "en", signal }));
  if (env.BRAVE_API_KEY) add("brave", 1.0, braveSearch({ key: env.BRAVE_API_KEY, q, limit: 5, lang: ar ? "ar" : "en", signal }));

  const settled = await Promise.allSettled(tasks);
  const ok = settled.filter((s) => s.status === "fulfilled").map((s) => s.value);
  return {
    results: mergeResults(ok, limit),
    providers: ok.filter((p) => p.items.length).map((p) => p.name),
  };
}

// Cron: بيصحّي SearXNG كل 25 دقيقة عشان استضافة Blitz ما تنيّمهوش (أي رد، حتى 404، معناه إنه صحي).
export async function keepAlive(env) {
  const base = String(env.SEARXNG_URL ?? "").trim().replace(/\/+$/, "");
  if (!base) return null;
  try {
    const res = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(15000) });
    return res.status;
  } catch {
    return null;
  }
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(keepAlive(env));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ ok: true, name: "aster-search", searxng: Boolean(env.SEARXNG_URL), brave: Boolean(env.BRAVE_API_KEY) });
    if (url.pathname !== "/search" || (request.method !== "GET" && request.method !== "POST")) {
      return json({ error: "not_found" }, 404);
    }
    if (env.SEARCH_KEY && !safeEqual(request.headers.get("x-api-key") ?? "", env.SEARCH_KEY)) {
      return json({ error: "unauthorized" }, 401);
    }

    let input = {};
    if (request.method === "POST") {
      try {
        input = await request.json();
      } catch {
        return json({ error: "bad_json" }, 400);
      }
    } else {
      input = Object.fromEntries(url.searchParams);
    }

    const q = typeof input.q === "string" ? input.q.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim() : "";
    if (q.length < 2 || q.length > 200) return json({ error: "q_must_be_2_to_200_chars" }, 400);
    const lang = input.lang === "ar" || input.lang === "en" ? input.lang : "auto";
    const limit = Math.min(8, Math.max(1, Number(input.limit) || Number(env.DEFAULT_LIMIT) || 5));

    const t0 = Date.now();
    const { results, providers } = await search({ q, lang, limit }, env, request.signal);
    return json({ query: q, results, providers, took_ms: Date.now() - t0 });
  },
};
