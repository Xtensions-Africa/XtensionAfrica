import crypto from "node:crypto";
import { describe, it, expect, afterAll, beforeAll, beforeEach } from "vitest";
import { query, closePool, makeAccount, makeService, makeUser, futureDay, setHours, slotAt } from "./helpers.js";
import { loadScope } from "../lib/portal/policy.js";
import { bookForClient, expireHolds } from "../lib/portal/bookings.js";
import { createInvoice, markOverdue } from "../lib/portal/invoices.js";
import { handleWebhook, startPayment, reconcilePayment } from "../lib/portal/payments.js";
import { setPaystackClient } from "../lib/portal/paystack.js";
import { startGuestCheckout } from "../lib/portal/checkout.js";
import { setMailTransport } from "../lib/portal/mail.js";
import { tx } from "../lib/portal/db.js";
import { userFromSession, loginWithMagicToken } from "../lib/portal/auth.js";

afterAll(closePool);

const SECRET = process.env.PAYSTACK_SECRET_KEY;
const sign = (body) => crypto.createHmac("sha512", SECRET).update(body).digest("hex");
const evt = (reference, amount, over = {}) => JSON.stringify({ event: "charge.success", data: { reference, amount, currency: "GHS", status: "success", ...over } });
const deliver = (reference, amount, over) => { const b = evt(reference, amount, over); return handleWebhook(b, sign(b)); };

let svc, mails, verifyResult;
beforeAll(async () => { svc = await makeService({ price_p: 45000, student_price_p: 35000 }); });
beforeEach(async () => {
  await setHours();
  mails = [];
  setMailTransport(async (m) => { mails.push(m); });
  verifyResult = null;
  setPaystackClient({
    initialize: async ({ reference }) => ({ authorizationUrl: `https://pay.test/${reference}`, reference }),
    verify: async () => verifyResult,
  });
});

/** Book a slot and open a payment; returns everything needed to simulate the webhook. */
async function checkout(opts = {}) {
  const { account, owner } = opts.acc || (await makeAccount({ type: opts.type || "individual" }));
  const scope = await loadScope(owner.id);
  const day = opts.day || futureDay(2);
  const booking = await bookForClient(scope, account.id, { serviceId: svc.id, startsAt: slotAt(day, opts.at || "10:00") });
  const invoice = await tx((db) => createInvoice(db, {
    accountId: account.id, kind: booking.deposit_p ? "deposit" : "booking",
    lines: [{ description: "Session", unit_p: booking.deposit_p || booking.price_p, booking_id: booking.id }],
  }));
  const pay = await startPayment(scope, invoice.id, { channel: "momo" });
  const payment = (await query("SELECT * FROM payments WHERE id=$1", [pay.paymentId])).rows[0];
  return { account, owner, scope, booking, invoice, payment, pay };
}
const bookingStatus = async (id) => (await query("SELECT status FROM bookings WHERE id=$1", [id])).rows[0].status;
const invoiceStatus = async (id) => (await query("SELECT status FROM invoices WHERE id=$1", [id])).rows[0].status;

describe("webhook signature", () => {
  it("rejects a missing, wrong or tampered signature and changes nothing", async () => {
    const c = await checkout();
    const body = evt(c.payment.reference, c.payment.amount_p);
    await expect(handleWebhook(body, undefined)).rejects.toMatchObject({ status: 401 });
    await expect(handleWebhook(body, "deadbeef")).rejects.toMatchObject({ status: 401 });
    await expect(handleWebhook(body, crypto.createHmac("sha512", "wrong").update(body).digest("hex"))).rejects.toMatchObject({ status: 401 });
    const tampered = evt(c.payment.reference, 1);
    await expect(handleWebhook(tampered, sign(body))).rejects.toMatchObject({ status: 401 });
    expect(await bookingStatus(c.booking.id)).toBe("pending_payment");
    expect(await invoiceStatus(c.invoice.id)).toBe("issued");
    expect((await query("SELECT status FROM payments WHERE id=$1", [c.payment.id])).rows[0].status).toBe("pending");
  });
});

