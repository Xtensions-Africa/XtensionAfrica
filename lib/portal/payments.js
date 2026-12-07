// Payments. The webhook is the source of truth: signature-verified, idempotent on the
// payment reference, processed in one transaction. The client callback never confirms anything by itself.
import crypto from "node:crypto";
import { query, tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict, unauthorized } from "./errors.js";
import { paystack, verifySignature } from "./paystack.js";
import { createInvoice, outstanding, paidTotal, setInvoiceStatus } from "./invoices.js";
import { confirmBooking } from "./bookings.js";
import { requireBilling, requireAnyBilling, isStaff } from "./policy.js";
import { getSettings } from "./settings.js";
import { notifyBookingConfirmed, notifyPaymentReceived, notifyInvoiceIssued, sendGuestMagicLink } from "./notify.js";
import { siteUrl } from "./mail.js";
import { createPassFromInvoice } from "./passes.js";

// kind -> async (db, invoice, ctx) run once when an invoice becomes fully paid. Others register theirs (e.g. passes).
const fulfilments = {};
export const registerFulfilment = (kind, fn) => { fulfilments[kind] = fn; };

const newReference = () => "XA-" + crypto.randomBytes(10).toString("hex");

async function fulfilBookings(db, invoice, ctx) {
  const { rows } = await db.query(
    "SELECT * FROM bookings WHERE id IN (SELECT booking_id FROM invoice_lines WHERE invoice_id=$1 AND booking_id IS NOT NULL) FOR UPDATE", [invoice.id]);
  for (const b of rows) {
    if (b.status === "pending_payment") {
      await confirmBooking(db, null, b.id, { invoice_id: invoice.id });
      ctx.confirmedBookings.push(b.id);
      if (invoice.kind === "deposit") {
        const balance = b.price_p - b.deposit_p;
        if (balance > 0) {
          const svc = (await db.query("SELECT name FROM services WHERE id=$1", [b.service_id])).rows[0];
          const bal = await createInvoice(db, { accountId: b.account_id, kind: "booking", dueAt: b.starts_at,
            lines: [{ description: `Balance: ${svc.name}`, unit_p: balance, booking_id: b.id }] });
          ctx.issuedInvoices.push(bal.id);
        }
      }
    } else if (b.status === "cancelled") {
      // Paid after the hold expired. Never auto-confirm: the slot may have been taken. Staff refund or rebook.
      await audit(db, null, "payment_after_expiry", "booking", b.id, { invoice_id: invoice.id, action_needed: "refund_or_rebook" });
    }
  }
}
registerFulfilment("booking", fulfilBookings);
registerFulfilment("deposit", fulfilBookings);
registerFulfilment("pass", (db, invoice) => createPassFromInvoice(db, invoice));

/** Apply a successful charge. Idempotent: safe to call any number of times for one reference. */
async function applySuccess(db, { reference, amount_p, currency }) {
  const p = (await db.query("SELECT * FROM payments WHERE reference=$1 FOR UPDATE", [reference])).rows[0];
  if (!p) return { result: "unknown_reference" };
  if (p.status === "succeeded") return { result: "already_processed", paymentId: p.id };
  if (p.status !== "pending") {
    await audit(db, null, "payment_success_after_" + p.status, "payment", p.id, { reference });
    return { result: "ignored", paymentId: p.id };
  }
  if (amount_p !== p.amount_p || currency !== "GHS") {
    await db.query("UPDATE payments SET status='failed' WHERE id=$1", [p.id]);
    await audit(db, null, "payment_amount_mismatch", "payment", p.id, { expected: p.amount_p, got: amount_p, currency });
    return { result: "amount_mismatch", paymentId: p.id };
  }
  await db.query("UPDATE payments SET status='succeeded', paid_at=now() WHERE id=$1", [p.id]);
  await audit(db, null, "payment_succeeded", "payment", p.id, { reference, amount_p });

  const ctx = { confirmedBookings: [], issuedInvoices: [] };
  const inv = (await db.query("SELECT * FROM invoices WHERE id=$1 FOR UPDATE", [p.invoice_id])).rows[0];
  const paid = await paidTotal(db, inv.id);
  if (inv.status === "void") {
    await audit(db, null, "payment_on_void_invoice", "invoice", inv.id, { payment_id: p.id, action_needed: "refund" });
  } else {
    if (paid > inv.total_p) await audit(db, null, "invoice_overpaid", "invoice", inv.id, { paid, total: inv.total_p, action_needed: "refund_difference" });
    const next = await setInvoiceStatus(db, null, inv, paid >= inv.total_p ? "paid" : "part_paid", { payment_id: p.id });
    if (next.status === "paid" && inv.status !== "paid") await fulfilments[inv.kind]?.(db, next, ctx);
  }
  return { result: "processed", paymentId: p.id, ...ctx };
}

