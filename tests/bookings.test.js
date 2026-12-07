import { describe, it, expect, afterAll, beforeAll, beforeEach } from "vitest";
import { query, closePool, makeUser, makeAccount, makeService, futureDay, setHours, slotAt } from "./helpers.js";
import { loadScope } from "../lib/portal/policy.js";
import { priceFor } from "../lib/portal/pricing.js";
import { freeSlots } from "../lib/portal/slots.js";
import {
  bookForClient, cancelBooking, rescheduleBooking, expireHolds, transitionBooking, checkIn, markNoShow,
  completeBooking, staffCreateBooking, confirmBooking,
} from "../lib/portal/bookings.js";
import { tx } from "../lib/portal/db.js";

afterAll(closePool);
let svc;
beforeAll(async () => { svc = await makeService({ price_p: 45000, student_price_p: 35000 }); });
beforeEach(() => setHours());

const book = (scope, accountId, day, hhmm = "10:00", extra = {}) =>
  bookForClient(scope, accountId, { serviceId: svc.id, startsAt: slotAt(day, hhmm), ...extra });

describe("student price", () => {
  const service = { price_p: 45000, student_price_p: 35000 };
  it("unverified student is charged the standard price (with a verify-to-save hint)", () => {
    expect(priceFor(service, { type: "student", student_verified_at: null })).toMatchObject({ price_p: 45000, basis: "standard", verifyToSave_p: 10000 });
  });
  it("verified student gets the student price", () => {
    expect(priceFor(service, { type: "student", student_verified_at: new Date() })).toMatchObject({ price_p: 35000, basis: "student", verifyToSave_p: 0 });
  });
  it("non-student accounts never get it, even with a verified date", () => {
    expect(priceFor(service, { type: "individual", student_verified_at: new Date() }).price_p).toBe(45000);
  });
  it("a service with no student price stays standard", () => {
    expect(priceFor({ price_p: 90000, student_price_p: null }, { type: "student", student_verified_at: new Date() }).price_p).toBe(90000);
  });
  it("a booking by an unverified student snapshots the standard price", async () => {
    const { account, owner } = await makeAccount({ type: "student", verified: false });
    const b = await book(await loadScope(owner.id), account.id, futureDay(2));
    expect(b).toMatchObject({ price_p: 45000, price_basis: "standard", status: "pending_payment" });
    const v = await makeAccount({ type: "student", verified: true });
    const b2 = await book(await loadScope(v.owner.id), v.account.id, futureDay(2));
    expect(b2).toMatchObject({ price_p: 35000, price_basis: "student" });
  });
  it("organisations get a deposit", async () => {
    const { account, owner } = await makeAccount({ type: "organisation" });
    const b = await book(await loadScope(owner.id), account.id, futureDay(3));
    expect(b.deposit_p).toBe(22500);   // 50% placeholder
  });
});

describe("slots", () => {
  it("lists hourly slots within opening hours and hides held/booked ones", async () => {
    const day = futureDay(2);
    const { account, owner } = await makeAccount();
    const before = await freeSlots(day, svc);
    expect(before).toHaveLength(9);   // 09-18 hourly, 60 min sessions
    await book(await loadScope(owner.id), account.id, day, "10:00");
    const after = await freeSlots(day, svc);
    expect(after.map((d) => d.toISOString().slice(11, 16))).not.toContain("10:00");
    expect(after).toHaveLength(8);
  });
  it("hides blackout periods and closed days", async () => {
    const day = futureDay(2);
    await query("INSERT INTO blackout_periods(starts_at,ends_at,reason) VALUES ($1,$2,'maintenance')", [slotAt(day, "12:00"), slotAt(day, "14:00")]);
    const hrs = (await freeSlots(day, svc)).map((d) => d.toISOString().slice(11, 16));
    expect(hrs).not.toContain("12:00"); expect(hrs).not.toContain("13:00"); expect(hrs).toContain("14:00");
    expect(await freeSlots(futureDay(0), svc)).toEqual([]);   // Sunday closed
  });
  it("rejects bookings at invalid times", async () => {
    const { account, owner } = await makeAccount();
    const s = await loadScope(owner.id);
    await expect(book(s, account.id, futureDay(0), "10:00")).rejects.toMatchObject({ status: 400 });   // closed
    await expect(book(s, account.id, futureDay(2), "10:30")).rejects.toMatchObject({ status: 400 });   // misaligned
    await expect(book(s, account.id, futureDay(2), "17:30")).rejects.toMatchObject({ status: 400 });
    await expect(book(s, account.id, "2020-01-07", "10:00")).rejects.toMatchObject({ status: 400 });   // past
    const day = futureDay(2);
    await query("INSERT INTO blackout_periods(starts_at,ends_at) VALUES ($1,$2)", [slotAt(day, "10:00"), slotAt(day, "11:00")]);
    await expect(book(s, account.id, day, "10:00")).rejects.toMatchObject({ status: 400 });
  });
  it("only the account's own members can book on it", async () => {
    const a = await makeAccount(), b = await makeAccount();
    await expect(book(await loadScope(a.owner.id), b.account.id, futureDay(2))).rejects.toMatchObject({ status: 404 });
  });
  it("needs the studio service switched on", async () => {
    const { account, owner } = await makeAccount({ services: ["media_network"] });
    await expect(book(await loadScope(owner.id), account.id, futureDay(2))).rejects.toMatchObject({ status: 403 });
  });
});

