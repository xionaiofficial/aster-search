import { canonicalUrl } from "./util.js";

// دمج نتايج كذا مصدر: Reciprocal Rank Fusion بوزن لكل مصدر. نفس الصفحة من مصدرين بتتجمع.
const K = 60;

export function mergeResults(lists, limit = 5) {
  const map = new Map();
  for (const { weight, items } of lists) {
    items.forEach((it, rank) => {
      const key = canonicalUrl(it.url);
      if (!key) return;
      const add = weight / (K + rank + 1);
      const cur = map.get(key);
      if (cur) {
        cur.score += add;
        if (it.snippet.length > cur.snippet.length) cur.snippet = it.snippet;
      } else {
        map.set(key, { title: it.title, url: it.url, snippet: it.snippet, source: it.source, score: add });
      }
    });
  }
  return [...map.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score, ...r }) => r);
}
