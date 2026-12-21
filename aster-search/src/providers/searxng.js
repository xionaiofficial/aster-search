// SearXNG (محرك بحث تجميعي بتشغّله إنت). بيحتاج صيغة JSON متفعّلة في settings.yml (غير كده بيرد 403).
// SEARXNG_HEADERS (اختياري، secret): JSON لهيدرات الحماية، مثلًا {"CF-Access-Client-Id":"...","CF-Access-Client-Secret":"..."}
import { cleanText, fetchJson } from "../util.js";

function parseHeaders(raw) {
  if (!raw) return {};
  try {
    const h = JSON.parse(raw);
    return h && typeof h === "object" && !Array.isArray(h) ? h : {};
  } catch {
    return {};
  }
}

export async function searxngSearch({ url, headers, q, limit = 5, lang = "en", signal }) {
  const base = String(url ?? "").trim().replace(/\/+$/, "");
  if (!base) return [];
  const p = new URLSearchParams({ q, format: "json", safesearch: "2", categories: "general", language: lang === "ar" ? "ar" : "en" });
  const data = await fetchJson(`${base}/search?${p}`, { headers: parseHeaders(headers), signal, timeoutMs: 5000 });
  return (Array.isArray(data?.results) ? data.results : [])
    .filter((r) => r?.url && r?.title)
    .map((r) => ({ title: cleanText(r.title, 150), url: r.url, snippet: cleanText(r.content), source: "searxng" }))
    .filter((r) => r.snippet.length >= 20)
    .slice(0, limit);
}
