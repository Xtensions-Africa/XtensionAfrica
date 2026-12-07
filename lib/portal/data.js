// The only place client-facing records are read. Every function takes a Scope and
// filters by the accounts it contains. Add new client reads here, not in routes.
import { query } from "./db.js";
import { forbidden, notFound } from "./errors.js";
import {
  accountIdsWith, billingAccountIds, hasStaffRole, isStaff, requireStaff, requireMember, requireAnyBilling, membership,
} from "./policy.js";

const stripPrices = (scope, row) => {
  if (row && scope.staffRole === "assistant") { delete row.price_p; delete row.deposit_p; delete row.price_basis; }
  return row;
};

// ----- Bookings (studio service) -----
export async function getBooking(scope, id) {
  const r = isStaff(scope)
    ? await query("SELECT * FROM bookings WHERE id=$1", [id])
    : await query("SELECT * FROM bookings WHERE id=$1 AND account_id = ANY($2)", [id, accountIdsWith(scope, "studio")]);
  if (!r.rows[0]) throw notFound();
  return stripPrices(scope, r.rows[0]);
}

export async function listBookings(scope, { accountId } = {}) {
  if (isStaff(scope)) {
    const r = await query("SELECT * FROM bookings ORDER BY starts_at DESC LIMIT 500");
    return r.rows.map((b) => stripPrices(scope, b));
  }
  let ids = accountIdsWith(scope, "studio");
  if (accountId) { requireMember(scope, accountId); ids = ids.filter((i) => i === accountId); }
  return (await query("SELECT * FROM bookings WHERE account_id = ANY($1) ORDER BY starts_at DESC", [ids])).rows;
}

// ----- Episodes -----
export async function getEpisode(scope, id) {
  const r = isStaff(scope)
    ? await query("SELECT * FROM episodes WHERE id=$1", [id])
    : await query("SELECT * FROM episodes WHERE id=$1 AND account_id = ANY($2)", [id, accountIdsWith(scope, "studio")]);
  if (!r.rows[0]) throw notFound();
  return r.rows[0];
}

// ----- Files (metadata only; signed URLs are issued elsewhere after this check passes) -----
export async function getFile(scope, id) {
  const r = isStaff(scope)
    ? await query("SELECT * FROM files WHERE id=$1", [id])
    : await query("SELECT * FROM files WHERE id=$1 AND account_id = ANY($2)", [id, scope.accountIds]);
  if (!r.rows[0]) throw notFound();
  return r.rows[0];
}

// ----- Invoices (billing) -----
export async function getInvoice(scope, id) {
  requireAnyBilling(scope);
  if (isStaff(scope)) {
    const r = await query("SELECT * FROM invoices WHERE id=$1", [id]);
    if (!r.rows[0]) throw notFound();
    return r.rows[0];
  }
  const r = await query("SELECT * FROM invoices WHERE id=$1 AND account_id = ANY($2)", [id, scope.accountIds]);
  if (!r.rows[0]) throw notFound();
  // Member of the account, but not allowed to see its billing.
  if (!membership(scope, r.rows[0].account_id).canSeeBilling) throw forbidden("You don't have access to billing for this account");
  return r.rows[0];
}

export async function listInvoices(scope) {
  requireAnyBilling(scope);
  if (isStaff(scope)) return (await query("SELECT * FROM invoices ORDER BY issued_at DESC NULLS LAST LIMIT 500")).rows;
  return (await query("SELECT * FROM invoices WHERE account_id = ANY($1) ORDER BY issued_at DESC NULLS LAST",
    [billingAccountIds(scope)])).rows;
}

/** Invoice with lines, payments and the billed account, for the detail page and PDF receipt. */
export async function getInvoiceDetail(scope, id) {
  const inv = await getInvoice(scope, id);   // enforces account scope + billing permission
  const lines = (await query("SELECT * FROM invoice_lines WHERE invoice_id=$1 ORDER BY description", [id])).rows;
  const payments = (await query("SELECT id,channel,reference,amount_p,status,paid_at FROM payments WHERE invoice_id=$1 ORDER BY paid_at NULLS LAST", [id])).rows;
  const account = (await query("SELECT id,name,billing_email FROM accounts WHERE id=$1", [inv.account_id])).rows[0];
  return { ...inv, lines, payments, account };
}

/** Total still owed across invoices the user may see. */
export async function amountDue(scope) {
  const ids = isStaff(scope) ? [] : billingAccountIds(scope);
  if (!ids.length) return 0;
  const r = await query(
    `SELECT COALESCE(SUM(i.total_p - COALESCE((SELECT SUM(p.amount_p) FROM payments p WHERE p.invoice_id=i.id AND p.status='succeeded'),0)),0)::int AS due
     FROM invoices i WHERE i.account_id = ANY($1) AND i.status IN ('issued','part_paid','overdue')`, [ids]);
  return r.rows[0].due;
}

export async function listPayments(scope, limit = 5) {
  const ids = isStaff(scope) ? [] : billingAccountIds(scope);
  if (!ids.length) return [];
  return (await query(
    `SELECT p.id,p.amount_p,p.channel,p.paid_at,i.number,i.id AS invoice_id FROM payments p JOIN invoices i ON i.id=p.invoice_id
     WHERE i.account_id = ANY($1) AND p.status='succeeded' ORDER BY p.paid_at DESC LIMIT $2`, [ids, limit])).rows;
}

// ----- Messages: internal notes are returned to staff only -----
export async function listMessages(scope, threadId) {
  const staffSeesInternal = hasStaffRole(scope, "admin", "accounts", "producer");
  if (isStaff(scope) && !staffSeesInternal) throw forbidden("Not available for your role");
  const t = staffSeesInternal
    ? await query("SELECT id FROM threads WHERE id=$1", [threadId])
    : await query("SELECT id FROM threads WHERE id=$1 AND account_id = ANY($2)", [threadId, scope.accountIds]);
  if (!t.rows[0]) throw notFound();
  const r = await query(
    `SELECT id,thread_id,author_id,body,internal,file_id,created_at FROM messages
     WHERE thread_id=$1 ${staffSeesInternal ? "" : "AND internal = false"} ORDER BY created_at`, [threadId]);
  return r.rows;
}

// ----- Media Network profile: only ever your own -----
export async function getMyMediaProfile(scope) {
  if (!accountIdsWith(scope, "media_network").length) throw forbidden("The media_network service is not switched on");
  const r = await query("SELECT user_id,prefs,status,created_at FROM media_profiles WHERE user_id=$1", [scope.user.id]);
  return r.rows[0] || null;
}

/** Staff-only lookup of one journalist profile (e.g. support). There is deliberately no list function. */
export async function getMediaProfileAsStaff(scope, userId) {
  requireStaff(scope, "admin");
  const r = await query("SELECT user_id,prefs,status,created_at FROM media_profiles WHERE user_id=$1", [userId]);
  if (!r.rows[0]) throw notFound();
  return r.rows[0];
}
