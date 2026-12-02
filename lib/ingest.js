import "server-only";
import crypto from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import { COUNTRIES, detectCountries, detectBeats, looksBreaking, looksAnalysis } from "./taxonomy";
import { day, getStoriesFor, saveStoriesFor } from "./store";

// Feed registry. Country feeds are tagged with their country; continental feeds are classified by text.
export const FEEDS = [
  { url: "https://www.africanews.com/feed/rss", source: "Africanews", country: null },
  { url: "https://allafrica.com/tools/headlines/rdf/africa/headlines.rdf", source: "AllAfrica", country: null },
  { url: "https://www.premiumtimesng.com/feed", source: "Premium Times", country: "NG" },
  ...COUNTRIES.map(([code, name, , slug]) => ({
    url: `https://allafrica.com/tools/headlines/rdf/${slug}/headlines.rdf`, source: "AllAfrica", country: code,
  })),
];

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });
const txt = (v) => (v == null ? "" : typeof v === "object" ? v["#text"] ?? "" : String(v));
const clean = (s) => txt(s).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#8217;|&rsquo;/g, "’").replace(/&#8216;/g, "‘").replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#8211;|&ndash;/g, "–").replace(/&#8230;/g, "…").replace(/&#\d+;/g, "").replace(/\s+/g, " ").trim();

async function fetchFeed(feed) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(feed.url, { signal: ctrl.signal, headers: { "User-Agent": "XtensionsMediaNetwork/1.0 (+https://xtensions.live)" }, cache: "no-store" });
    if (!r.ok) return { feed, items: [], error: `HTTP ${r.status}` };
    const x = parser.parse(await r.text());
    let items = x?.rss?.channel?.item || x?.["rdf:RDF"]?.item || x?.feed?.entry || [];
    if (!Array.isArray(items)) items = [items];
    return { feed, items };
  } catch (e) {
    return { feed, items: [], error: e?.name === "AbortError" ? "timeout" : e?.message };
  } finally {
    clearTimeout(t);
  }
}

export function toStory(raw, feed) {
  let title = clean(raw.title);
  const link = txt(raw.link?.["@href"] ?? raw.link ?? raw.guid).trim();
  if (!title || !link) return null;
  const summary = clean(raw.description ?? raw.summary ?? raw["content:encoded"]).replace(/\s*The post .{5,300}? appeared first on .{3,80}?\.?\s*$/i, "").replace(/\s*\[?(…|\.\.\.)\]?\s*$/, "…").slice(0, 320);
  const pub = new Date(txt(raw.pubDate ?? raw["dc:date"] ?? raw.published ?? raw.updated) || Date.now());
  const publishedAt = isNaN(pub) ? new Date().toISOString() : pub.toISOString();
  // AllAfrica continental headlines are prefixed "Country: Headline"
  const prefixed = title.match(/^([A-Z][A-Za-z' .-]{2,30}):\s+(.*)$/);
  let countries = feed.country ? [feed.country] : [];
  if (!feed.country) {
    countries = detectCountries(prefixed ? prefixed[1] : `${title} ${summary.slice(0, 160)}`);
    if (!countries.length && prefixed) countries = detectCountries(title);
  }
  if (prefixed && /^(Africa|West Africa|East Africa|Southern Africa|Central Africa|North Africa)$/i.test(prefixed[1])) countries = ["AF"];
  if (!countries.length) countries = ["AF"];
  const hay = `${title} ${summary}`;
  const recent = Date.now() - new Date(publishedAt).getTime() < 6 * 3600000;
  return {
    id: crypto.createHash("sha1").update(link).digest("hex").slice(0, 16),
    title, summary, link, source: feed.source, publishedAt,
    countries: countries.slice(0, 4), beats: detectBeats(hay),
    type: looksAnalysis(title) ? "analysis" : "news",
    breaking: recent && looksBreaking(title),
    origin: "feed", ingestedAt: new Date().toISOString(),
  };
}

export async function ingestAll() {
  const started = Date.now();
  const results = [];
  for (let i = 0; i < FEEDS.length; i += 15) {
    results.push(...(await Promise.all(FEEDS.slice(i, i + 15).map(fetchFeed))));
  }
  const today = day();
  const existing = await getStoriesFor(today);
  const yesterday = await getStoriesFor(day(Date.now() - 86400000));
  const known = new Set([...existing, ...yesterday].map((s) => s.id));
  const cutoff = Date.now() - 48 * 3600000;
  const fresh = [];
  for (const { feed, items } of results) {
    for (const raw of items.slice(0, 60)) {
      const s = toStory(raw, feed);
      if (!s || known.has(s.id) || new Date(s.publishedAt).getTime() < cutoff) continue;
      known.add(s.id);
      fresh.push(s);
    }
  }
  if (fresh.length) await saveStoriesFor(today, [...existing, ...fresh]);
  const failed = results.filter((r) => r.error);
  return {
    feeds: FEEDS.length, ok: FEEDS.length - failed.length, failed: failed.map((f) => `${f.feed.country || f.feed.source}: ${f.error}`),
    added: fresh.length, breaking: fresh.filter((s) => s.breaking).length, ms: Date.now() - started, fresh,
  };
}