async function afterCommit(out) {
  if (out.result !== "processed") return;
  try {
    await notifyPaymentReceived(out.paymentId);
    for (const id of out.confirmedBookings) await notifyBookingConfirmed(id);
    for (const id of out.issuedInvoices) await notifyInvoiceIssued(id);
    const u = (await query(
      `SELECT m.user_id FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN account_members m ON m.account_id=i.account_id AND m.role='owner'
       WHERE p.id=$1 LIMIT 1`, [out.paymentId])).rows[0];
    if (u) await sendGuestMagicLink(u.user_id);
  } catch (e) { console.error("post-payment notifications failed", e.message); }
}

/** Entry point for POST /api/paystack/webhook. `rawBody` must be the unparsed request text. */
export async function handleWebhook(rawBody, signature) {
  if (!verifySignature(rawBody, signature)) throw unauthorized("Bad signature");
  let evt;
  try { evt = JSON.parse(rawBody); } catch { throw badRequest("Invalid JSON"); }
  if (evt.event !== "charge.success") return { result: "ignored_event" };
  const d = evt.data || {};
  if (!d.reference || d.status !== "success") return { result: "ignored_event" };

  const out = await tx(async (db) => {
    // Same transaction as processing: a crash rolls back the dedupe row too, so Paystack's retry is processed.
    const ins = await db.query(
      `INSERT INTO webhook_events(provider,event_key,payload,processed_at) VALUES ('paystack',$1,$2,now())
       ON CONFLICT (provider,event_key) DO NOTHING RETURNING id`, [`charge.success:${d.reference}`, rawBody]);
    if (!ins.rowCount) return { result: "duplicate" };
    return applySuccess(db, { reference: d.reference, amount_p: d.amount, currency: d.currency });
  });
  await afterCommit(out);
  return { result: out.result };
}

/**
 * Server-to-server check for the browser callback page or a cron sweep: asks Paystack for the truth,
 * then applies it through the same path as the webhook. The browser's claim is never trusted.
 */
export async function reconcilePayment(reference) {
  const data = await paystack().verify(reference);
  if (data.status !== "success") return { result: "not_successful", status: data.status };
  const out = await tx((db) => applySuccess(db, { reference, amount_p: data.amount, currency: data.currency }));
  await afterCommit(out);
  return { result: out.result };
}

/**
 * Create a pending payment for the invoice's outstanding amount and ask Paystack for a checkout URL.
 * No authorisation here; callers check access.
 */
export async function initiatePayment(invoiceId, { channel, email }) {
  if (!["momo", "card"].includes(channel)) throw badRequest("Choose mobile money or card");
  const { payment, invoice } = await tx(async (db) => {
    const invoice = (await db.query("SELECT * FROM invoices WHERE id=$1 FOR UPDATE", [invoiceId])).rows[0];
    if (!invoice) throw badRequest("Unknown invoice");
    if (!["issued", "part_paid", "overdue"].includes(invoice.status)) throw conflict(`This invoice can't be paid (${invoice.status})`);
    const amount_p = await outstanding(db, invoice);
    if (amount_p <= 0) throw conflict("Nothing is due on this invoice");
    // Keep the slot while the customer completes the mobile-money prompt (capped at 30 min after booking).
    const { hold_minutes } = await getSettings(db);
    await db.query(
      `UPDATE bookings SET hold_expires_at = LEAST(created_at + interval '30 minutes', GREATEST(hold_expires_at, now() + ($2::text || ' minutes')::interval))
       WHERE status='pending_payment' AND id IN (SELECT booking_id FROM invoice_lines WHERE invoice_id=$1 AND booking_id IS NOT NULL)`,
      [invoiceId, String(Math.min(10, hold_minutes))]);
    const payment = (await db.query(
      "INSERT INTO payments(invoice_id,channel,reference,amount_p,status) VALUES ($1,$2,$3,$4,'pending') RETURNING *",
      [invoiceId, channel, newReference(), amount_p])).rows[0];
    await audit(db, null, "payment_initiated", "payment", payment.id, { amount_p, channel });
    return { payment, invoice };
  });
  try {
    const r = await paystack().initialize({
      email, amount_p: payment.amount_p, reference: payment.reference, channel,
      callbackUrl: `${siteUrl()}/portal/billing/${invoice.id}?paid=${payment.reference}`,
      metadata: { invoice_id: invoice.id, invoice_number: invoice.number },
    });
    return { paymentId: payment.id, reference: payment.reference, authorizationUrl: r.authorizationUrl };
  } catch (e) {
    await query("UPDATE payments SET status='failed' WHERE id=$1 AND status='pending'", [payment.id]);
    throw e;
  }
}

/** A signed-in client pays an invoice they are allowed to see. */
export async function startPayment(scope, invoiceId, { channel }) {
  requireAnyBilling(scope);
  const inv = (await query("SELECT account_id FROM invoices WHERE id=$1", [invoiceId])).rows[0];
  if (!inv || isStaff(scope)) throw badRequest("Unknown invoice");
  requireBilling(scope, inv.account_id);   // 404 for strangers, 403 without billing access
  return initiatePayment(invoiceId, { channel, email: scope.user.email });
}
