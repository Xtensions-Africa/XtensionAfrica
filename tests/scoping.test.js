import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { query, closePool, makeUser, makeAccount, makeService } from "./helpers.js";
import { loadScope, requireService } from "../lib/portal/policy.js";
import * as data from "../lib/portal/data.js";
import { addService, removeService } from "../lib/portal/accounts.js";

afterAll(closePool);

const at = (h) => new Date(Date.UTC(2027, 1, 1, h));
let svc;
beforeAll(async () => { svc = await makeService(); });

// Build a full set of records on one account.
async function fixtureFor(account, owner, h) {
  const b = (await query(
    `INSERT INTO bookings(account_id,service_id,starts_at,ends_at,status,format,price_p)
     VALUES ($1,$2,$3,$4,'confirmed','audio',45000) RETURNING id`, [account.id, svc.id, at(h), at(h + 1)])).rows[0];
  const e = (await query("INSERT INTO episodes(booking_id,account_id,title) VALUES ($1,$2,'Ep') RETURNING id", [b.id, account.id])).rows[0];
  const f = (await query("INSERT INTO files(account_id,kind,storage_key) VALUES ($1,'other','k') RETURNING id", [account.id])).rows[0];
  const i = (await query("INSERT INTO invoices(account_id,number,kind,total_p,status) VALUES ($1,next_invoice_number(),'booking',45000,'issued') RETURNING id", [account.id])).rows[0];
  const t = (await query("INSERT INTO threads(account_id,subject_type) VALUES ($1,'general') RETURNING id", [account.id])).rows[0];
  await query("INSERT INTO messages(thread_id,author_id,body,internal) VALUES ($1,$2,'hello client',false)", [t.id, owner.id]);
  await query("INSERT INTO messages(thread_id,author_id,body,internal) VALUES ($1,$2,'INTERNAL note',true)", [t.id, owner.id]);
  return { booking: b.id, episode: e.id, file: f.id, invoice: i.id, thread: t.id };
}

describe("account scoping: a client cannot read another account's records by id", () => {
  let a, b, fa, fb, scopeA;
  beforeAll(async () => {
    a = await makeAccount(); b = await makeAccount();
    fa = await fixtureFor(a.account, a.owner, 9);
    fb = await fixtureFor(b.account, b.owner, 11);
    scopeA = await loadScope(a.owner.id);
  });

  it("reads its own records", async () => {
    expect((await data.getBooking(scopeA, fa.booking)).id).toBe(fa.booking);
    expect((await data.getEpisode(scopeA, fa.episode)).id).toBe(fa.episode);
    expect((await data.getFile(scopeA, fa.file)).id).toBe(fa.file);
    expect((await data.getInvoice(scopeA, fa.invoice)).id).toBe(fa.invoice);
    expect((await data.listMessages(scopeA, fa.thread)).length).toBe(1);
  });

  it.each([
    ["booking", () => data.getBooking(scopeA, fb.booking)],
    ["episode", () => data.getEpisode(scopeA, fb.episode)],
    ["file", () => data.getFile(scopeA, fb.file)],
    ["invoice", () => data.getInvoice(scopeA, fb.invoice)],
    ["messages", () => data.listMessages(scopeA, fb.thread)],
  ])("gets 404 for another account's %s", async (_n, fn) => {
    await expect(fn()).rejects.toMatchObject({ status: 404 });
  });

  it("lists contain only own rows", async () => {
    const bk = await data.listBookings(scopeA);
    expect(bk.every((x) => x.account_id === a.account.id)).toBe(true);
    const inv = await data.listInvoices(scopeA);
    expect(inv.every((x) => x.account_id === a.account.id)).toBe(true);
  });

  it("refuses filtering by an account it does not belong to", async () => {
    await expect(data.listBookings(scopeA, { accountId: b.account.id })).rejects.toMatchObject({ status: 404 });
  });
});

describe("internal messages", () => {
  it("are never returned to clients, but are to producers", async () => {
    const { account, owner } = await makeAccount();
    const member = await makeUser();
    await query("INSERT INTO account_members(account_id,user_id,role) VALUES ($1,$2,'member')", [account.id, member.id]);
    const f = await fixtureFor(account, owner, 13);
    for (const u of [owner, member]) {
      const msgs = await data.listMessages(await loadScope(u.id), f.thread);
      expect(msgs.map((m) => m.body)).toEqual(["hello client"]);
      expect(msgs.some((m) => m.internal)).toBe(false);
    }
    const producer = await makeUser({ staff_role: "producer" });
    const staffMsgs = await data.listMessages(await loadScope(producer.id), f.thread);
    expect(staffMsgs.map((m) => m.body)).toContain("INTERNAL note");
    const assistant = await makeUser({ staff_role: "assistant" });
    await expect(data.listMessages(await loadScope(assistant.id), f.thread)).rejects.toMatchObject({ status: 403 });
  });
});