describe("double booking", () => {
  it("of the same slot: exactly one of ten simultaneous attempts succeeds", async () => {
    const day = futureDay(2);
    const people = await Promise.all(Array.from({ length: 10 }, () => makeAccount()));
    const scopes = await Promise.all(people.map((p) => loadScope(p.owner.id)));
    const results = await Promise.allSettled(scopes.map((s, i) => book(s, people[i].account.id, day, "11:00")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((r) => r.status === "rejected")) expect(r.reason.status).toBe(409);
    const live = await query("SELECT 1 FROM bookings WHERE starts_at=$1 AND status='pending_payment'", [slotAt(day, "11:00")]);
    expect(live.rowCount).toBe(1);
  });

  it("of overlapping (offset) slots with a longer service also allows only one", async () => {
    const long = await makeService({ duration_min: 120, price_p: 90000, student_price_p: null });
    await setHours({ days: [1, 2, 3, 4, 5, 6] });
    const day = futureDay(3);
    const [p1, p2] = await Promise.all([makeAccount(), makeAccount()]);
    const [s1, s2] = await Promise.all([loadScope(p1.owner.id), loadScope(p2.owner.id)]);
    const res = await Promise.allSettled([
      bookForClient(s1, p1.account.id, { serviceId: long.id, startsAt: slotAt(day, "10:00") }),
      bookForClient(s2, p2.account.id, { serviceId: svc.id, startsAt: slotAt(day, "11:00") }),   // inside the 10:00-12:00 session
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("a cancelled booking frees the slot for someone else", async () => {
    const day = futureDay(2);
    const a = await makeAccount(), b = await makeAccount();
    const sa = await loadScope(a.owner.id), sb = await loadScope(b.owner.id);
    const first = await book(sa, a.account.id, day, "14:00");
    await expect(book(sb, b.account.id, day, "14:00")).rejects.toMatchObject({ status: 409 });
    await cancelBooking(sa, first.id);
    await expect(book(sb, b.account.id, day, "14:00")).resolves.toBeTruthy();
  });
});

describe("holds", () => {
  it("expire after the hold window and free the slot", async () => {
    const day = futureDay(2);
    const a = await makeAccount(), b = await makeAccount();
    const sa = await loadScope(a.owner.id), sb = await loadScope(b.owner.id);
    const held = await book(sa, a.account.id, day, "15:00");
    expect(new Date(held.hold_expires_at) - Date.now()).toBeGreaterThan(14 * 60000);
    await query("UPDATE bookings SET hold_expires_at = now() - interval '1 second' WHERE id=$1", [held.id]);
    expect(await expireHolds()).toBeGreaterThanOrEqual(1);
    expect((await query("SELECT status FROM bookings WHERE id=$1", [held.id])).rows[0].status).toBe("cancelled");
    await expect(book(sb, b.account.id, day, "15:00")).resolves.toBeTruthy();
  });
  it("an expired hold doesn't block a new booking even before the sweep runs", async () => {
    const day = futureDay(2);
    const a = await makeAccount(), b = await makeAccount();
    const held = await book(await loadScope(a.owner.id), a.account.id, day, "16:00");
    await query("UPDATE bookings SET hold_expires_at = now() - interval '1 second' WHERE id=$1", [held.id]);
    expect(await freeSlots(day, svc)).toContainEqual(slotAt(day, "16:00"));
    await expect(book(await loadScope(b.owner.id), b.account.id, day, "16:00")).resolves.toBeTruthy();
  });
  it("a confirmed booking is not touched by the sweep", async () => {
    const day = futureDay(2);
    const a = await makeAccount();
    const b = await book(await loadScope(a.owner.id), a.account.id, day, "09:00");
    await tx((db) => confirmBooking(db, a.owner.id, b.id));
    await expireHolds();
    expect((await query("SELECT status,hold_expires_at FROM bookings WHERE id=$1", [b.id])).rows[0]).toMatchObject({ status: "confirmed", hold_expires_at: null });
  });
});

describe("state machine", () => {
  let producer, pScope;
  beforeAll(async () => { producer = await makeUser({ staff_role: "producer" }); pScope = await loadScope(producer.id); });

  it("rejects illegal transitions with 409", async () => {
    const a = await makeAccount();
    const b = await book(await loadScope(a.owner.id), a.account.id, futureDay(2));
    await expect(tx((db) => transitionBooking(db, null, b.id, "checked_in"))).rejects.toMatchObject({ status: 409 });
    await expect(tx((db) => transitionBooking(db, null, b.id, "completed"))).rejects.toMatchObject({ status: 409 });
    await tx((db) => transitionBooking(db, null, b.id, "cancelled"));
    await expect(tx((db) => transitionBooking(db, null, b.id, "confirmed"))).rejects.toMatchObject({ status: 409 });
  });

  it("full path: confirm -> check in -> complete creates a 'recorded' episode; every step audited", async () => {
    const a = await makeAccount();
    const b = await book(await loadScope(a.owner.id), a.account.id, futureDay(2));
    await tx((db) => confirmBooking(db, a.owner.id, b.id));
    await checkIn(pScope, b.id);
    const { episodeId } = await completeBooking(pScope, b.id);
    expect((await query("SELECT status FROM episodes WHERE id=$1", [episodeId])).rows[0].status).toBe("recorded");
    const log = await query("SELECT action FROM audit_log WHERE entity='booking' AND entity_id=$1 ORDER BY id", [b.id]);
    expect(log.rows.map((r) => r.action)).toEqual(["booking_created", "booking_confirmed", "booking_checked_in", "booking_completed"]);
  });

  it("no-show only after the grace period", async () => {
    const a = await makeAccount();
    const day = futureDay(2);
    const b = await book(await loadScope(a.owner.id), a.account.id, day, "10:00");
    await tx((db) => confirmBooking(db, null, b.id));
    await expect(markNoShow(pScope, b.id, { now: slotAt(day, "10:05") })).rejects.toMatchObject({ status: 409 });
    await expect(markNoShow(pScope, b.id, { now: slotAt(day, "10:20") })).resolves.toMatchObject({ status: "no_show" });
  });

  it("clients can cancel their own booking, strangers get 404, assistants cannot cancel", async () => {
    const a = await makeAccount(), other = await makeAccount();
    const b = await book(await loadScope(a.owner.id), a.account.id, futureDay(2));
    await expect(cancelBooking(await loadScope(other.owner.id), b.id)).rejects.toMatchObject({ status: 404 });
    await expect(cancelBooking(await loadScope((await makeUser({ staff_role: "assistant" })).id), b.id)).rejects.toMatchObject({ status: 403 });
    await expect(cancelBooking(await loadScope(a.owner.id), b.id)).resolves.toMatchObject({ status: "cancelled" });
  });

  it("a cancelled paid booking is flagged for refund review", async () => {
    const a = await makeAccount();
    const s = await loadScope(a.owner.id);
    const b = await book(s, a.account.id, futureDay(2));
    await tx((db) => confirmBooking(db, null, b.id));
    await cancelBooking(s, b.id, { reason: "clash" });
    const m = (await query("SELECT meta FROM audit_log WHERE entity_id=$1 AND action='booking_cancelled'", [b.id])).rows[0].meta;
    expect(m).toMatchObject({ refund_review: true, reason: "clash" });
  });

  it("staff can create confirmed bookings; only booking-management roles", async () => {
    const a = await makeAccount();
    const day = futureDay(2);
    await expect(staffCreateBooking(await loadScope((await makeUser({ staff_role: "assistant" })).id), a.account.id,
      { serviceId: svc.id, startsAt: slotAt(day, "09:00") })).rejects.toMatchObject({ status: 403 });
    const b = await staffCreateBooking(pScope, a.account.id, { serviceId: svc.id, startsAt: slotAt(day, "09:00"), confirmed: true });
    expect(b).toMatchObject({ status: "confirmed", hold_expires_at: null });
  });
});

describe("reschedule", () => {
  it("moves a booking, but a taken slot gives 409 and leaves the original untouched", async () => {
    const day = futureDay(2);
    const a = await makeAccount(), b = await makeAccount();
    const sa = await loadScope(a.owner.id);
    const mine = await book(sa, a.account.id, day, "09:00");
    await book(await loadScope(b.owner.id), b.account.id, day, "12:00");
    await expect(rescheduleBooking(sa, mine.id, slotAt(day, "12:00"))).rejects.toMatchObject({ status: 409 });
    expect((await query("SELECT starts_at FROM bookings WHERE id=$1", [mine.id])).rows[0].starts_at).toEqual(slotAt(day, "09:00"));
    const moved = await rescheduleBooking(sa, mine.id, slotAt(day, "13:00"));
    expect(moved.starts_at).toEqual(slotAt(day, "13:00"));
    expect(moved.ends_at).toEqual(slotAt(day, "14:00"));
  });
});