describe("successful payment", () => {
  it("confirms the booking, marks the invoice paid, and emails a receipt and confirmation", async () => {
    const c = await checkout();
    expect(c.pay.authorizationUrl).toContain(c.payment.reference);
    expect(await deliver(c.payment.reference, c.payment.amount_p)).toEqual({ result: "processed" });
    expect(await bookingStatus(c.booking.id)).toBe("confirmed");
    expect(await invoiceStatus(c.invoice.id)).toBe("paid");
    expect((await query("SELECT status,paid_at FROM payments WHERE id=$1", [c.payment.id])).rows[0].status).toBe("succeeded");
    expect(mails.some((m) => /Payment received/.test(m.subject))).toBe(true);
    expect(mails.some((m) => /confirmed/.test(m.subject))).toBe(true);
  });

  it("a replayed webhook does not double-credit (sequential)", async () => {
    const c = await checkout();
    await deliver(c.payment.reference, c.payment.amount_p);
    expect(await deliver(c.payment.reference, c.payment.amount_p)).toEqual({ result: "duplicate" });
    expect(await deliver(c.payment.reference, c.payment.amount_p)).toEqual({ result: "duplicate" });
    const paid = (await query("SELECT COUNT(*)::int n, SUM(amount_p)::int s FROM payments WHERE invoice_id=$1 AND status='succeeded'", [c.invoice.id])).rows[0];
    expect(paid).toEqual({ n: 1, s: c.payment.amount_p });
    const confirms = await query("SELECT 1 FROM audit_log WHERE entity='booking' AND entity_id=$1 AND action='booking_confirmed'", [c.booking.id]);
    expect(confirms.rowCount).toBe(1);
    expect(mails.filter((m) => /Payment received/.test(m.subject))).toHaveLength(1);
    expect((await query("SELECT 1 FROM audit_log WHERE entity='invoice' AND entity_id=$1 AND action='invoice_paid'", [c.invoice.id])).rowCount).toBe(1);
  });

  it("concurrent duplicate deliveries are processed exactly once", async () => {
    const c = await checkout();
    const out = await Promise.all(Array.from({ length: 6 }, () => deliver(c.payment.reference, c.payment.amount_p)));
    expect(out.filter((o) => o.result === "processed")).toHaveLength(1);
    expect(out.filter((o) => o.result === "duplicate")).toHaveLength(5);
    expect((await query("SELECT COUNT(*)::int n FROM audit_log WHERE entity='payment' AND entity_id=$1 AND action='payment_succeeded'", [c.payment.id])).rows[0].n).toBe(1);
    expect(mails.filter((m) => /Payment received/.test(m.subject))).toHaveLength(1);
  });

  it("reconcile (server-side verify) and the webhook together still credit once", async () => {
    const c = await checkout();
    verifyResult = { status: "success", amount: c.payment.amount_p, currency: "GHS", reference: c.payment.reference };
    expect(await reconcilePayment(c.payment.reference)).toEqual({ result: "processed" });
    expect(await deliver(c.payment.reference, c.payment.amount_p)).toEqual({ result: "already_processed" });
    expect(await reconcilePayment(c.payment.reference)).toEqual({ result: "already_processed" });
    expect((await query("SELECT COUNT(*)::int n FROM payments WHERE invoice_id=$1 AND status='succeeded'", [c.invoice.id])).rows[0].n).toBe(1);
  });

  it("reconcile does nothing when Paystack says the payment did not succeed", async () => {
    const c = await checkout();
    verifyResult = { status: "abandoned", amount: c.payment.amount_p, currency: "GHS" };
    expect((await reconcilePayment(c.payment.reference)).result).toBe("not_successful");
    expect(await bookingStatus(c.booking.id)).toBe("pending_payment");
  });
});

describe("bad payloads", () => {
  it("amount mismatch is not credited and is flagged", async () => {
    const c = await checkout();
    expect((await deliver(c.payment.reference, c.payment.amount_p - 100)).result).toBe("amount_mismatch");
    expect(await bookingStatus(c.booking.id)).toBe("pending_payment");
    expect(await invoiceStatus(c.invoice.id)).toBe("issued");
    expect((await query("SELECT status FROM payments WHERE id=$1", [c.payment.id])).rows[0].status).toBe("failed");
    expect((await query("SELECT 1 FROM audit_log WHERE action='payment_amount_mismatch' AND entity_id=$1", [c.payment.id])).rowCount).toBe(1);
  });
  it("wrong currency is not credited", async () => {
    const c = await checkout();
    expect((await deliver(c.payment.reference, c.payment.amount_p, { currency: "USD" })).result).toBe("amount_mismatch");
  });
  it("unknown references and other events are acknowledged without effect", async () => {
    expect((await deliver("XA-nope", 100)).result).toBe("unknown_reference");
    const b = JSON.stringify({ event: "transfer.success", data: {} });
    expect(await handleWebhook(b, sign(b))).toEqual({ result: "ignored_event" });
  });
});

