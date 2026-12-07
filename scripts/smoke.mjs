// Hits the running app with real sessions. BASE=http://localhost:3100 DATABASE_URL=... node scripts/smoke.mjs
import crypto from "node:crypto";
import { signUp, createSession } from "../lib/portal/auth.js";
import { loadScope } from "../lib/portal/policy.js";
import { bookForClient } from "../lib/portal/bookings.js";
import { payForBooking } from "../lib/portal/checkout.js";
import { query, closePool } from "../lib/portal/db.js";

const BASE = process.env.BASE || "http://localhost:3100";
const uniq = Date.now().toString(36);
const tag = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) process.exitCode = 1; };
const get = async (path, token) => {
  const r = await fetch(BASE + path, { headers: token ? { cookie: `xp_s=${token}` } : {}, redirect: "manual" });
  return { status: r.status, text: r.headers.get("content-type")?.includes("pdf") ? "" : await r.text(), type: r.headers.get("content-type"), loc: r.headers.get("location") };
};

const svc = (await query("SELECT * FROM services WHERE active ORDER BY price_p LIMIT 1")).rows[0];
const day = new Date(Date.UTC(2031, 5, 3 + (Date.now() % 50) * 7)).toISOString().slice(0, 10);   // a Tuesday-ish, varies per run
const wd = new Date(day + "T00:00:00Z").getUTCDay();

// ---- a student with a booking ----
const { user, account } = await signUp({ name: "Ama Mensah", email: `ama.${uniq}@example.test`, password: "smoke-pass-1", kind: "student" });
const token = await createSession(user.id);
const scope = await loadScope(user.id);
const hours = (await query("SELECT * FROM opening_hours WHERE weekday=$1 LIMIT 1", [wd])).rows[0];
if (!hours) { console.log("no opening hours for weekday", wd); process.exit(1); }
const b = await bookForClient(scope, account.id, { serviceId: svc.id, startsAt: new Date(`${day}T10:00:00Z`), guests: 2 });
const pay = await payForBooking(scope, b.id, { channel: "momo" });

const arguments_anon = (p) => p.startsWith("/studio");
for (const [path, expect] of [
  ["/portal", ["Good ", "Ama", "Next session", "Creator Pass", "Amount due"]],
  ["/portal/bookings", ["Upcoming", "pending payment"]],
  [`/portal/bookings/${b.id}`, ["Pay to confirm", "Reschedule", "Run sheet"]],
  [`/portal/bookings/new?service=${svc.id}&date=${day}`, ["Pick a time", "Confirm booking"]],
  ["/portal/pass", ["Creator Pass", "Buy"]],
  ["/portal/billing", ["Invoices and payments", "XA-"]],
  ["/portal/profile", ["Your services", "Student verification", "Consent"]],
  [`/studio/book?service=${svc.id}&date=${day}`, ["Your time and details"], "anon"],
]) {
  const r = await get(path, arguments_anon(path) ? null : token);
  const missing = expect.filter((e) => !r.text.includes(e));
  tag(r.status === 200 && !missing.length, `${path.split("?")[0]} -> ${r.status}${missing.length ? " missing: " + missing.join(", ") : ""}`);
}
// signed-in users hitting the public page are sent into the portal
const pub = await get("/studio/book", token); tag(pub.status === 307 && /portal\/bookings\/new/.test(pub.loc), "signed-in /studio/book redirects to portal");

// ---- webhook over HTTP: bad signature rejected, good one confirms, replay is a no-op ----
const inv = (await query("SELECT * FROM invoices WHERE account_id=$1", [account.id])).rows[0];
const p = (await query("SELECT * FROM payments WHERE reference=$1", [pay.reference])).rows[0];
const body = JSON.stringify({ event: "charge.success", data: { reference: pay.reference, amount: p.amount_p, currency: "GHS", status: "success" } });
const post = (sig) => fetch(BASE + "/api/paystack/webhook", { method: "POST", headers: { "x-paystack-signature": sig }, body }).then(async (r) => [r.status, await r.json()]);
const good = crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(body).digest("hex");
tag((await post("bad"))[0] === 401, "webhook bad signature -> 401");
const r1 = await post(good); tag(r1[0] === 200 && r1[1].result === "processed", "webhook valid -> processed");
const r2 = await post(good); tag(r2[0] === 200 && r2[1].result === "duplicate", "webhook replay -> duplicate");
tag((await query("SELECT status FROM bookings WHERE id=$1", [b.id])).rows[0].status === "confirmed", "booking confirmed after webhook");

const after = await get(`/portal/bookings/${b.id}`, token);
tag(after.text.includes("Confirmed") || after.text.includes("confirmed"), "booking page shows confirmed");
const rec = await fetch(`${BASE}/portal/billing/${inv.id}/receipt`, { headers: { cookie: `xp_s=${token}` } });
const buf = Buffer.from(await rec.arrayBuffer());
tag(rec.status === 200 && buf.subarray(0, 5).toString() === "%PDF-", "receipt PDF served");

// ---- scoping over HTTP ----
const other = await signUp({ name: "Other Person", email: `other.${uniq}@example.test`, password: "smoke-pass-2", kind: "creator" });
const otherTok = await createSession(other.user.id);
tag((await get(`/portal/bookings/${b.id}`, otherTok)).status === 404, "another account's booking -> 404");
tag((await get(`/portal/billing/${inv.id}`, otherTok)).status === 404, "another account's invoice -> 404");
tag((await fetch(`${BASE}/portal/billing/${inv.id}/receipt`, { headers: { cookie: `xp_s=${otherTok}` } })).status === 404, "another account's receipt -> 404");
tag((await get("/portal/bookings", null)).status === 307, "signed-out /portal/bookings -> redirect to login");

// ---- org member without billing gets a real 403 ----
const org = await signUp({ name: "Org Owner", email: `org.${uniq}@example.test`, password: "smoke-pass-3", kind: "organisation", accountName: "Acme" });
const member = await signUp({ name: "Team Member", email: `mem.${uniq}@example.test`, password: "smoke-pass-4", kind: "creator" });
await query("UPDATE accounts SET status='closed' WHERE id=(SELECT account_id FROM account_members WHERE user_id=$1)", [member.user.id]);
await query("DELETE FROM account_members WHERE user_id=$1", [member.user.id]);
await query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'member',false)", [org.account.id, member.user.id]);
const memTok = await createSession(member.user.id);
const bill = await get("/portal/billing", memTok); tag(bill.status === 403, `org_member without billing -> /portal/billing ${bill.status}`);
const dash = await get("/portal", memTok); tag(dash.status === 200 && !dash.text.includes("Amount due"), "org_member dashboard hides amount due");

// ---- journalist signs up through the portal and gets a feed card ----
const j = await signUp({ name: "Kwame J", email: `j.${uniq}@example.test`, password: "smoke-pass-5", kind: "journalist" });
const jd = await get("/portal", await createSession(j.user.id));
tag(jd.status === 200 && jd.text.includes("Your news feed") && !jd.text.includes("Next session"), "journalist dashboard shows feed card, no studio cards");
await closePool();
