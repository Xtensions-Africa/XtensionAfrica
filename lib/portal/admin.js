// Back-office reads and settings. Every function checks the staff role itself (spec section 4):
//   admin: everything · accounts: clients, invoices, payments, verification · producer: schedule, bookings
//   (no payment details) · assistant: day schedule and check-in only (no prices, invoices or contacts).
import { query, tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict, notFound } from "./errors.js";
import { requireStaff } from "./policy.js";
import { notifyOnce, gh } from "./notify.js";
import { siteUrl } from "./mail.js";

const toDateStr = (d) => new Date(d).toISOString().slice(0, 10);

// ---------- Calendar ----------
/** Bookings and blackouts for [from, from+days). Assistants get no prices and no contact details. */
export async function calendarRange(scope, fromDate, days = 7) {
  requireStaff(scope, "admin", "producer", "assistant");
  const from = new Date(`${fromDate}T00:00:00Z`);
  if (isNaN(from)) throw badRequest("Bad date");
  const to = new Date(from.getTime() + Math.min(Math.max(days, 1), 31) * 86400000);
  const bookings = (await query(
    `SELECT b.id,b.starts_at,b.ends_at,b.status,b.guests_count,b.format,b.run_sheet_file_id,b.account_id,
            a.name AS account_name, s.name AS service_name, b.price_p, b.price_basis
     FROM bookings b JOIN accounts a ON a.id=b.account_id JOIN services s ON s.id=b.service_id
     WHERE b.starts_at >= $1 AND b.starts_at < $2 AND b.status <> 'cancelled' ORDER BY b.starts_at`, [from, to])).rows;
  const blackouts = (await query("SELECT * FROM blackout_periods WHERE starts_at < $2 AND ends_at > $1 ORDER BY starts_at", [from, to])).rows;
  if (scope.staffRole === "assistant") for (const b of bookings) { delete b.price_p; delete b.price_basis; }
  return { from, to, bookings, blackouts };
}

export async function addBlackout(scope, { startsAt, endsAt, reason }) {
  requireStaff(scope, "admin", "producer");
  const s = new Date(startsAt), e = new Date(endsAt);
  if (isNaN(s) || isNaN(e) || e <= s) throw badRequest("The end must be after the start");
  return tx(async (db) => {
    const b = (await db.query("INSERT INTO blackout_periods(starts_at,ends_at,reason) VALUES ($1,$2,$3) RETURNING *", [s, e, reason || null])).rows[0];
    // Existing bookings are not cancelled automatically: the caller shows them so staff can move or cancel each.
    const clash = (await db.query(
      "SELECT id FROM bookings WHERE status IN ('pending_payment','confirmed') AND tstzrange(starts_at,ends_at) && tstzrange($1,$2)", [s, e])).rows;
    await audit(db, scope.user.id, "blackout_added", "blackout", b.id, { clashing_bookings: clash.length });
    return { blackout: b, clashingBookingIds: clash.map((c) => c.id) };
  });
}

export async function removeBlackout(scope, id) {
  requireStaff(scope, "admin", "producer");
  const r = await query("DELETE FROM blackout_periods WHERE id=$1 RETURNING id", [id]);
  if (!r.rowCount) throw notFound();
  await audit({ query }, scope.user.id, "blackout_removed", "blackout", id);
}

// ---------- Bookings management ----------
export async function adminBookings(scope, { status, q, from, to, limit = 200 } = {}) {
  requireStaff(scope, "admin", "producer", "accounts");
  const money = scope.staffRole !== "producer";   // producers don't see payment details
  const where = [], p = [];
  if (status) { p.push(status); where.push(`b.status = $${p.length}`); }
  if (from) { p.push(from); where.push(`b.starts_at >= $${p.length}`); }
  if (to) { p.push(to); where.push(`b.starts_at < $${p.length}`); }
  if (q) { p.push(`%${q}%`); where.push(`(a.name ILIKE $${p.length} OR u.email ILIKE $${p.length})`); }
  p.push(Math.min(limit, 500));
  const { rows } = await query(
    `SELECT b.id,b.starts_at,b.ends_at,b.status,b.guests_count,b.price_p,b.price_basis,b.deposit_p,b.account_id,
            a.name AS account_name, s.name AS service_name, u.name AS booked_by_name, u.email AS booked_by_email,
            EXISTS (SELECT 1 FROM audit_log l WHERE l.entity='booking' AND l.entity_id=b.id AND l.meta->>'refund_review'='true') AS refund_review
     FROM bookings b JOIN accounts a ON a.id=b.account_id JOIN services s ON s.id=b.service_id LEFT JOIN users u ON u.id=b.booked_by
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY b.starts_at DESC LIMIT $${p.length}`, p);
  if (!money) for (const r of rows) { delete r.price_p; delete r.deposit_p; delete r.price_basis; delete r.refund_review; }
  return rows;
}

