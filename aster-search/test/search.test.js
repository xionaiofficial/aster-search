import test from "node:test";
import assert from "node:assert/strict";
import worker, { search } from "../src/index.js";
import { cleanText, canonicalUrl } from "../src/util.js";
import { mergeResults } from "../src/rank.js";

const wikiPage = (title, extract, index) => ({ title, index, fullurl: `https://en.wikipedia.org/wiki/${title.replace(/ /g, "_")}`, extract });

function mockFetch(log = []) {
  globalThis.fetch = async (url) => {
    const u = String(url);
    log.push(u);
    if (u.includes("wikipedia.org")) {
      return Response.json({ query: { pages: [
        wikiPage("Python (programming language)", "Python is a high-level, general-purpose programming language. Its design philosophy emphasizes readability.", 1),
        wikiPage("Monty Python", "Monty Python were a British comedy group formed in London in 1969.", 2),
        wikiPage("Tiny", "short", 3),
      ] } });
    }
    if (u.includes("wiktionary.org")) return Response.json({ query: { pages: [] } });
    if (u.includes("api.stackexchange.com")) {
      return Response.json({ items: [
        { question_id: 111, answer_count: 3, title: "How do I append to a list in Python?", excerpt: "Use <b>list.append(x)</b> to add an item &amp; keep the order of the list." },
        { question_id: 222, answer_count: 0, title: "Unanswered", excerpt: "Nobody answered this question so it must be dropped." },
      ] });
    }
    if (u.includes("api.search.brave.com")) {
      return Response.json({ web: { results: [
        { title: "Python (programming language) - Wikipedia", url: "https://en.wikipedia.org/wiki/Python_(programming_language)/?utm_source=x", description: "Python is a high-level, general-purpose programming language created by Guido van Rossum and first released in 1991." },
        { title: "Welcome to Python.org", url: "https://www.python.org/", description: "The official home of the Python Programming Language, with downloads and documentation." },
      ] } });
    }
    return new Response("nope", { status: 404 });
  };
}

test("cleanText strips tags/entities and truncates; canonicalUrl removes noise", () => {
  assert.equal(cleanText("<b>Hi</b> &amp; bye\n\n there"), "Hi & bye there");
  assert.ok(cleanText("x".repeat(500), 100).length <= 100);
  assert.equal(canonicalUrl("https://A.com/p/?utm_source=z#top"), "https://a.com/p");
  assert.equal(canonicalUrl("javascript:alert(1)"), null);
});

test("mergeResults dedupes the same page and ranks by weighted rank", () => {
  const a = [{ title: "A", url: "https://x.com/a", snippet: "short", source: "p1" }, { title: "B", url: "https://x.com/b", snippet: "bbbb", source: "p1" }];
  const b = [{ title: "B2", url: "https://x.com/b/?utm_medium=q", snippet: "a longer snippet", source: "p2" }];
  const out = mergeResults([{ weight: 1, items: a }, { weight: 1, items: b }], 5);
  assert.equal(out.length, 2);
  assert.equal(out[0].url, "https://x.com/b"); // ظهرت في مصدرين فاتقدمت
  assert.equal(out[0].snippet, "a longer snippet");
});

test("free providers: wikipedia + stackoverflow for a code question, junk filtered", async () => {
  mockFetch();
  const { results, providers } = await search({ q: "python list append", lang: "auto", limit: 5 }, {});
  assert.deepEqual(providers.sort(), ["stackoverflow", "wikipedia"]);
  const urls = results.map((r) => r.url);
  assert.ok(urls.includes("https://stackoverflow.com/questions/111"));
  assert.ok(!urls.some((u) => u.includes("222")));
  assert.ok(!results.some((r) => r.title === "Tiny"));
  assert.ok(results.every((r) => !/[<>]/.test(r.snippet)));
  assert.match(results.find((r) => r.url.includes("111")).snippet, /list\.append\(x\) to add an item & keep/);
});

test("brave is used only with a key, and merges with wikipedia", async () => {
  mockFetch();
  const without = await search({ q: "python programming language", lang: "en", limit: 5 }, {});
  assert.ok(!without.providers.includes("brave"));
  const withKey = await search({ q: "python programming language", lang: "en", limit: 5 }, { BRAVE_API_KEY: "k" });
  assert.ok(withKey.providers.includes("brave"));
  const wiki = withKey.results.filter((r) => r.url.includes("Python_(programming_language)"));
  assert.equal(wiki.length, 1); // نفس الصفحة من مصدرين بقت نتيجة واحدة
  assert.equal(withKey.results[0].url.includes("Python_(programming_language)"), true);
});