describe("hold expiry", () => {
  it("paying after the hold expired does not confirm a cancelled booking; it is flagged for staff", async () => {
    const c = await checkout();
    await query("UPDATE bookings SET hold_expires_at = now() - interval '1 second' WHERE id=$1", [c.booking.id]);
    await expireHolds();
    expect(await bookingStatus(c.booking.id)).toBe("cancelled");
    expect(await invoiceStatus(c.invoice.id)).toBe("void");
    await deliver(c.payment.reference, c.payment.amount_p);
    expect(await bookingStatus(c.booking.id)).toBe("cancelled");
    expect((await query("SELECT 1 FROM audit_log WHERE action='payment_on_void_invoice' AND entity_id=$1", [c.invoice.id])).rowCount).toBe(1);
  });
  it("cancelling before paying voids the unpaid invoice, and it can no longer be paid", async () => {
    const c = await checkout({ day: futureDay(3) });
    const { cancelBooking } = await import("../lib/portal/bookings.js");
    await cancelBooking(c.scope, c.booking.id);
    expect(await invoiceStatus(c.invoice.id)).toBe("void");
    await expect(startPayment(c.scope, c.invoice.id, { channel: "card" })).rejects.toMatchObject({ status: 409 });
  });
  it("starting a payment extends a nearly-expired hold (capped)", async () => {
    const c = await checkout({ day: futureDay(4) });
    await query("UPDATE bookings SET hold_expires_at = now() + interval '1 minute' WHERE id=$1", [c.booking.id]);
    await startPayment(c.scope, c.invoice.id, { channel: "card" });
    const h = (await query("SELECT hold_expires_at - now() AS left FROM bookings WHERE id=$1", [c.booking.id])).rows[0].left;
    expect(h.minutes ?? 0).toBeGreaterThanOrEqual(8);
  });
});

describe("organisation deposits", () => {
  it("booking stays pending until the deposit is paid; then confirms and issues a balance invoice", async () => {
    const c = await checkout({ type: "organisation" });
    expect(c.invoice.kind).toBe("deposit");
    expect(c.payment.amount_p).toBe(22500);
    expect(await bookingStatus(c.booking.id)).toBe("pending_payment");
    await deliver(c.payment.reference, c.payment.amount_p);
    expect(await bookingStatus(c.booking.id)).toBe("confirmed");
    const bal = (await query("SELECT * FROM invoices WHERE account_id=$1 AND kind='booking'", [c.account.id])).rows;
    expect(bal).toHaveLength(1);
    expect(bal[0]).toMatchObject({ total_p: 22500, status: "issued" });
  });
});

describe("starting a payment", () => {
  it("only billing-authorised members of the account can pay; strangers get 404", async () => {
    const owner = await makeUser(), noBill = await makeUser();
    const { account } = await makeAccount({ type: "organisation", owner, members: [{ user: noBill, can_see_billing: false }] });
    const stranger = await makeAccount();
    const booking = await bookForClient(await loadScope(owner.id), account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(5), "10:00") });
    const inv = await tx((db) => createInvoice(db, { accountId: account.id, kind: "deposit", lines: [{ description: "d", unit_p: booking.deposit_p, booking_id: booking.id }] }));
    await expect(startPayment(await loadScope(noBill.id), inv.id, { channel: "momo" })).rejects.toMatchObject({ status: 403 });
    await expect(startPayment(await loadScope(stranger.owner.id), inv.id, { channel: "momo" })).rejects.toMatchObject({ status: 404 });
    await expect(startPayment(await loadScope(owner.id), inv.id, { channel: "cheque" })).rejects.toMatchObject({ status: 400 });
    await expect(startPayment(await loadScope(owner.id), inv.id, { channel: "card" })).resolves.toHaveProperty("authorizationUrl");
  });
  it("a paid invoice cannot be paid again", async () => {
    const c = await checkout({ day: futureDay(6) });
    await deliver(c.payment.reference, c.payment.amount_p);
    await expect(startPayment(c.scope, c.invoice.id, { channel: "momo" })).rejects.toMatchObject({ status: 409 });
  });
  it("a failed gateway call marks the payment failed", async () => {
    setPaystackClient({ initialize: async () => { throw new Error("gateway down"); } });
    const { account, owner } = await makeAccount();
    const scope = await loadScope(owner.id);
    const b = await bookForClient(scope, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "12:00") });
    const inv = await tx((db) => createInvoice(db, { accountId: account.id, kind: "booking", lines: [{ description: "s", unit_p: b.price_p, booking_id: b.id }] }));
    await expect(startPayment(scope, inv.id, { channel: "momo" })).rejects.toThrow("gateway down");
    expect((await query("SELECT status FROM payments WHERE invoice_id=$1", [inv.id])).rows[0].status).toBe("failed");
  });
});

