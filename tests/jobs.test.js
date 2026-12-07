import crypto from "node:crypto";
import { describe, it, expect, afterAll, beforeAll, beforeEach } from "vitest";
import { query, closePool, makeAccount, makeService, futureDay, setHours, slotAt } from "./helpers.js";
import { loadScope } from "../lib/portal/policy.js";
import { bookForClient, confirmBooking } from "../lib/portal/bookings.js";
import { runPortalJobs, sendBookingReminders } from "../lib/portal/jobs.js";
import { handleWebhook } from "../lib/portal/payments.js";
import { payForBooking } from "../lib/portal/checkout.js";
import { setMailTransport } from "../lib/portal/mail.js";
import { setPaystackClient } from "../lib/portal/paystack.js";
import { tx } from "../lib/portal/db.js";

afterAll(closePool);
let svc, mails;
beforeAll(async () => { svc = await makeService({ price_p: 45000, student_price_p: 35000 }); });
beforeEach(async () => {
  await setHours(); mails = [];
  setMailTransport(async (m) => { mails.push(m); });
  setPaystackClient({ initialize: async ({ reference }) => ({ authorizationUrl: `https://pay.test/${reference}`, reference }) });
});
const confirmed = async (day, at = "10:00") => {
  const { account, owner } = await makeAccount();
  const b = await bookForClient(await loadScope(owner.id), account.id, { serviceId: svc.id, startsAt: slotAt(day, at) });
  await tx((db) => confirmBooking(db, null, b.id));
  return { b, owner, account };
};

describe("24-hour reminders", () => {
  it("go to confirmed sessions inside the window, once", async () => {
    const day = futureDay(2);
    const { b, owner } = await confirmed(day);
    const eve = new Date(slotAt(day, "10:00").getTime() - 20 * 3600000);
    expect(await sendBookingReminders({ now: eve })).toBeGreaterThanOrEqual(1);
    const m = mails.find((x) => x.to === owner.email);
    expect(m.subject).toMatch(/Reminder/);
    expect(m.text).toContain(`/portal/bookings/${b.id}`);
    const before = mails.length;
    await sendBookingReminders({ now: eve });
    await sendBookingReminders({ now: new Date(eve.getTime() + 3600000) });
    expect(mails.length).toBe(before);   // deduped
  });
  it("skip sessions outside the window, past ones, unpaid holds and cancelled bookings", async () => {
    const day = futureDay(2);
    const far = await confirmed(day, "09:00");
    const { account, owner } = await makeAccount();
    const pending = await bookForClient(await loadScope(owner.id), account.id, { serviceId: svc.id, startsAt: slotAt(day, "11:00") });
    const gone = await confirmed(day, "12:00");
    await query("UPDATE bookings SET status='cancelled' WHERE id=$1", [gone.b.id]);
    const now = new Date(slotAt(day, "09:00").getTime() - 60 * 3600000);   // 60h before: nothing in a 36h window
    await sendBookingReminders({ now });
    expect(mails).toHaveLength(0);
    await sendBookingReminders({ now: new Date(slotAt(day, "09:00").getTime() + 3600000) });   // after it started
    expect(mails.some((m) => m.to === far.owner.email)).toBe(false);
    await sendBookingReminders({ now: new Date(slotAt(day, "09:00").getTime() - 10 * 3600000) });
    expect(mails.some((m) => m.to === owner.email)).toBe(false);       // pending_payment
    expect(mails.some((m) => m.to === gone.owner.email)).toBe(false);  // cancelled
    expect(pending.status).toBe("pending_payment");
  });
  it("a failed send is retried on the next run", async () => {
    const day = futureDay(2);
    const { owner } = await confirmed(day, "15:00");
    const now = new Date(slotAt(day, "15:00").getTime() - 5 * 3600000);
    setMailTransport(async () => { throw new Error("smtp down"); });
    await sendBookingReminders({ now });
    setMailTransport(async (m) => { mails.push(m); });
    await sendBookingReminders({ now });
    expect(mails.filter((m) => m.to === owner.email)).toHaveLength(1);
  });
});

describe("scheduled jobs", () => {
  it("expire holds, mark overdue invoices and email once", async () => {
    const { account, owner } = await makeAccount();
    const s = await loadScope(owner.id);
    const held = await bookForClient(s, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") });
    await query("UPDATE bookings SET hold_expires_at = now() - interval '1 minute' WHERE id=$1", [held.id]);
    const inv = (await query("INSERT INTO invoices(account_id,number,kind,total_p,status,issued_at,due_at) VALUES ($1,next_invoice_number(),'booking',5000,'issued',now(),now() - interval '1 day') RETURNING id", [account.id])).rows[0];
    const r = await runPortalJobs();
    expect(r.holdsExpired).toBeGreaterThanOrEqual(1);
    expect(r.overdueMarked).toBeGreaterThanOrEqual(1);
    expect((await query("SELECT status FROM bookings WHERE id=$1", [held.id])).rows[0].status).toBe("cancelled");
    expect((await query("SELECT status FROM invoices WHERE id=$1", [inv.id])).rows[0].status).toBe("overdue");
    expect(mails.filter((m) => m.to === owner.email && /overdue/.test(m.subject))).toHaveLength(1);
    await runPortalJobs();
    expect(mails.filter((m) => m.to === owner.email && /overdue/.test(m.subject))).toHaveLength(1);   // not again
  });
});

describe("invoice issued notice", () => {
  it("an organisation gets emailed the balance invoice after paying the deposit", async () => {
    const { account, owner } = await makeAccount({ type: "organisation" });
    const s = await loadScope(owner.id);
    const b = await bookForClient(s, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") });
    const pay = await payForBooking(s, b.id, { channel: "momo" });
    const p = (await query("SELECT * FROM payments WHERE reference=$1", [pay.reference])).rows[0];
    const body = JSON.stringify({ event: "charge.success", data: { reference: pay.reference, amount: p.amount_p, currency: "GHS", status: "success" } });
    await handleWebhook(body, crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(body).digest("hex"));
    const subjects = mails.filter((m) => m.to === owner.email).map((m) => m.subject);
    expect(subjects.some((x) => /^Invoice XA-\d{4}-\d{4} · GH₵ 225\.00/.test(x))).toBe(true);
    expect(subjects.some((x) => /Payment received/.test(x))).toBe(true);
    expect(subjects.some((x) => /confirmed/.test(x))).toBe(true);
  });
});
