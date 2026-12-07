import { describe, it, expect, afterAll, beforeAll, beforeEach } from "vitest";
import { query, closePool, makeAccount, makeUser, makeService, futureDay, setHours, slotAt } from "./helpers.js";
import { loadScope } from "../lib/portal/policy.js";
import * as admin from "../lib/portal/admin.js";
import { staffCreateBooking, checkIn, completeBooking, rescheduleBooking, cancelBooking, markNoShow } from "../lib/portal/bookings.js";
import { setMailTransport } from "../lib/portal/mail.js";
import { freeSlots } from "../lib/portal/slots.js";
import { createInvoice } from "../lib/portal/invoices.js";
import { tx } from "../lib/portal/db.js";

afterAll(closePool);
const staff = async (role) => loadScope((await makeUser({ staff_role: role })).id);
let svc, S, mails;
beforeAll(async () => {
  svc = await makeService({ price_p: 45000, student_price_p: 35000 });
  S = { admin: await staff("admin"), accounts: await staff("accounts"), producer: await staff("producer"), assistant: await staff("assistant") };
});
beforeEach(async () => { await setHours(); mails = []; setMailTransport(async (m) => { mails.push(m); }); });
const denied = (p) => expect(p).rejects.toMatchObject({ status: 403 });

describe("role gates", () => {
  it("only the right staff reach each area; clients never do", async () => {
    const client = await loadScope((await makeAccount()).owner.id);
    const day = futureDay(2);
    for (const who of [client]) {
      await denied(admin.calendarRange(who, day));
      await denied(admin.adminBookings(who));
      await denied(admin.listClients(who));
      await denied(admin.listInvoicesAdmin(who));
      await denied(admin.updateSettings(who, { slot_length_min: 30 }));
    }
    await denied(admin.listClients(S.producer));          // clients: accounts/admin
    await denied(admin.listClients(S.assistant));
    await denied(admin.adminBookings(S.assistant));       // assistant: day schedule + check-in only
    await denied(admin.listInvoicesAdmin(S.producer));
    await denied(admin.listInvoicesAdmin(S.assistant));
    await denied(admin.updateSettings(S.accounts, { slot_length_min: 30 }));   // settings: admin only
    await denied(admin.upsertService(S.producer, { name: "x", format: "audio", durationMin: 60, pricePesewas: 100 }));
    await denied(admin.setOpeningHours(S.accounts, []));
    await denied(admin.addBlackout(S.assistant, { startsAt: slotAt(day, "10:00"), endsAt: slotAt(day, "11:00") }));
    await denied(admin.sendInvoiceReminder(S.producer, "00000000-0000-0000-0000-000000000000"));
    await expect(admin.calendarRange(S.assistant, day)).resolves.toBeTruthy();
    await expect(admin.listClients(S.accounts)).resolves.toBeTruthy();
    await expect(admin.adminBookings(S.producer)).resolves.toBeTruthy();
  });
});