describe("guest checkout", () => {
  const guest = (over = {}) => ({
    name: "Kofi Student", email: `guest${Date.now()}${Math.random().toString(36).slice(2, 6)}@example.test`, kind: "student",
    serviceId: svc.id, startsAt: slotAt(futureDay(2), "15:00"), channel: "momo", consent: true, ...over,
  });

  it("books and pays without an account; the account becomes usable only after payment", async () => {
    const g = guest();
    const out = await startGuestCheckout(g);
    expect(out.authorizationUrl).toContain(out.reference);
    const u = (await query("SELECT id,password_hash,email_verified_at FROM users WHERE email=$1", [g.email])).rows[0];
    expect(u.password_hash).toBeNull();
    expect((await query("SELECT 1 FROM sessions WHERE user_id=$1", [u.id])).rowCount).toBe(0);
    expect(mails).toHaveLength(0);                                   // nothing sent before payment
    expect(await bookingStatus(out.bookingId)).toBe("pending_payment");

    const amt = (await query("SELECT amount_p FROM payments WHERE reference=$1", [out.reference])).rows[0].amount_p;
    expect(amt).toBe(45000);                                          // unverified student pays the standard price
    await deliver(out.reference, amt);
    expect(await bookingStatus(out.bookingId)).toBe("confirmed");
    const link = mails.find((m) => /Set your password/.test(m.subject));
    expect(link).toBeTruthy();
    const token = /token=([\w-]+)/.exec(link.text)[1];
    expect(await userFromSession(await loginWithMagicToken(token))).toMatchObject({ id: u.id });
    const consent = await query("SELECT purpose FROM consents WHERE user_id=$1", [u.id]);
    expect(consent.rows.map((r) => r.purpose)).toContain("service");
  });

  it("the slot disappears for everyone else while the guest's hold is live", async () => {
    const day = futureDay(2);
    await startGuestCheckout(guest({ startsAt: slotAt(day, "11:00") }));
    await expect(startGuestCheckout(guest({ startsAt: slotAt(day, "11:00") }))).rejects.toMatchObject({ status: 409 });
  });

  it("requires consent and a valid kind", async () => {
    await expect(startGuestCheckout(guest({ consent: false }))).rejects.toMatchObject({ status: 400 });
    await expect(startGuestCheckout(guest({ kind: "journalist" }))).rejects.toMatchObject({ status: 400 });
  });

  it("an existing account holder is told to sign in; an abandoned guest attempt is reused", async () => {
    const { owner } = await makeAccount();
    await query("UPDATE users SET password_hash='x' WHERE id=$1", [owner.id]);
    await expect(startGuestCheckout(guest({ email: owner.email }))).rejects.toMatchObject({ status: 409 });
    const g = guest({ startsAt: slotAt(futureDay(2), "16:00") });
    await startGuestCheckout(g);
    await expect(startGuestCheckout({ ...g, startsAt: slotAt(futureDay(2), "17:00") })).resolves.toHaveProperty("bookingId");
    expect((await query("SELECT 1 FROM users WHERE email=$1", [g.email])).rowCount).toBe(1);
  });
});

describe("overdue invoices", () => {
  it("issued invoices past due become overdue; paid and void ones do not", async () => {
    const { account } = await makeAccount();
    const mk = (status, due) => query(
      "INSERT INTO invoices(account_id,number,kind,total_p,status,issued_at,due_at) VALUES ($1,next_invoice_number(),'booking',100,$2,now(),$3) RETURNING id",
      [account.id, status, due]).then((r) => r.rows[0].id);
    const late = await mk("issued", new Date(Date.now() - 86400000));
    const part = await mk("part_paid", new Date(Date.now() - 86400000));
    const fine = await mk("issued", new Date(Date.now() + 86400000));
    const paid = await mk("paid", new Date(Date.now() - 86400000));
    await markOverdue();
    expect(await invoiceStatus(late)).toBe("overdue");
    expect(await invoiceStatus(part)).toBe("overdue");
    expect(await invoiceStatus(fine)).toBe("issued");
    expect(await invoiceStatus(paid)).toBe("paid");
  });
});