// ---------- Clients ----------
export async function listClients(scope, { q } = {}) {
  requireStaff(scope, "admin", "accounts");
  const p = [];
  let where = "";
  if (q) { p.push(`%${q}%`); where = `WHERE a.name ILIKE $1 OR EXISTS (SELECT 1 FROM account_members m JOIN users u ON u.id=m.user_id WHERE m.account_id=a.id AND (u.email ILIKE $1 OR u.name ILIKE $1))`; }
  return (await query(
    `SELECT a.id,a.name,a.type,a.status,a.student_verified_at,a.created_at,
            (SELECT COUNT(*) FROM bookings b WHERE b.account_id=a.id)::int AS bookings,
            (SELECT string_agg(s.service::text, ', ') FROM account_services s WHERE s.account_id=a.id AND s.disabled_at IS NULL) AS services
     FROM accounts a ${where} ORDER BY a.created_at DESC LIMIT 300`, p)).rows;
}

export async function getClient(scope, accountId) {
  requireStaff(scope, "admin", "accounts");
  const account = (await query("SELECT * FROM accounts WHERE id=$1", [accountId])).rows[0];
  if (!account) throw notFound();
  const members = (await query(
    `SELECT u.id,u.name,u.email,u.phone,m.role,m.can_see_billing FROM account_members m JOIN users u ON u.id=m.user_id WHERE m.account_id=$1 ORDER BY m.role`, [accountId])).rows;
  const bookings = (await query(
    `SELECT b.id,b.starts_at,b.status,b.price_p,b.price_basis,s.name AS service_name FROM bookings b JOIN services s ON s.id=b.service_id WHERE b.account_id=$1 ORDER BY b.starts_at DESC LIMIT 50`, [accountId])).rows;
  const invoices = (await query("SELECT id,number,kind,status,total_p,issued_at FROM invoices WHERE account_id=$1 ORDER BY issued_at DESC NULLS LAST LIMIT 50", [accountId])).rows;
  const passes = (await query("SELECT id,credits_total,credits_used,expires_at FROM creator_passes WHERE account_id=$1 ORDER BY expires_at DESC NULLS LAST", [accountId])).rows;
  return { account, members, bookings, invoices, passes };
}

/** Accounts a booking can be created for (studio on, active). */
export async function bookableAccounts(scope) {
  requireStaff(scope, "admin", "producer", "accounts");
  return (await query(
    `SELECT a.id,a.name,a.type FROM accounts a WHERE a.status='active'
     AND EXISTS (SELECT 1 FROM account_services s WHERE s.account_id=a.id AND s.service='studio' AND s.disabled_at IS NULL) ORDER BY a.name LIMIT 500`)).rows;
}

// ---------- Settings (admin) ----------
const INT_SETTINGS = { slot_length_min: [15, 240], hold_minutes: [5, 120], no_show_grace_min: [0, 120], org_deposit_pct: [0, 100], pass_credits: [1, 100], pass_price_p: [0, 100000000], pass_valid_days: [1, 1000] };

export async function updateSettings(scope, values) {
  requireStaff(scope, "admin");
  return tx(async (db) => {
    for (const [k, v] of Object.entries(values)) {
      const range = INT_SETTINGS[k];
      if (!range) throw badRequest(`Unknown setting ${k}`);
      if (!Number.isInteger(v) || v < range[0] || v > range[1]) throw badRequest(`${k} must be a whole number between ${range[0]} and ${range[1]}`);
      await db.query("INSERT INTO studio_settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [k, JSON.stringify(v)]);
    }
    await audit(db, scope.user.id, "settings_updated", "settings", null, values);
  });
}

export async function upsertService(scope, { id, name, format, durationMin, pricePesewas, studentPricePesewas, active = true }) {
  requireStaff(scope, "admin");
  if (!String(name || "").trim()) throw badRequest("Give the service a name");
  if (!["audio", "video", "branded"].includes(format)) throw badRequest("Choose audio, video or branded");
  const ints = [durationMin, pricePesewas]; if (studentPricePesewas != null) ints.push(studentPricePesewas);
  if (ints.some((n) => !Number.isInteger(n) || n < 0) || durationMin <= 0) throw badRequest("Duration and prices must be whole, positive numbers");
  if (studentPricePesewas != null && studentPricePesewas > pricePesewas) throw badRequest("The student price can't be higher than the standard price");
  const r = id
    ? await query("UPDATE services SET name=$2,format=$3,duration_min=$4,price_p=$5,student_price_p=$6,active=$7 WHERE id=$1 RETURNING *", [id, name.trim(), format, durationMin, pricePesewas, studentPricePesewas ?? null, active])
    : await query("INSERT INTO services(name,format,duration_min,price_p,student_price_p,active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", [name.trim(), format, durationMin, pricePesewas, studentPricePesewas ?? null, active]);
  if (!r.rows[0]) throw notFound();
  await audit({ query }, scope.user.id, id ? "service_updated" : "service_created", "service", r.rows[0].id, { price_p: pricePesewas, student_price_p: studentPricePesewas ?? null });
  return r.rows[0];
}

/** Replace the weekly opening hours. rows: [{weekday 0-6, opens "HH:MM", closes "HH:MM"}]. */
export async function setOpeningHours(scope, rows) {
  requireStaff(scope, "admin");
  const re = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const r of rows) {
    if (!Number.isInteger(r.weekday) || r.weekday < 0 || r.weekday > 6 || !re.test(r.opens) || !re.test(r.closes) || r.closes <= r.opens) throw badRequest("Opening hours need a day, and a closing time after the opening time");
  }
  return tx(async (db) => {
    await db.query("DELETE FROM opening_hours");
    for (const r of rows) await db.query("INSERT INTO opening_hours(weekday,opens,closes) VALUES ($1,$2,$3)", [r.weekday, r.opens, r.closes]);
    await audit(db, scope.user.id, "opening_hours_updated", "settings", null, { rows: rows.length });
  });
}

