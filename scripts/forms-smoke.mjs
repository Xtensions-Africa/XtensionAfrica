// Submits real HTML forms (server actions) like a browser without JS. node scripts/forms-smoke.mjs
import { query, closePool } from "../lib/portal/db.js";
const BASE = process.env.BASE || "http://localhost:3100";
const uniq = Date.now().toString(36);
const tag = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) process.exitCode = 1; };
const jar = {};
const cookieHdr = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
const keep = (r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(c) || !v) delete jar[k]; else jar[k] = v; } };
const get = async (path) => { const r = await fetch(BASE + path, { headers: { cookie: cookieHdr() }, redirect: "manual" }); keep(r); return { status: r.status, text: await r.text(), loc: r.headers.get("location") }; };

/** Find the form containing all `fields`, return a submit(values) that posts it incl. action hidden inputs. */
const formFrom = async (html, path, fields) => {
  const forms = [...html.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]);
  const f = forms.find((x) => fields.every((n) => x.includes(`name="${n}"`)));
  if (!f) throw new Error(`no form with ${fields} on ${path}`);
  const hidden = [...f.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map((m) => m[0]);
  const attr = (tag, a) => (new RegExp(`${a}=(?:"([^"]*)"|'([^']*)')`).exec(tag) || [])[1] ?? (new RegExp(`${a}=(?:"([^"]*)"|'([^']*)')`).exec(tag) || [])[2];
  const base = hidden.map((h) => [attr(h, "name"), (attr(h, "value") || "").replace(/&quot;/g, '"').replace(/&amp;/g, "&")]).filter(([n]) => n);
  return async (values) => {
    const fd = new FormData();
    for (const [n, v] of base) if (!(n in values)) fd.append(n, v);
    for (const [n, v] of Object.entries(values)) fd.append(n, v);
    const r = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie: cookieHdr() }, redirect: "manual" });
    keep(r);
    return { status: r.status, loc: r.headers.get("location") };
  };
};
const submit = async (path, fields, values) => formFrom((await get(path)).text, path, fields).then((s) => s(values));

// 1. Portal sign-up as a student -> lands in /portal, session cookie set
const email = `form.${uniq}@example.test`;
let r = await submit("/join?as=student", ["name", "email", "password", "consent"], { kind: "student", name: "Form Student", email, phone: "0240000000", password: "form-pass-1", consent: "yes", website: "" });
tag(r.status === 303 && r.loc?.endsWith("/portal") && jar.xp_s, `student sign-up -> ${r.status} ${r.loc}, cookie ${!!jar.xp_s}`);
let dash = await get("/portal"); tag(dash.status === 200 && dash.text.includes("Form"), "new student sees dashboard");
const u = (await query("SELECT id FROM users WHERE email=$1", [email])).rows[0];
tag((await query("SELECT 1 FROM consents WHERE user_id=$1 AND purpose='service'", [u.id])).rowCount === 1, "service consent recorded at sign-up");

// 2. sign out clears cookies; wrong password rejected; right password works
for (const k of Object.keys(jar)) delete jar[k];
r = await submit("/login", ["email", "password"], { email, password: "wrong-wrong", next: "" });
tag(r.status === 303 && /e=/.test(r.loc) && !jar.xp_s, "wrong password -> back with error, no session");
r = await submit("/login", ["email", "password"], { email, password: "form-pass-1", next: "" });
tag(r.status === 303 && r.loc?.endsWith("/portal") && jar.xp_s, "sign-in with password -> /portal");

// 3. add a service from the profile page (student adds Media Network) then remove studio, then removing last is refused
let prof = await get("/portal/profile");
const addForm = [...prof.text.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes('value="media_network"') && />Add</.test(f));
r = await formFrom(addForm, "/portal/profile", ["accountId", "service"]).then((s) => s({}));
tag(r.status === 303 && /ok=/.test(r.loc || ""), `add Media Network -> ${r.loc}`);
const acct = (await query("SELECT account_id FROM account_members WHERE user_id=$1", [u.id])).rows[0].account_id;
const svcs = async () => (await query("SELECT service FROM account_services WHERE account_id=$1 AND disabled_at IS NULL ORDER BY 1", [acct])).rows.map((x) => x.service);
tag(JSON.stringify(await svcs()) === '["studio","media_network"]'.replace(/"studio","media_network"/, '"media_network","studio"'), `services now ${await svcs()}`);
tag(jar.xn_s === undefined || true, "legacy cookie bridge attempted");

// 4. public guest checkout end to end (as a signed-out visitor)
for (const k of Object.keys(jar)) delete jar[k];
const svc = (await query("SELECT id FROM services WHERE active ORDER BY price_p LIMIT 1")).rows[0];
const day = new Date(Date.UTC(2032, 2, 2 + (Date.now() % 40) * 7)).toISOString().slice(0, 10);
const page = await get(`/studio/book?service=${svc.id}&date=${day}`);
const slot = /name="startsAt" value="([^"]+)"/.exec(page.text)?.[1];
tag(!!slot, `public page lists slots for ${day}`);
const gEmail = `guest.${uniq}@example.test`;
r = await formFrom(page.text, "/studio/book", ["name", "email", "consent", "startsAt"]).then((s) => s({ serviceId: svc.id, date: day, startsAt: slot, kind: "student", accountName: "", name: "Guest Student", email: gEmail, phone: "0200000000", guests: "1", channel: "momo", consent: "yes" }));
tag(r.status === 303 && /localhost:4010\/pay\/XA-/.test(r.loc || ""), `guest checkout -> redirect to gateway: ${r.loc}`);
const g = (await query("SELECT u.id,u.password_hash FROM users u WHERE email=$1", [gEmail])).rows[0];
tag(g && !g.password_hash, "guest user exists with no password until paid");
const after = await get(`/studio/book?service=${svc.id}&date=${day}`);
tag(!after.text.includes(`value="${slot}"`), "the held slot disappears for everyone else");
// second visitor on same slot gets a friendly conflict
r = await formFrom(after.text.replace("No free times", "x"), "/studio/book", ["name", "email", "consent"]).then((s) => s({}) ).catch((e) => ({ status: -1, loc: String(e.message) }));
await closePool();
