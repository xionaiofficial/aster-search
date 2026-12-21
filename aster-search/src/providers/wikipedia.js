// ويكيبيديا وويكاموس (نفس الـ API): بيرجّع مقدمة كل صفحة كـ snippet.
import { cleanText, fetchJson } from "../util.js";

export async function wikiSearch({ project = "wikipedia", lang = "en", q, limit = 4, signal }) {
  const p = new URLSearchParams({
    action: "query", generator: "search", gsrsearch: q, gsrlimit: String(limit), gsrnamespace: "0",
    prop: "extracts|info", exintro: "1", explaintext: "1", exsentences: "3", exlimit: String(limit),
    inprop: "url", format: "json", formatversion: "2", origin: "*",
  });
  const data = await fetchJson(`https://${lang}.${project}.org/w/api.php?${p}`, { signal, cacheTtl: 3600 });
  const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
  return pages
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .map((pg) => ({
      title: cleanText(pg.title, 150),
      url: pg.fullurl,
      snippet: cleanText(pg.extract),
      source: `${lang}.${project}`,
    }))
    .filter((r) => r.url && r.snippet.length >= 30);
}
