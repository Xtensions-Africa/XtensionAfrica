// Back-office pages over HTTP, one real session per staff role. node scripts/admin-smoke.mjs
import { createSession } from "../lib/portal/auth.js";
import { query, closePool } from "../lib/portal/db.js";
const BASE = process.env.BASE || "http://localhost:3100";
const uniq = Date.now().toString(36);
const tag = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) process.exitCode = 1; };
const mk = async (role) => { const u = (await query("INSERT INTO users(name,email,staff_role) VALUES ($1,$2,$3) RETURNING id", [`${role} person`, `${role}.${uniq}@example.test`, role])).rows[0]; return createSession(u.id); };
const get = async (p, t) => { const r = await fetch(BASE + p, { headers: t ? { cookie: `xp_s=${t}` } : {}, redirect: "manual" }); return { status: r.status, text: await r.text(), loc: r.headers.get("location") }; };

const T = { admin: await mk("admin"), accounts: await mk("accounts"), producer: await mk("producer"), assistant: await mk("assistant") };
const client = (await query("INSERT INTO users(name,email) VALUES ('Client Person',$1) RETURNING id", [`client.${uniq}@example.test`])).rows[0];
const ct = await createSession(client.id);
const acct = (await query("INSERT INTO accounts(type,name) VALUES ('individual','Smoke Client') RETURNING id")).rows[0];
await query("INSERT INTO account_members(account_id,user_id,role) VALUES ($1,$2,'owner')", [acct.id, client.id]);
await query("INSERT INTO account_services(account_id,service) VALUES ($1,'studio')", [acct.id]);

const pages = ["/admin/calendar", "/admin/bookings", "/admin/clients", "/admin/verification", "/admin/invoices", "/admin/settings"];
const allow = {
  admin: pages, accounts: ["/admin/bookings", "/admin/clients", "/admin/verification", "/admin/invoices"],
  producer: ["/admin/calendar", "/admin/bookings"], assistant: ["/admin/calendar"],
};
for (const role of Object.keys(T)) {
  for (const p of pages) {
    const r = await get(p, T[role]);
    const want = allow[role].includes(p) ? 200 : 403;
    tag(r.status === want, `${role} ${p} -> ${r.status} (want ${want})`);
  }
}
tag((await get("/admin/calendar", ct)).status === 307, "client on /admin/calendar -> redirected to portal");
tag((await get("/admin/calendar", null)).status === 307, "signed-out /admin/calendar -> login");
const staffPortal = await get("/portal", T.accounts); tag(staffPortal.status === 307 && /admin\/bookings/.test(staffPortal.loc), `accounts staff at /portal -> ${staffPortal.loc}`);
const staffPortal2 = await get("/portal", T.producer); tag(/admin\/calendar/.test(staffPortal2.loc || ""), "producer at /portal -> calendar");
const cal = await get("/admin/calendar", T.assistant); tag(cal.status === 200 && !cal.text.includes("Close the studio"), "assistant calendar has no blackout controls");
const bk = await get("/admin/bookings", T.producer); tag(bk.status === 200 && !/<th class="r">Price/.test(bk.text), "producer bookings table has no price column");
const cl = await get(`/admin/clients/${acct.id}`, T.accounts); tag(cl.status === 200 && cl.text.includes("Smoke Client"), "client detail renders");
tag((await get(`/admin/clients/${acct.id}`, T.producer)).status === 403, "producer cannot open client detail");
tag((await get("/admin/clients/00000000-0000-0000-0000-000000000000", T.accounts)).status === 404, "unknown client -> 404");
const st = await get("/admin/settings", T.admin); tag(st.text.includes("Opening hours") && st.text.includes("Student (GH₵)"), "settings page shows rates and hours");
const lg = await get("/admin", null); tag(lg.status === 307 && lg.loc?.includes("/admin/login"), "legacy /admin still guards with its own login"); tag((await get("/admin/login", null)).status === 200, "legacy /admin/login still served");
await closePool();
