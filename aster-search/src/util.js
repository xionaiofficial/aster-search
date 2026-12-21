export const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'", "&nbsp;": " " };

// بيشيل وسوم HTML ويفك أشهر الـ entities ويقصّ النص. النتايج دايمًا بتتعامل كبيانات مش تعليمات.
export function cleanText(s, max = 400) {
  let t = String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENTITIES[m])
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + "…";
  return t;
}

const TRACKING = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"];

// نفس الصفحة بروابط مختلفة (tracking، slash في الآخر، #fragment) تتعد مرة واحدة
export function canonicalUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== "http:" && x.protocol !== "https:") return null;
    TRACKING.forEach((k) => x.searchParams.delete(k));
    return x.origin.toLowerCase() + x.pathname.replace(/\/+$/, "") + x.search;
  } catch {
    return null;
  }
}

export async function fetchJson(url, { headers, timeoutMs = 4000, signal, cacheTtl } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener("abort", () => ctrl.abort(), { once: true });
  }
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "aster-search/0.1", accept: "application/json", ...(headers ?? {}) },
      signal: ctrl.signal,
      ...(cacheTtl ? { cf: { cacheTtl, cacheEverything: true } } : {}),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// مقارنة بوقت ثابت للمفتاح
export function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
