// Public guest checkout for /studio/book: no sign-in needed.
// The user/account row is created when checkout starts but stays unusable (no password, no session,
// no link sent) until a payment succeeds; the webhook then emails a magic link to set a password.
import { tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict } from "./errors.js";
import { createUserWithAccount } from "./auth.js";
import { createBooking } from "./bookings.js";
import { createInvoice } from "./invoices.js";
import { initiatePayment } from "./payments.js";
import { getService, getSettings } from "./settings.js";
import { requireBilling, requireService, isStaff } from "./policy.js";
import { getBooking } from "./data.js";
import { forbidden } from "./errors.js";
import { query } from "./db.js";
import { formatAccra } from "./time.js";

const GUEST_KINDS = ["student", "creator", "organisation"];
const TYPE_FOR = { student: "student", creator: "individual", organisation: "organisation" };

export async function startGuestCheckout({ name, email, phone, kind, accountName, serviceId, startsAt, guests = 0, channel, consent, now }) {
  if (!consent) throw badRequest("Please agree to how we use your details to continue");
  if (!GUEST_KINDS.includes(kind)) throw badRequest("Choose student, creator or organisation");

  const { invoice, user, booking } = await tx(async (db) => {
    const existing = (await db.query("SELECT id,password_hash,email_verified_at FROM users WHERE lower(email)=lower($1) FOR UPDATE", [String(email || "").trim()])).rows[0];
    let userRow, accountId;
    if (existing) {
      // Someone with a real account must sign in. A previous unpaid guest attempt is simply reused.
      const paid = (await db.query(
        `SELECT 1 FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN account_members m ON m.account_id=i.account_id
         WHERE m.user_id=$1 AND p.status='succeeded' LIMIT 1`, [existing.id])).rowCount;
      if (existing.password_hash || existing.email_verified_at || paid) throw conflict("You already have an account. Please sign in to book.");
      const m = (await db.query("SELECT account_id FROM account_members WHERE user_id=$1 AND role='owner' LIMIT 1", [existing.id])).rows[0];
      accountId = m.account_id;
      await db.query("UPDATE users SET name=$2, phone=$3 WHERE id=$1", [existing.id, String(name).trim(), phone || null]);
      await db.query("UPDATE accounts SET type=$2, name=$3 WHERE id=$1", [accountId, TYPE_FOR[kind], String(accountName || name).trim()]);
      userRow = { id: existing.id, email };
    } else {
      const r = await createUserWithAccount(db, { name, email, phone, password: null, kind, accountName });
      userRow = r.user; accountId = r.account.id;
    }
    const booking = await createBooking(db, { accountId, bookedBy: userRow.id, serviceId, startsAt, guests, now });
    const svc = await getService(db, serviceId);
    const isDeposit = booking.deposit_p > 0;
    const invoice = await createInvoice(db, {
      accountId, kind: isDeposit ? "deposit" : "booking", actorId: userRow.id,
      dueAt: booking.hold_expires_at,
      lines: [{ description: `${isDeposit ? "Deposit: " : ""}${svc.name} · ${formatAccra(booking.starts_at)}`, unit_p: isDeposit ? booking.deposit_p : booking.price_p, booking_id: booking.id }],
    });
    await audit(db, userRow.id, "guest_checkout_started", "booking", booking.id, { invoice_id: invoice.id });
    return { invoice, user: userRow, booking };
  });

  const pay = await initiatePayment(invoice.id, { channel, email: user.email });
  return { bookingId: booking.id, invoiceId: invoice.id, ...pay };
}

/** A signed-in user buys a Creator Pass: issues a 'pass' invoice and opens a payment. The pass appears when paid. */
export async function purchasePass(scope, accountId, { channel }) {
  requireService(scope, accountId, "studio");
  requireBilling(scope, accountId);
  const invoice = await tx(async (db) => {
    const s = await getSettings(db);
    return createInvoice(db, { accountId, kind: "pass", actorId: scope.user.id,
      lines: [{ description: `Creator Pass · ${s.pass_credits} sessions`, unit_p: s.pass_price_p }] });
  });
  const pay = await initiatePayment(invoice.id, { channel, email: scope.user.email });
  return { invoiceId: invoice.id, ...pay };
}

/**
 * Pay for a pending booking: reuses its open invoice or issues one (the deposit for organisations,
 * the full price otherwise), then opens a payment. Used by "Pay now" on the booking page.
 */
export async function payForBooking(scope, bookingId, { channel }) {
  if (isStaff(scope)) throw forbidden("Clients pay for their own bookings");
  const b = await getBooking(scope, bookingId);           // 404 for strangers, studio must be on
  requireBilling(scope, b.account_id);
  if (b.status !== "pending_payment") throw conflict("This booking doesn't need payment");
  const open = (await query(
    `SELECT i.id FROM invoices i JOIN invoice_lines l ON l.invoice_id=i.id
     WHERE l.booking_id=$1 AND i.status IN ('issued','part_paid','overdue') ORDER BY i.issued_at LIMIT 1`, [bookingId])).rows[0];
  let invoiceId = open?.id;
  if (!invoiceId) {
    invoiceId = await tx(async (db) => {
      const svc = await getService(db, b.service_id);
      const isDeposit = b.deposit_p > 0;
      return (await createInvoice(db, { accountId: b.account_id, kind: isDeposit ? "deposit" : "booking", actorId: scope.user.id, dueAt: b.hold_expires_at,
        lines: [{ description: `${isDeposit ? "Deposit: " : ""}${svc.name} · ${formatAccra(b.starts_at)}`, unit_p: isDeposit ? b.deposit_p : b.price_p, booking_id: b.id }] })).id;
    });
  }
  return { invoiceId, ...(await initiatePayment(invoiceId, { channel, email: scope.user.email })) };
}
