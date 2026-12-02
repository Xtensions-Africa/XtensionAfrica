import "server-only";
import { COUNTRY, REGION_LABEL, countryName, flag, BEAT_LABEL, TYPE_LABEL } from "./taxonomy";
import { allSubscribers, recentStories, getDigestDay, saveDigestDay, day, getStoriesFor, saveStoriesFor } from "./store";
import { linkToken } from "./auth";
import { sendMany, emailLive } from "./mail";

export const SITE = process.env.SITE_URL || "https://xtensions-network.vercel.app";

export function matches(story, prefs) {
  if (!prefs) return false;
  const c = prefs.countries || [];
  const countryOk = c.includes("ALL") || story.countries.some((x) => c.includes(x)) || (story.countries.includes("AF") && prefs.panAfrican !== false);
  if (!countryOk) return false;
  const b = prefs.beats || [];
  const beatOk = !b.length || b.includes("ALL") || story.beats.some((x) => b.includes(x));
  if (!beatOk) return false;
  const t = prefs.types || [];
  if (story.breaking && (t.includes("breaking") || prefs.breakingAlerts)) return true;
  return t.includes(story.type);
}

// Breaking first, then round-robin across countries so one high-volume source can't crowd out the rest.
export function pickFor(sub, stories, cap) {
  const limit = cap ?? (sub.prefs?.format === "headlines" ? 40 : 25);
  const m = stories.filter((s) => matches(s, sub.prefs));
  const out = m.filter((s) => s.breaking).slice(0, 6);
  const buckets = new Map();
  for (const s of m) {
    if (out.includes(s)) continue;
    const k = s.countries[0];
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(s);
  }
  const queues = [...buckets.values()];
  while (out.length < limit && queues.some((q) => q.length)) {
    for (const q of queues) if (q.length && out.length < limit) out.push(q.shift());
  }
  return out;
}

