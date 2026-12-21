// StackOverflow وMath.StackExchange (من غير مفتاح): أسئلة ليها إجابات.
import { cleanText, fetchJson } from "../util.js";

const DOMAINS = { stackoverflow: "stackoverflow.com", math: "math.stackexchange.com" };

export async function stackSearch({ site, q, limit = 3, signal }) {
  const domain = DOMAINS[site];
  if (!domain) return [];
  const p = new URLSearchParams({ order: "desc", sort: "relevance", q, site, pagesize: String(limit) });
  const data = await fetchJson(`https://api.stackexchange.com/2.3/search/excerpts?${p}`, { signal, cacheTtl: 3600 });
  return (Array.isArray(data?.items) ? data.items : [])
    .filter((it) => it.question_id && (it.answer_count === undefined || it.answer_count > 0))
    .map((it) => ({
      title: cleanText(it.title, 150),
      url: `https://${domain}/questions/${it.question_id}`,
      snippet: cleanText(it.excerpt),
      source: site,
    }))
    .filter((r) => r.snippet.length >= 20);
}
