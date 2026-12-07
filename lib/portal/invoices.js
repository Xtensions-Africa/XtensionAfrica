// Invoices: creation, status, payment totals, overdue sweep.
import { query } from "./db.js";
import { audit } from "./audit.js";
import { assertTransition } from "./state.js";
import { notFound } from "./errors.js";

/** Create an issued invoice with lines. Runs in the caller's transaction. */
export async function createInvoice(db, { accountId, kind, lines, dueAt = null, actorId = null }) {
  const total = lines.reduce((s, l) => s + (l.qty ?? 1) * l.unit_p, 0);
  const inv = (await db.query(
    `INSERT INTO invoices(account_id,number,kind,total_p,status,issued_at,due_at)
     VALUES ($1,next_invoice_number(),$2,$3,'issued',now(),$4) RETURNING *`, [accountId, kind, total, dueAt])).rows[0];
  for (const l of lines) {
    await db.query("INSERT INTO invoice_lines(invoice_id,description,qty,unit_p,booking_id) VALUES ($1,$2,$3,$4,$5)",
      [inv.id, l.description, l.qty ?? 1, l.unit_p, l.booking_id || null]);
  }
  await audit(db, actorId, "invoice_issued", "invoice", inv.id, { kind, total_p: total });
  return inv;
}

export async function paidTotal(db, invoiceId) {
  const r = await db.query("SELECT COALESCE(SUM(amount_p),0)::int AS paid FROM payments WHERE invoice_id=$1 AND status='succeeded'", [invoiceId]);
  return r.rows[0].paid;
}

export async function outstanding(db, invoice) {
  return Math.max(0, invoice.total_p - (await paidTotal(db, invoice.id)));
}

export async function setInvoiceStatus(db, actorId, invoice, to, meta = {}) {
  if (invoice.status === to) return invoice;
  assertTransition("invoice", invoice.status, to);
  const r = await db.query("UPDATE invoices SET status=$2 WHERE id=$1 RETURNING *", [invoice.id, to]);
  await audit(db, actorId, "invoice_" + to, "invoice", invoice.id, { from: invoice.status, ...meta });
  return r.rows[0];
}

/** Void unpaid invoices that exist only for this booking (hold expired or cancelled before payment). */
export async function voidUnpaidInvoicesForBooking(db, actorId, bookingId) {
  const { rows } = await db.query(
    `SELECT i.* FROM invoices i
     WHERE i.status IN ('issued','overdue')
       AND EXISTS (SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id AND l.booking_id=$1)
       AND NOT EXISTS (SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id AND l.booking_id IS DISTINCT FROM $1)
       AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.invoice_id=i.id AND p.status='succeeded')
     FOR UPDATE`, [bookingId]);
  for (const inv of rows) await setInvoiceStatus(db, actorId, inv, "void", { reason: "booking_cancelled", booking_id: bookingId });
}

/** Daily job: issued / part_paid invoices past due_at become overdue. */
export async function markOverdue(db = { query }) {
  const { rows } = await db.query(
    `UPDATE invoices SET status='overdue'
     WHERE status IN ('issued','part_paid') AND due_at IS NOT NULL AND due_at < now() RETURNING id, account_id`);
  for (const r of rows) await audit(db, null, "invoice_overdue", "invoice", r.id);
  return rows;
}

export async function getInvoiceWithLines(db, id) {
  const inv = (await db.query("SELECT * FROM invoices WHERE id=$1", [id])).rows[0];
  if (!inv) throw notFound();
  const lines = (await db.query("SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY description", [id])).rows;
  const payments = (await db.query("SELECT * FROM payments WHERE invoice_id=$1 ORDER BY paid_at NULLS LAST", [id])).rows;
  return { ...inv, lines, payments };
}