describe("calendar", () => {
  it("shows bookings and blackouts; assistants get no prices and no contact details", async () => {
    const { account, owner } = await makeAccount();
    const day = futureDay(2);
    const b = await staffCreateBooking(S.producer, account.id, { serviceId: svc.id, startsAt: slotAt(day, "10:00"), confirmed: true });
    await admin.addBlackout(S.producer, { startsAt: slotAt(day, "15:00"), endsAt: slotAt(day, "17:00"), reason: "Maintenance" });
    const cal = await admin.calendarRange(S.producer, day, 1);
    const row = cal.bookings.find((x) => x.id === b.id);
    expect(row).toMatchObject({ account_name: account.name, status: "confirmed", price_p: 45000 });
    expect(cal.blackouts).toHaveLength(1);
    const a = (await admin.calendarRange(S.assistant, day, 1)).bookings.find((x) => x.id === b.id);
    expect(a.account_name).toBe(account.name);
    expect(a.price_p).toBeUndefined();
    expect(JSON.stringify(a)).not.toContain(owner.email);
  });
  it("hides cancelled bookings", async () => {
    const { account } = await makeAccount();
    const day = futureDay(2);
    const b = await staffCreateBooking(S.producer, account.id, { serviceId: svc.id, startsAt: slotAt(day, "09:00"), confirmed: true });
    await cancelBooking(S.producer, b.id);
    expect((await admin.calendarRange(S.producer, day, 1)).bookings.find((x) => x.id === b.id)).toBeUndefined();
  });
  it("a blackout removes slots, reports clashing bookings without cancelling them, and can be lifted", async () => {
    const { account } = await makeAccount();
    const day = futureDay(2);
    const b = await staffCreateBooking(S.producer, account.id, { serviceId: svc.id, startsAt: slotAt(day, "11:00"), confirmed: true });
    const r = await admin.addBlackout(S.producer, { startsAt: slotAt(day, "10:30"), endsAt: slotAt(day, "12:30"), reason: "Event" });
    expect(r.clashingBookingIds).toEqual([b.id]);
    expect((await query("SELECT status FROM bookings WHERE id=$1", [b.id])).rows[0].status).toBe("confirmed");
    const hrs = (await freeSlots(day, svc)).map((d) => d.toISOString().slice(11, 16));
    expect(hrs).not.toContain("10:00"); expect(hrs).not.toContain("12:00"); expect(hrs).toContain("13:00");
    await admin.removeBlackout(S.producer, r.blackout.id);
    expect((await freeSlots(day, svc)).map((d) => d.toISOString().slice(11, 16))).toContain("13:00");
    await expect(admin.addBlackout(S.producer, { startsAt: slotAt(day, "12:00"), endsAt: slotAt(day, "11:00") })).rejects.toMatchObject({ status: 400 });
  });
  it("check-in then complete creates the episode; assistants can check in but not complete", async () => {
    const { account } = await makeAccount();
    const b = await staffCreateBooking(S.admin, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "14:00"), confirmed: true });
    await checkIn(S.assistant, b.id);
    await denied(completeBooking(S.assistant, b.id));
    const { episodeId } = await completeBooking(S.producer, b.id);
    expect(episodeId).toBeTruthy();
  });
});

describe("bookings management", () => {
  it("producers see bookings but no payment details; accounts and admin do", async () => {
    const { account } = await makeAccount();
    const b = await staffCreateBooking(S.producer, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "09:00"), confirmed: true });
    const p = (await admin.adminBookings(S.producer, { q: account.name })).find((x) => x.id === b.id);
    expect(p.price_p).toBeUndefined(); expect(p.deposit_p).toBeUndefined();
    const a = (await admin.adminBookings(S.accounts, { q: account.name })).find((x) => x.id === b.id);
    expect(a.price_p).toBe(45000);
  });
  it("filters by status; staff can move, cancel and no-show", async () => {
    const { account } = await makeAccount();
    const day = futureDay(2);
    const b = await staffCreateBooking(S.admin, account.id, { serviceId: svc.id, startsAt: slotAt(day, "09:00"), confirmed: true });
    const moved = await rescheduleBooking(S.producer, b.id, slotAt(day, "12:00"));
    expect(moved.starts_at).toEqual(slotAt(day, "12:00"));
    await denied(rescheduleBooking(S.assistant, b.id, slotAt(day, "13:00")));
    await expect(markNoShow(S.producer, b.id, { now: slotAt(day, "12:30") })).resolves.toMatchObject({ status: "no_show" });
    expect((await admin.adminBookings(S.admin, { status: "no_show", q: account.name })).map((x) => x.id)).toContain(b.id);
    expect((await admin.adminBookings(S.admin, { status: "confirmed", q: account.name })).map((x) => x.id)).not.toContain(b.id);
  });
  it("lists accounts that can be booked, and flags a cancelled paid booking for refund review", async () => {
    const studio = await makeAccount({ services: ["studio"] }), media = await makeAccount({ services: ["media_network"] });
    const ids = (await admin.bookableAccounts(S.producer)).map((a) => a.id);
    expect(ids).toContain(studio.account.id); expect(ids).not.toContain(media.account.id);
    const b = await staffCreateBooking(S.admin, studio.account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "16:00"), confirmed: true });
    await cancelBooking(S.admin, b.id, { reason: "client asked" });
    expect((await admin.adminBookings(S.accounts, { q: studio.account.name })).find((x) => x.id === b.id).refund_review).toBe(true);
  });
});

