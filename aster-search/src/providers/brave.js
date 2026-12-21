// بحث الويب العام عن طريق Brave Search API (اختياري، محتاج مفتاح). safesearch على strict عشان تطبيق تعليمي.
import { cleanText, fetchJson } from "../util.js";

export async function braveSearch({ key, q, limit = 5, lang = "en", signal }) {
  if (!key) return [];
  const p = new URLSearchParams({ q, count: String(limit), safesearch: "strict", search_lang: lang === "ar" ? "ar" : "en" });
  const data = await fetchJson(`https://api.search.brave.com/res/v1/web/search?${p}`, {
    headers: { "x-subscription-token": key }, signal,
  });
  return (Array.isArray(data?.web?.results) ? data.web.results : [])
    .map((r) => ({ title: cleanText(r.title, 150), url: r.url, snippet: cleanText(r.description), source: "brave" }))
    .filter((r) => r.url && r.snippet.length >= 20);
}