test("arabic query uses ar.wikipedia", async () => {
  const log = [];
  mockFetch(log);
  await search({ q: "نظرية فيثاغورس", lang: "auto", limit: 5 }, {});
  assert.ok(log.some((u) => u.startsWith("https://ar.wikipedia.org")));
  assert.ok(!log.some((u) => u.startsWith("https://en.wikipedia.org")));
});

test("endpoint: auth, validation, success", async () => {
  mockFetch();
  const env = { SEARCH_KEY: "secret" };
  const req = (path, init) => new Request(`https://s.example${path}`, init);
  assert.equal((await worker.fetch(req("/search?q=python"), env)).status, 401);
  assert.equal((await worker.fetch(req("/search?q=python", { headers: { "x-api-key": "wrong" } }), env)).status, 401);
  assert.equal((await worker.fetch(req("/search?q=a", { headers: { "x-api-key": "secret" } }), env)).status, 400);
  assert.equal((await worker.fetch(req("/nope"), env)).status, 404);
  const ok = await worker.fetch(req("/search?q=python%20loops&limit=3", { headers: { "x-api-key": "secret" } }), env);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.ok(body.results.length >= 1 && body.results.length <= 3);
  assert.ok(body.providers.includes("wikipedia"));
  const post = await worker.fetch(req("/search", { method: "POST", headers: { "x-api-key": "secret" }, body: JSON.stringify({ q: "python" }) }), env);
  assert.equal(post.status, 200);
  assert.equal((await worker.fetch(req("/health"), {})).status, 200);
});

test("a failing provider does not break the search", async () => {
  mockFetch();
  const orig = globalThis.fetch;
  globalThis.fetch = async (u, i) => (String(u).includes("stackexchange") ? Promise.reject(new Error("down")) : orig(u, i));
  const { results, providers } = await search({ q: "python list append", lang: "auto", limit: 5 }, {});
  assert.ok(results.length >= 1);
  assert.ok(!providers.includes("stackoverflow"));
});

test("searxng: json request, safesearch, custom headers, merge with wikipedia, 403 tolerated", async () => {
  mockFetch();
  const base = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith("https://searx.example/search")) {
      seen.push({ u, h: init.headers });
      return Response.json({ results: [
        { title: "Python (programming language) - Wikipedia", url: "https://en.wikipedia.org/wiki/Python_(programming_language)", content: "Python is a high-level, general-purpose programming language, first released in 1991.", engine: "duckduckgo" },
        { title: "Python Tutorial", url: "https://docs.python.org/3/tutorial/", content: "This tutorial introduces the reader informally to the basic concepts and features of Python.", engine: "google" },
        { title: "No snippet", url: "https://x.example/none", content: "", engine: "bing" },
      ] });
    }
    return base(url, init);
  };
  const env = { SEARXNG_URL: "https://searx.example/", SEARXNG_HEADERS: '{"CF-Access-Client-Id":"id1"}' };
  const { results, providers } = await search({ q: "python tutorial", lang: "en", limit: 5 }, env);
  assert.ok(providers.includes("searxng"));
  assert.match(seen[0].u, /format=json/);
  assert.match(seen[0].u, /safesearch=2/);
  assert.equal(seen[0].h["CF-Access-Client-Id"], "id1");
  assert.equal(results.filter((r) => r.url.includes("Python_(programming_language)")).length, 1);
  assert.ok(results.some((r) => r.url === "https://docs.python.org/3/tutorial/"));
  assert.ok(!results.some((r) => r.url.includes("none")));

  globalThis.fetch = async (url, init) => (String(url).startsWith("https://searx.example") ? new Response("forbidden", { status: 403 }) : base(url, init));
  const after = await search({ q: "python tutorial", lang: "en", limit: 5 }, env);
  assert.ok(!after.providers.includes("searxng"));
  assert.ok(after.results.length >= 1); // البحث كمّل بباقي المصادر
});

test("keep-alive cron pings SearXNG /healthz and tolerates failures", async () => {
  const { keepAlive } = await import("../src/index.js");
  const calls = [];
  globalThis.fetch = async (u) => { calls.push(String(u)); return new Response("OK", { status: 200 }); };
  assert.equal(await keepAlive({ SEARXNG_URL: "https://xionai.prod.page/" }), 200);
  assert.deepEqual(calls, ["https://xionai.prod.page/healthz"]);
  assert.equal(await keepAlive({}), null);
  globalThis.fetch = async () => { throw new Error("sleeping"); };
  assert.equal(await keepAlive({ SEARXNG_URL: "https://xionai.prod.page" }), null);
  let waited = 0;
  await worker.scheduled({}, { SEARXNG_URL: "https://x.example" }, { waitUntil: () => waited++ });
  assert.equal(waited, 1);
});
