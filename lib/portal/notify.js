// Notifications. One send per (kind, ref, channel): notification_log has a unique key,
// so a retried job or a replayed webhook cannot email twice. Email first; SMS later.
import { query } from "./db.js";
import { sendMail, siteUrl } from "./mail.js";
import { formatAccra } from "./time.js";
import { issueToken } from "./auth.js";

export const gh = (p) => `GH₵ ${(p / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Send once. Returns true if sent now, false if it had been sent already or failed (failure is retryable). */
export async function notifyOnce({ userId, to, kind, refId, subject, text }) {
  const ins = await query(
    "INSERT INTO notification_log(user_id,kind,ref_id,channel) VALUES ($1,$2,$3,'email') ON CONFLICT (kind,ref_id,channel) DO NOTHING RETURNING id",
    [userId, kind, refId]);
  if (!ins.rowCount) return false;
  try {
    await sendMail({ to, subject, text, html: `<pre style="font:15px/1.5 Inter,Arial,sans-serif;white-space:pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>` });
    return true;
  } catch (e) {
    await query("DELETE FROM notification_log WHERE id=$1", [ins.rows[0].id]);   // allow a retry
    console.error("notify failed", kind, e.message);
    return false;
  }
}

async function ownerOf(accountId) {
  return (await query(
    `SELECT u.id,u.name,u.email FROM account_members m JOIN users u ON u.id=m.user_id
     WHERE m.account_id=$1 AND m.role='owner' LIMIT 1`, [accountId])).rows[0];
}

export async function notifyBookingConfirmed(bookingId) {
  const b = (await query(
    `SELECT b.id,b.account_id,b.starts_at,b.price_p,s.name service FROM bookings b JOIN services s ON s.id=b.service_id WHERE b.id=$1`, [bookingId])).rows[0];
  if (!b) return false;
  const o = await ownerOf(b.account_id);
  if (!o) return false;
  return notifyOnce({
    userId: o.id, to: o.email, kind: "booking_confirmed", refId: b.id,
    subject: "Your Studio 105.7 session is confirmed",
    text: `Hi ${o.name},\n\nYour session is confirmed.\n\n${b.service}\n${formatAccra(b.starts_at)} (Accra time)\n\nView it any time: ${siteUrl()}/portal/bookings/${b.id}\n\nXtensions Africa · Studio 105.7`,
  });
}

export async function notifyPaymentReceived(paymentId) {
  const p = (await query(
    `SELECT p.id,p.amount_p,p.reference,i.id invoice_id,i.number,i.account_id FROM payments p JOIN invoices i ON i.id=p.invoice_id WHERE p.id=$1`, [paymentId])).rows[0];
  if (!p) return false;
  const o = await ownerOf(p.account_id);
  if (!o) return false;
  return notifyOnce({
    userId: o.id, to: o.email, kind: "payment_received", refId: p.id,
    subject: `Payment received · ${p.number}`,
    text: `Hi ${o.name},\n\nWe received ${gh(p.amount_p)} for invoice ${p.number}. Thank you.\n\nReceipt: ${siteUrl()}/portal/billing/${p.invoice_id}\nReference: ${p.reference}\n\nXtensions Africa`,
  });
}

export async function notifyInvoiceIssued(invoiceId) {
  const i = (await query("SELECT id,number,total_p,due_at,account_id FROM invoices WHERE id=$1", [invoiceId])).rows[0];
  if (!i) return false;
  const o = await ownerOf(i.account_id);
  if (!o) return false;
  return notifyOnce({
    userId: o.id, to: o.email, kind: "invoice_issued", refId: i.id,
    subject: `Invoice ${i.number} · ${gh(i.total_p)}`,
    text: `Hi ${o.name},\n\nA new invoice ${i.number} for ${gh(i.total_p)} has been issued${i.due_at ? `, due ${formatAccra(i.due_at, { day: "numeric", month: "short", year: "numeric" })}` : ""}.\n\nView and pay: ${siteUrl()}/portal/billing/${i.id}\n\nXtensions Africa`,
  });
}

/** Guest checkout: after the first successful payment, email a link to set a password. */
export async function sendGuestMagicLink(userId) {
  const u = (await query("SELECT id,name,email,password_hash,email_verified_at FROM users WHERE id=$1", [userId])).rows[0];
  if (!u || u.password_hash || u.email_verified_at) return false;
  const token = await issueToken(u.id, "magic");
  // Not deduped by notification_log: each payment may legitimately need a fresh link until the user signs in.
  await sendMail({
    to: u.email, subject: "Set your password for your Xtensions portal",
    text: `Hi ${u.name},\n\nYour payment went through and your portal account is ready. Use this link to set a password and see your booking (valid 30 minutes):\n\n${siteUrl()}/auth/magic?token=${token}\n\nXtensions Africa`,
  });
  return true;
}