export function dueToday(freq, d = new Date()) {
  const dow = d.getUTCDay(); // 0 Sun .. 6 Sat
  if (freq === "daily") return true;
  if (freq === "weekdays") return dow >= 1 && dow <= 5;
  if (freq === "weekly") return dow === 1;
  return false;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmtDate = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const fmtTime = (d) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " GMT";

function storyRow(s, full) {
  const meta = [s.countries.map((c) => `${flag(c)} ${countryName(c)}`).join(", "), BEAT_LABEL[s.beats[0]] || "", s.source, fmtTime(s.publishedAt)].filter(Boolean).join(" · ");
  return `<tr><td style="padding:14px 0;border-bottom:1px solid #E7E3DA">
    ${s.type !== "news" ? `<div style="font:700 10px/1 Arial,sans-serif;letter-spacing:.1em;color:#8A6D2F;margin-bottom:6px">${esc((TYPE_LABEL[s.type] || "").toUpperCase())}</div>` : ""}
    <a href="${esc(s.link)}" style="font:700 17px/1.35 Georgia,serif;color:#0B0B14;text-decoration:none">${esc(s.title)}</a>
    ${full && s.summary ? `<div style="font:14px/1.55 Arial,sans-serif;color:#3C3C46;margin-top:6px">${esc(s.summary)}</div>` : ""}
    <div style="font:12px/1.4 Arial,sans-serif;color:#7A7A85;margin-top:6px">${esc(meta)}</div>
  </td></tr>`;
}

export function renderDigest(sub, items, { kind = "digest", date = new Date() } = {}) {
  const full = sub.prefs?.format !== "headlines";
  const tok = linkToken(sub.key);
  const unsub = `${SITE}/unsubscribe?t=${tok}`;
  const oneClick = `${SITE}/api/unsubscribe?t=${tok}`;
  const breaking = items.filter((s) => s.breaking);
  const rest = items.filter((s) => !s.breaking);
  const groups = {};
  for (const s of rest) {
    const c = s.countries[0];
    const g = c === "AF" ? "Across Africa" : REGION_LABEL[COUNTRY[c]?.region] || "Across Africa";
    (groups[g] ||= []).push(s);
  }
  const order = ["Across Africa", "West Africa", "East Africa", "Southern Africa", "North Africa", "Central Africa"];
  const nCountries = new Set(items.flatMap((s) => s.countries)).size;
  const heading = kind === "alert" ? "Breaking alert" : sub.prefs?.frequency === "weekly" ? "Your weekly round-up" : "Your daily digest";
  const first = (sub.name || "").split(" ")[0];
  const subject = kind === "alert"
    ? `BREAKING: ${items[0]?.title || "New alert"}`
    : `${heading}: ${items.length} stories from ${nCountries} ${nCountries === 1 ? "country" : "countries"} · ${new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
  const section = (title, list, color = "#00005B") => list.length ? `
    <tr><td style="padding:26px 0 4px"><div style="font:800 12px/1 Arial,sans-serif;letter-spacing:.16em;color:${color};text-transform:uppercase;border-bottom:2px solid ${color};padding-bottom:8px">${esc(title)}</div></td></tr>
    ${list.map((s) => storyRow(s, full)).join("")}` : "";
  const html = `<!doctype html><html><body style="margin:0;background:#F7F5F2">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F5F2"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff">
    <tr><td style="background:#00005B;padding:22px 32px">
      <table role="presentation" width="100%"><tr>
        <td><img src="https://xtensions-africa.vercel.app/logo.png" width="146" height="36" alt="Xtensions Africa" style="display:block;border:0"></td>
        <td align="right" style="font:italic 13px/1 Georgia,serif;color:#C9A45C">Media Network</td></tr></table>
    </td></tr>
    <tr><td style="height:4px;background:#D00000"></td></tr>
    <tr><td style="padding:28px 32px 8px">
      <div style="font:700 11px/1 Arial,sans-serif;letter-spacing:.16em;color:#D00000;text-transform:uppercase">${esc(heading)}</div>
      <div style="font:700 28px/1.2 Georgia,serif;color:#0B0B14;margin-top:10px">${esc(fmtDate(date))}</div>
      <div style="font:14px/1.5 Arial,sans-serif;color:#555;margin-top:8px">${first ? `Good morning ${esc(first)}. ` : ""}${items.length} ${items.length === 1 ? "story" : "stories"} from ${nCountries} ${nCountries === 1 ? "country" : "countries"}, matched to your beats and countries.</div>
    </td></tr>
    <tr><td style="padding:0 32px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${section("Breaking", breaking, "#D00000")}
      ${order.map((g) => section(g, groups[g] || [])).join("")}
    </table></td></tr>
    <tr><td style="background:#0B0B14;padding:24px 32px;font:12px/1.6 Arial,sans-serif;color:#B8B8C2">
      <div style="color:#fff;font-weight:700;letter-spacing:.12em">REACH BEYOND, ALWAYS…</div>
      You're receiving this because you joined the Xtensions Africa Media Network and asked for ${esc(sub.prefs?.frequency || "daily")} updates.
      <br><a href="${SITE}/preferences" style="color:#C9A45C">Manage preferences</a> · <a href="${unsub}" style="color:#C9A45C">Unsubscribe</a> · <a href="${SITE}/account" style="color:#C9A45C">Your data</a>
      <br><br>Xtensions Africa · 11 Purple Street, Accra, Ghana · www.xtensions.live
      <br>Stories link to their original publishers. Xtensions curates; copyright remains with each publisher.
    </td></tr>
  </table></td></tr></table></body></html>`;
  const text = `${heading} — ${fmtDate(date)}\n\n` + items.map((s) => `${s.breaking ? "[BREAKING] " : ""}${s.title}\n${s.countries.map(countryName).join(", ")} · ${s.source}\n${s.link}\n`).join("\n") + `\nManage preferences: ${SITE}/preferences\nUnsubscribe: ${unsub}`;
  return { subject, html, text, unsubscribeUrl: oneClick };
}

// Daily run: build and (if email is live) send digests to everyone due today.
export async function runDigests({ send = true, force = false } = {}) {
  const today = day();
  const rec = await getDigestDay(today);
  const subs = (await allSubscribers()).filter((s) => s.status === "active");
  const s24 = await recentStories(24);
  const s7d = await recentStories(24 * 7);
  const out = [];
  let skippedEmpty = 0, notDue = 0, already = 0;
  for (const sub of subs) {
    const f = sub.prefs?.frequency || "daily";
    if (!dueToday(f)) { notDue++; continue; }
    if (rec.users[sub.key] && !force) { already++; continue; }
    const items = pickFor(sub, f === "weekly" ? s7d : s24);
    if (!items.length) { skippedEmpty++; continue; }
    const msg = renderDigest(sub, items);
    rec.users[sub.key] = { ids: items.map((s) => s.id), subject: msg.subject, at: new Date().toISOString(), delivered: send && emailLive ? "email" : "dashboard" };
    out.push({ to: sub.email, ...msg });
  }
  const res = send ? await sendMany(out) : { mode: "dry-run", sent: 0, failed: 0 };
  if (send) await saveDigestDay(today, rec);
  return { subscribers: subs.length, built: out.length, notDue, skippedEmpty, already, stories24h: s24.length, ...res };
}

// Breaking alerts for newly flagged stories (admin "publish & alert" or ingested breaking items).
export async function sendBreakingAlerts(stories) {
  const fresh = stories.filter((s) => s.breaking && !s.alerted);
  if (!fresh.length) return { alerts: 0, recipients: 0 };
  const subs = (await allSubscribers()).filter((s) => s.status === "active");
  const today = day();
  const rec = await getDigestDay(today);
  const msgs = [];
  for (const sub of subs) {
    const p = sub.prefs || {};
    if (!(p.breakingAlerts || p.frequency === "breaking")) continue;
    const items = fresh.filter((s) => matches(s, { ...p, types: [...(p.types || []), "breaking"] }));
    if (!items.length) continue;
    const m = renderDigest(sub, items, { kind: "alert" });
    (rec.alerts[sub.key] ||= []).push(...items.map((s) => s.id));
    msgs.push({ to: sub.email, ...m });
  }
  const res = await sendMany(msgs);
  // mark alerted
  const ids = new Set(fresh.map((s) => s.id));
  const list = await getStoriesFor(today);
  await saveStoriesFor(today, list.map((s) => (ids.has(s.id) ? { ...s, alerted: true } : s)));
  await saveDigestDay(today, rec);
  return { alerts: fresh.length, recipients: msgs.length, ...res };
}

// Find the stories behind a saved digest (for the dashboard / web view).
export async function storiesByIds(ids, days = 8) {
  const all = await recentStories(24 * days);
  const map = new Map(all.map((s) => [s.id, s]));
  return ids.map((i) => map.get(i)).filter(Boolean);
}