describe("billing permission", () => {
  it("org_member without can_see_billing gets 403; with the flag, access", async () => {
    const owner = await makeUser();
    const m1 = await makeUser(), m2 = await makeUser();
    const { account } = await makeAccount({ type: "organisation", owner, members: [{ user: m1, can_see_billing: false }, { user: m2, can_see_billing: true }] });
    const f = await fixtureFor(account, owner, 15);

    const s1 = await loadScope(m1.id);
    await expect(data.listInvoices(s1)).rejects.toMatchObject({ status: 403 });
    await expect(data.getInvoice(s1, f.invoice)).rejects.toMatchObject({ status: 403 });
    // They can still see bookings on the account.
    expect((await data.getBooking(s1, f.booking)).id).toBe(f.booking);

    const s2 = await loadScope(m2.id);
    expect((await data.getInvoice(s2, f.invoice)).id).toBe(f.invoice);
    expect((await data.getInvoice(await loadScope(owner.id), f.invoice)).id).toBe(f.invoice);
  });

  it("producers are refused invoices; accounts staff allowed", async () => {
    const { account, owner } = await makeAccount();
    const f = await fixtureFor(account, owner, 16);
    await expect(data.getInvoice(await loadScope((await makeUser({ staff_role: "producer" })).id), f.invoice)).rejects.toMatchObject({ status: 403 });
    expect((await data.getInvoice(await loadScope((await makeUser({ staff_role: "accounts" })).id), f.invoice)).id).toBe(f.invoice);
  });
});

describe("services gate access", () => {
  it("hides studio records and refuses studio routes when studio is off", async () => {
    const { account, owner } = await makeAccount({ services: ["media_network"] });
    const f = await fixtureFor(account, owner, 17);
    const s = await loadScope(owner.id);
    await expect(data.getBooking(s, f.booking)).rejects.toMatchObject({ status: 404 });
    expect(() => requireService(s, account.id, "studio")).toThrowError(/not switched on/);
    expect(() => requireService(s, account.id, "media_network")).not.toThrow();
  });
});

describe("journalist data stays private", () => {
  it("a user reads only their own media profile; there is no list API", async () => {
    const j1 = await makeAccount({ services: ["media_network"] });
    const j2 = await makeAccount({ services: ["media_network"] });
    await query("INSERT INTO media_profiles(user_id,prefs) VALUES ($1,'{\"beats\":[\"politics\"]}'), ($2,'{}')", [j1.owner.id, j2.owner.id]);
    const s1 = await loadScope(j1.owner.id);
    expect((await data.getMyMediaProfile(s1)).user_id).toBe(j1.owner.id);
    expect(Object.keys(data).filter((k) => /media/i.test(k)).sort()).toEqual(["getMediaProfileAsStaff", "getMyMediaProfile"]);
    // A studio-only client cannot read a media profile at all.
    const c = await makeAccount({ services: ["studio"] });
    await expect(data.getMyMediaProfile(await loadScope(c.owner.id))).rejects.toMatchObject({ status: 403 });
    // Staff lookup is admin-only.
    await expect(data.getMediaProfileAsStaff(await loadScope((await makeUser({ staff_role: "producer" })).id), j1.owner.id)).rejects.toMatchObject({ status: 403 });
    expect((await data.getMediaProfileAsStaff(await loadScope((await makeUser({ staff_role: "admin" })).id), j1.owner.id)).user_id).toBe(j1.owner.id);
  });
});

describe("assistant sees no prices", () => {
  it("strips price fields from bookings", async () => {
    const { account, owner } = await makeAccount();
    const f = await fixtureFor(account, owner, 18);
    const b = await data.getBooking(await loadScope((await makeUser({ staff_role: "assistant" })).id), f.booking);
    expect(b.price_p).toBeUndefined();
    expect(b.deposit_p).toBeUndefined();
  });
});

describe("add / remove services", () => {
  it("cannot remove the last service; can after adding another", async () => {
    const { account, owner } = await makeAccount({ services: ["studio"] });
    let s = await loadScope(owner.id);
    await expect(removeService(s, account.id, "studio")).rejects.toMatchObject({ status: 409 });
    await addService(s, account.id, "media_network");
    await removeService(s, account.id, "studio");
    s = await loadScope(owner.id);
    expect([...s.memberships[0].services]).toEqual(["media_network"]);
    await expect(removeService(s, account.id, "media_network")).rejects.toMatchObject({ status: 409 });
  });

  it("re-adding a removed service re-enables it", async () => {
    const { account, owner } = await makeAccount({ services: ["studio", "media_network"] });
    const s = await loadScope(owner.id);
    await removeService(s, account.id, "studio");
    await addService(s, account.id, "studio");
    expect([...(await loadScope(owner.id)).memberships[0].services].sort()).toEqual(["media_network", "studio"]);
  });

  it("two concurrent removals leave one service, never zero", async () => {
    const { account, owner } = await makeAccount({ services: ["studio", "media_network"] });
    const s = await loadScope(owner.id);
    const res = await Promise.allSettled([removeService(s, account.id, "studio"), removeService(s, account.id, "media_network")]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const { rows } = await query("SELECT 1 FROM account_services WHERE account_id=$1 AND disabled_at IS NULL", [account.id]);
    expect(rows).toHaveLength(1);
  });

  it("only the owner may change services, and sponsor/pr are not self-serve", async () => {
    const owner = await makeUser(), member = await makeUser();
    const { account } = await makeAccount({ owner, members: [{ user: member }] });
    await expect(addService(await loadScope(member.id), account.id, "media_network")).rejects.toMatchObject({ status: 403 });
    await expect(addService(await loadScope(owner.id), account.id, "sponsor")).rejects.toMatchObject({ status: 403 });
    const stranger = await makeUser();
    await expect(addService(await loadScope(stranger.id), account.id, "media_network")).rejects.toMatchObject({ status: 404 });
  });
});
