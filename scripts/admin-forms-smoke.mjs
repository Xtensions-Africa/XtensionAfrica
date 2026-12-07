// Submits real back-office forms. node scripts/admin-forms-smoke.mjs
import { createSession } from "../lib/portal/auth.js";
import { query, closePool } from "../lib/portal/db.js";
const BASE = process.env.BASE || "http://localhost:3100";
const uniq = Date.now().toString(36);
const tag = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) process.exitCode = 1; };
const mk = async (role) => { const u = (await query("INSERT INTO users(name,email,staff_role) VALUES ($1,$2,$3) RETURNING id", [`${role} f`, `${role}.f.${uniq}@example.test`, role])).rows[0]; return createSession(u.id); };
const tok = await mk("admin");
const get = async (p) => { const r = await fetch(BASE + p, { headers: { cookie: `xp_s=${tok}` }, redirect: "manual" }); return r.text(); };
const attr = (t, a) => { const m = new RegExp(`${a}=(?:"([^"]*)"|'([^']*)')`).exec(t); return m ? (m[1] ?? m[2]) : undefined; };
const post = async (path, html, pick, values) => {
  const forms = [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]);
  const f = forms.find(pick); if (!f) throw new Error("form not found on " + path);
  const fd = new FormData();
  for (const h of f.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = attr(h[0], "name"); if (n && !(n in values)) fd.append(n, (attr(h[0], "value") || "").replace(/&quot;/g, '"').replace(/&amp;/g, "&")); }
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie: `xp_s=${tok}` }, redirect: "manual" });
  return decodeURIComponent(r.headers.get("location") || "");
};

// settings: change slot length, then bad value is rejected with a message, then restore
let html = await get("/admin/settings");
const rules = (f) => f.includes('name="slot_length_min"');
const base = { slot_length_min: "30", hold_minutes: "15", no_show_grace_min: "15", org_deposit_pct: "50", pass_credits: "5", pass_price: "1500", pass_valid_days: "180" };
let loc = await post("/admin/settings", html, rules, base); tag(/ok=Settings saved/.test(loc), `settings save -> ${loc}`);
tag(Number((await query("SELECT value FROM studio_settings WHERE key='slot_length_min'")).rows[0].value) === 30, "slot length stored as 30");
loc = await post("/admin/settings", html, rules, { ...base, slot_length_min: "3" }); tag(/e=slot_length_min must be/.test(loc), `invalid slot length -> ${loc}`);
loc = await post("/admin/settings", html, rules, { ...base, pass_price: "abc" }); tag(/e=Enter the pass price in cedis/.test(loc), `bad pass price -> ${loc}`);
loc = await post("/admin/settings", html, rules, { ...base, slot_length_min: "60", pass_price: "1500.50" });
tag((await query("SELECT value FROM studio_settings WHERE key='pass_price_p'")).rows[0].value === 150050, "pass price 1500.50 stored as 150050 pesewas");

// add a service with a student price
loc = await post("/admin/settings", html, (f) => f.includes('name="studentPrice"') && f.includes(">Add<"), { id: "", name: `Smoke ${uniq}`, format: "audio", duration: "45", price: "400", studentPrice: "350", active: "yes" });
const s = (await query("SELECT * FROM services WHERE name=$1", [`Smoke ${uniq}`])).rows[0];
tag(s && s.price_p === 40000 && s.student_price_p === 35000 && s.duration_min === 45, `new service saved (${s?.price_p}/${s?.student_price_p})`);
loc = await post("/admin/settings", html, (f) => f.includes('name="studentPrice"') && f.includes(">Add<"), { id: "", name: "Bad", format: "audio", duration: "60", price: "300", studentPrice: "350", active: "yes" });
tag(/e=The student price can't be higher/.test(loc), `student > standard rejected -> ${loc}`);

// opening hours: close Sundays, open Tue 10-12
const hours = {}; for (let d = 0; d < 7; d++) { hours[`opens${d}`] = "09:00"; hours[`closes${d}`] = "18:00"; if (d >= 1 && d <= 6) hours[`open${d}`] = "yes"; }
loc = await post("/admin/settings", html, (f) => f.includes('name="open0"'), hours); tag(/ok=Opening hours saved/.test(loc), "opening hours saved");
tag((await query("SELECT COUNT(*)::int n FROM opening_hours")).rows[0].n === 6, "six open days stored");
loc = await post("/admin/settings", html, (f) => f.includes('name="open0"'), { ...hours, open2: "yes", opens2: "12:00", closes2: "10:00" }); tag(/e=Opening hours need/.test(loc), "closing before opening rejected");

// blackout + clash warning, calendar shows it
const acct = (await query("SELECT id FROM accounts WHERE status='active' LIMIT 1")).rows[0];
const svc = (await query("SELECT id FROM services WHERE active AND duration_min=60 LIMIT 1")).rows[0];
const day = new Date(Date.UTC(2033, 0, 4 + (Date.now() % 30) * 7)).toISOString().slice(0, 10);
const { staffCreateBooking } = await import("../lib/portal/bookings.js");
const { loadScope } = await import("../lib/portal/policy.js");
const adminId = (await query("SELECT id FROM users WHERE email=$1", [`admin.f.${uniq}@example.test`])).rows[0].id;
await staffCreateBooking(await loadScope(adminId), acct.id, { serviceId: svc.id, startsAt: new Date(`${day}T10:00:00Z`), confirmed: true });
html = await get(`/admin/calendar?date=${day}`);
loc = await post("/admin/calendar", html, (f) => f.includes('name="reason"'), { date: day, from: "09:00", to: "12:00", reason: "Smoke close", back: `/admin/calendar?date=${day}` });
tag(/ok=Blackout added, but 1 existing booking/.test(loc), `blackout warns about clash -> ${loc}`);
html = await get(`/admin/calendar?date=${day}`);
tag(html.includes("Smoke close") && html.includes("Check in"), "calendar shows blackout and the booking with a check-in button");
loc = await post("/admin/calendar", html, (f) => f.includes(">Check in<"), { back: `/admin/calendar?date=${day}` });
tag(/ok=Checked in/.test(loc), `check-in -> ${loc}`);
html = await get(`/admin/calendar?date=${day}`); tag(html.includes("Complete"), "after check-in the Complete button appears");
await closePool();