// ---------- Invoices and collections ----------
export async function listInvoicesAdmin(scope, { status, kind } = {}) {
  requireStaff(scope, "admin", "accounts");
  const where = [], p = [];
  if (status) { p.push(status); where.push(`i.status = $${p.length}`); }
  if (kind) { p.push(kind); where.push(`i.kind = $${p.length}`); }
  return (await query(
    `SELECT i.id,i.number,i.kind,i.status,i.total_p,i.issued_at,i.due_at,a.name AS account_name,i.account_id,
            COALESCE((SELECT SUM(p.amount_p) FROM payments p WHERE p.invoice_id=i.id AND p.status='succeeded'),0)::int AS paid_p
     FROM invoices i JOIN accounts a ON a.id=i.account_id ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY (i.status='overdue') DESC, i.issued_at DESC NULLS LAST LIMIT 300`, p)).rows;
}

export async function collectionsSummary(scope) {
  requireStaff(scope, "admin", "accounts");
  const r = (await query(
    `SELECT COUNT(*) FILTER (WHERE status='overdue')::int AS overdue_count,
            COALESCE(SUM(total_p) FILTER (WHERE status='overdue'),0)::int AS overdue_p,
            COUNT(*) FILTER (WHERE kind='deposit' AND status IN ('issued','overdue'))::int AS open_deposits,
            COALESCE(SUM(total_p) FILTER (WHERE status IN ('issued','part_paid','overdue')),0)::int AS outstanding_p
     FROM invoices`)).rows[0];
  return r;
}

/** Email the account owner a payment reminder. At most one per invoice per day. */
export async function sendInvoiceReminder(scope, invoiceId, { today = toDateStr(new Date()) } = {}) {
  requireStaff(scope, "admin", "accounts");
  const inv = (await query(
    `SELECT i.*, (i.total_p - COALESCE((SELECT SUM(amount_p) FROM payments p WHERE p.invoice_id=i.id AND p.status='succeeded'),0))::int AS owing_p
     FROM invoices i WHERE i.id=$1`, [invoiceId])).rows[0];
  if (!inv) throw notFound();
  if (!["issued", "part_paid", "overdue"].includes(inv.status)) throw conflict("That invoice isn't waiting for payment");
  const o = (await query("SELECT u.id,u.name,u.email FROM account_members m JOIN users u ON u.id=m.user_id WHERE m.account_id=$1 AND m.role='owner' LIMIT 1", [inv.account_id])).rows[0];
  if (!o) throw conflict("No owner to send this to");
  // notification_log is unique per (kind, ref): a day-stamped kind allows one reminder a day.
  const sent = await notifyOnce({
    userId: o.id, to: o.email, kind: `invoice_reminder_${today}`, refId: inv.id,
    subject: `Reminder: invoice ${inv.number} (${gh(inv.owing_p)} due)`,
    text: `Hi ${o.name},\n\nA friendly reminder that invoice ${inv.number} has ${gh(inv.owing_p)} outstanding${inv.due_at ? ` (due ${new Date(inv.due_at).toDateString()})` : ""}.\n\nPay by mobile money or card: ${siteUrl()}/portal/billing/${inv.id}\n\nIf you've already paid, thank you, and please ignore this.\n\nXtensions Africa`,
  });
  if (sent) await audit({ query }, scope.user.id, "invoice_reminder_sent", "invoice", inv.id);
  return { sent };
}