describe("clients", () => {
  it("search and detail show members, bookings, invoices and passes to accounts staff", async () => {
    const member = await makeUser();
    const { account, owner } = await makeAccount({ type: "organisation", members: [{ user: member }] });
    const b = await staffCreateBooking(S.admin, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00"), confirmed: true });
    await tx((db) => createInvoice(db, { accountId: account.id, kind: "booking", lines: [{ description: "s", unit_p: 100, booking_id: b.id }] }));
    expect((await admin.listClients(S.accounts, { q: owner.email })).map((c) => c.id)).toContain(account.id);
    const c = await admin.getClient(S.accounts, account.id);
    expect(c.members.map((m) => m.email).sort()).toEqual([owner.email, member.email].sort());
    expect(c.bookings).toHaveLength(1); expect(c.invoices).toHaveLength(1);
    await expect(admin.getClient(S.accounts, "00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ status: 404 });
  });
});

describe("settings", () => {
  it("validates and applies slot length, which changes the slots offered", async () => {
    await admin.updateSettings(S.admin, { slot_length_min: 30 });
    const day = futureDay(2);
    expect((await freeSlots(day, svc)).length).toBe(17);   // 09:00-18:00 every 30 min for a 60 min session
    await admin.updateSettings(S.admin, { slot_length_min: 60 });
    expect((await freeSlots(day, svc)).length).toBe(9);
    await expect(admin.updateSettings(S.admin, { slot_length_min: 5 })).rejects.toMatchObject({ status: 400 });
    await expect(admin.updateSettings(S.admin, { slot_length_min: 45.5 })).rejects.toMatchObject({ status: 400 });
    await expect(admin.updateSettings(S.admin, { bogus: 1 })).rejects.toMatchObject({ status: 400 });
    expect((await query("SELECT 1 FROM audit_log WHERE action='settings_updated'")).rowCount).toBeGreaterThan(0);
  });
  it("creates and edits services; the student price can't exceed the standard price", async () => {
    const s = await admin.upsertService(S.admin, { name: "Live panel", format: "video", durationMin: 90, pricePesewas: 120000, studentPricePesewas: 35000 });
    expect(s).toMatchObject({ price_p: 120000, student_price_p: 35000, active: true });
    const u = await admin.upsertService(S.admin, { id: s.id, name: "Live panel", format: "video", durationMin: 90, pricePesewas: 100000, studentPricePesewas: null, active: false });
    expect(u).toMatchObject({ price_p: 100000, student_price_p: null, active: false });
    await expect(admin.upsertService(S.admin, { name: "Bad", format: "audio", durationMin: 60, pricePesewas: 1000, studentPricePesewas: 2000 })).rejects.toMatchObject({ status: 400 });
    await expect(admin.upsertService(S.admin, { name: "Bad", format: "podcast", durationMin: 60, pricePesewas: 1000 })).rejects.toMatchObject({ status: 400 });
    await expect(admin.upsertService(S.admin, { id: "00000000-0000-0000-0000-000000000000", name: "x", format: "audio", durationMin: 60, pricePesewas: 1 })).rejects.toMatchObject({ status: 404 });
  });
  it("replaces opening hours atomically and rejects bad ones", async () => {
    await admin.setOpeningHours(S.admin, [{ weekday: 2, opens: "10:00", closes: "14:00" }]);
    const day = futureDay(2);
    expect((await freeSlots(day, svc)).map((d) => d.toISOString().slice(11, 16))).toEqual(["10:00", "11:00", "12:00", "13:00"]);
    expect(await freeSlots(futureDay(3), svc)).toEqual([]);
    await expect(admin.setOpeningHours(S.admin, [{ weekday: 2, opens: "14:00", closes: "10:00" }])).rejects.toMatchObject({ status: 400 });
    await expect(admin.setOpeningHours(S.admin, [{ weekday: 9, opens: "10:00", closes: "11:00" }])).rejects.toMatchObject({ status: 400 });
    expect((await query("SELECT COUNT(*)::int n FROM opening_hours")).rows[0].n).toBe(1);   // failed attempts changed nothing
  });
});

describe("invoices and collections", () => {
  async function inv(kind, status, due) {
    const { account, owner } = await makeAccount();
    const r = await query("INSERT INTO invoices(account_id,number,kind,total_p,status,issued_at,due_at) VALUES ($1,next_invoice_number(),$2,10000,$3,now(),$4) RETURNING id", [account.id, kind, status, due || null]);
    return { id: r.rows[0].id, account, owner };
  }
  it("lists with overdue first, filters, and summarises", async () => {
    const a = await inv("booking", "issued"), b = await inv("deposit", "overdue", new Date(Date.now() - 86400000)), c = await inv("deposit", "paid");
    const all = await admin.listInvoicesAdmin(S.accounts);
    expect(all.findIndex((x) => x.id === b.id)).toBeLessThan(all.findIndex((x) => x.id === a.id));
    expect((await admin.listInvoicesAdmin(S.accounts, { status: "overdue" })).every((x) => x.status === "overdue")).toBe(true);
    expect((await admin.listInvoicesAdmin(S.accounts, { kind: "deposit" })).map((x) => x.id)).toEqual(expect.arrayContaining([b.id, c.id]));
    const sum = await admin.collectionsSummary(S.admin);
    expect(sum.overdue_count).toBeGreaterThanOrEqual(1); expect(sum.open_deposits).toBeGreaterThanOrEqual(1);
  });
  it("sends one reminder per invoice per day, only for unpaid invoices", async () => {
    const o = await inv("booking", "overdue", new Date(Date.now() - 86400000));
    expect(await admin.sendInvoiceReminder(S.accounts, o.id, { today: "2031-01-01" })).toEqual({ sent: true });
    expect(await admin.sendInvoiceReminder(S.accounts, o.id, { today: "2031-01-01" })).toEqual({ sent: false });
    expect(await admin.sendInvoiceReminder(S.accounts, o.id, { today: "2031-01-02" })).toEqual({ sent: true });
    expect(mails).toHaveLength(2);
    expect(mails[0].to).toBe(o.owner.email);
    expect(mails[0].subject).toMatch(/GH₵ 100\.00/);
    const paid = await inv("booking", "paid");
    await expect(admin.sendInvoiceReminder(S.accounts, paid.id)).rejects.toMatchObject({ status: 409 });
    await expect(admin.sendInvoiceReminder(S.accounts, "00000000-0000-0000-0000-000000000000")).rejects.toMatchObject({ status: 404 });
  });
});

import { cedisToPesewas, pesewasToCedis } from "../lib/portal/money.js";
describe("money parsing", () => {
  it("converts cedis text to exact pesewas", () => {
    expect(cedisToPesewas("350")).toBe(35000);
    expect(cedisToPesewas("350.5")).toBe(35050);
    expect(cedisToPesewas("1,200.00")).toBe(120000);
    expect(cedisToPesewas("GH₵ 0.29")).toBe(29);
    expect(cedisToPesewas("19.99")).toBe(1999);     // the classic float trap: 19.99*100 = 1998.9999...
    expect(cedisToPesewas("1.234")).toBeNull();
    expect(cedisToPesewas("-5")).toBeNull();
    expect(cedisToPesewas("abc")).toBeNull();
    expect(cedisToPesewas("")).toBeNull();
    expect(pesewasToCedis(35000)).toBe("350.00");
  });
});
