// Storage layer: private Vercel Blob in production, local files when no Blob store is configured (dev).
import "server-only";
import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const useBlob = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const LOCAL = path.join(process.cwd(), ".data");
let blobMod;
async function blob() {
  if (!blobMod) blobMod = await import("@vercel/blob");
  return blobMod;
}

export async function getJSON(p, fallback = null) {
  try {
    if (useBlob) {
      const { get } = await blob();
      const r = await get(p, { access: "private", useCache: false });
      if (!r || r.statusCode !== 200 || !r.stream) return fallback;
      return JSON.parse(await new Response(r.stream).text());
    }
    return JSON.parse(await fs.readFile(path.join(LOCAL, p), "utf8"));
  } catch (e) {
    if (e?.code !== "ENOENT" && !/not found/i.test(String(e?.message))) console.error("getJSON", p, e?.message);
    return fallback;
  }
}

export async function putJSON(p, obj) {
  const body = JSON.stringify(obj);
  if (useBlob) {
    const { put } = await blob();
    await put(p, body, { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json", cacheControlMaxAge: 60 });
    return;
  }
  const f = path.join(LOCAL, p);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, body);
}

export async function remove(p) {
  if (useBlob) {
    const { del } = await blob();
    try { await del(p); } catch (e) { console.error("del", p, e?.message); }
    return;
  }
  await fs.rm(path.join(LOCAL, p), { force: true });
}

export async function listPaths(prefix) {
  if (useBlob) {
    const { list } = await blob();
    const out = [];
    let cursor;
    do {
      const r = await list({ prefix, cursor, limit: 1000 });
      out.push(...r.blobs.map((b) => b.pathname));
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    return out;
  }
  const dir = path.join(LOCAL, prefix);
  try {
    return (await fs.readdir(dir)).map((f) => prefix + f);
  } catch {
    return [];
  }
}

export const storageMode = useBlob ? "Vercel Blob (private)" : "Local files (development)";

// ---------- subscribers ----------
export function keyFor(email) {
  return crypto.createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex").slice(0, 32);
}
export const subPath = (key) => `subscribers/${key}.json`;
export async function getSubscriber(key) {
  if (!/^[a-f0-9]{32}$/.test(key || "")) return null;
  return getJSON(subPath(key));
}
export async function saveSubscriber(s) {
  s.updatedAt = new Date().toISOString();
  await putJSON(subPath(s.key), s);
}
export async function allSubscribers() {
  const paths = await listPaths("subscribers/");
  const out = [];
  for (let i = 0; i < paths.length; i += 20) {
    const chunk = await Promise.all(paths.slice(i, i + 20).map((p) => getJSON(p)));
    out.push(...chunk.filter(Boolean));
  }
  return out;
}

// ---------- stories (one file per UTC day) ----------
export const day = (d = new Date()) => new Date(d).toISOString().slice(0, 10);
export function daysBack(n) {
  return Array.from({ length: n }, (_, i) => day(Date.now() - i * 86400000));
}
export async function getStoriesFor(date) {
  return (await getJSON(`stories/${date}.json`, { items: [] })).items || [];
}
export async function saveStoriesFor(date, items) {
  await putJSON(`stories/${date}.json`, { date, items });
}
export async function recentStories(hours = 24) {
  const days = daysBack(Math.ceil(hours / 24) + 1);
  const cutoff = Date.now() - hours * 3600000;
  const lists = await Promise.all(days.map(getStoriesFor));
  const seen = new Set();
  return lists.flat().filter((s) => {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    if (s.summary) s.summary = s.summary.replace(/\s*The post .{5,300}? appeared first on .{3,80}?\.?\s*$/i, "");
    return new Date(s.publishedAt).getTime() >= cutoff;
  }).sort((a, b) => (b.breaking - a.breaking) || new Date(b.publishedAt) - new Date(a.publishedAt));
}

// ---------- run log / digests ----------
export async function logRun(entry) {
  const log = await getJSON("meta/runs.json", { runs: [] });
  log.runs.unshift({ at: new Date().toISOString(), ...entry });
  log.runs = log.runs.slice(0, 40);
  await putJSON("meta/runs.json", log);
}
export async function getRuns() {
  return (await getJSON("meta/runs.json", { runs: [] })).runs;
}
export async function getDigestDay(date) {
  return getJSON(`digests/${date}.json`, { date, users: {}, alerts: {} });
}
export async function saveDigestDay(date, data) {
  await putJSON(`digests/${date}.json`, data);
}
