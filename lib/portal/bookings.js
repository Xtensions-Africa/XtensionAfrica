// Booking lifecycle. The DB exclusion constraint (bookings_no_overlap) decides who wins a slot;
// this layer turns its error into a friendly 409 and enforces the state machine (spec section 7).
import { query, tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict, forbidden, notFound } from "./errors.js";
import { assertTransition } from "./state.js";
import { getService, getSettings } from "./settings.js";
import { priceFor, depositFor } from "./pricing.js";
import { isValidStart } from "./slots.js";
import { addMinutes } from "./time.js";
import { voidUnpaidInvoicesForBooking } from "./invoices.js";
import { hasStaffRole, requireService, requireStaff } from "./policy.js";

const OVERLAP = "23P01";

/** Cancel pending holds past their expiry. Safe to call any time (also run by a cron job). */
export async function expireHolds(db = { query }) {
  const { rows } = await db.query(
    `UPDATE bookings SET status='cancelled'
     WHERE status='pending_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at <= now() RETURNING id`);
  for (const r of rows) {
    await audit(db, null, "booking_hold_expired", "booking", r.id, { from: "pending_payment", to: "cancelled" });
    await voidUnpaidInvoicesForBooking(db, null, r.id);
  }
  return rows.length;
}

/**
 * Create a pending_payment booking that holds the slot. No authorisation here: callers check access.
 * Must run inside a transaction (uses a savepoint). Returns the booking row.
 */
export async function createBooking(db, { accountId, bookedBy, serviceId, startsAt, guests = 0, notes = null, confirmed = false, passId = null, now = new Date() }) {
  const service = await getService(db, serviceId);
  if (!service || !service.active) throw badRequest("That service isn't available");
  const start = new Date(startsAt);
  if (!(await isValidStart(start, service, { now, db }))) throw badRequest("That time isn't available");
  if (!Number.isInteger(guests) || guests < 0 || guests > 20) throw badRequest("Guests must be between 0 and 20");

  const account = (await db.query("SELECT id,type,student_verified_at FROM accounts WHERE id=$1 AND status='active'", [accountId])).rows[0];
  if (!account) throw notFound();
  const settings = await getSettings(db);
  let { price_p, basis } = priceFor(service, account);
  let deposit_p = account.type === "organisation" ? depositFor(price_p, settings.org_deposit_pct) : 0;
  if (passId) { price_p = 0; basis = "pass"; deposit_p = 0; }   // a credit replaces payment and the org deposit

  await expireHolds(db);   // stale holds must not block a free slot
  await db.query("SAVEPOINT book");
  try {
    const { rows } = await db.query(
      `INSERT INTO bookings(account_id,booked_by,service_id,starts_at,ends_at,status,format,guests_count,price_p,price_basis,deposit_p,hold_expires_at,notes,pass_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() + ($12::text || ' minutes')::interval, $13, $14)
       RETURNING *`,
      [accountId, bookedBy || null, service.id, start, addMinutes(start, service.duration_min),
        confirmed ? "confirmed" : "pending_payment", service.format, guests, price_p, basis, deposit_p,
        confirmed ? null : String(settings.hold_minutes), notes, passId]);   // null hold = no expiry
    await db.query("RELEASE SAVEPOINT book");
    await audit(db, bookedBy, "booking_created", "booking", rows[0].id, { status: rows[0].status, price_p, basis });
    return rows[0];
  } catch (e) {
    if (e.code === OVERLAP) {
      await db.query("ROLLBACK TO SAVEPOINT book");
      throw conflict("Sorry, that slot was just taken. Please choose another time.");
    }
    throw e;
  }
}

/** Move a booking through the state machine. Locks the row, validates, audits. */
export async function transitionBooking(db, actorId, bookingId, to, meta = {}) {
  const b = (await db.query("SELECT * FROM bookings WHERE id=$1 FOR UPDATE", [bookingId])).rows[0];
  if (!b) throw notFound();
  assertTransition("booking", b.status, to);
  const r = await db.query(
    "UPDATE bookings SET status=$2, hold_expires_at = NULL WHERE id=$1 RETURNING *", [bookingId, to]);
  await audit(db, actorId, "booking_" + to, "booking", bookingId, { from: b.status, to, ...meta });
  if (to === "cancelled" && b.status === "pending_payment") await voidUnpaidInvoicesForBooking(db, actorId, bookingId);
  return r.rows[0];
}

/** pending_payment -> confirmed (payment succeeded, pass credit used, or deposit paid). */
export const confirmBooking = (db, actorId, bookingId, meta = {}) => transitionBooking(db, actorId, bookingId, "confirmed", meta);

// ---------- Client-facing ----------
export async function bookForClient(scope, accountId, input) {
  requireService(scope, accountId, "studio");
  return tx((db) => createBooking(db, { ...input, accountId, bookedBy: scope.user.id }));
}

async function loadForActor(db, scope, bookingId) {
  const b = (await db.query("SELECT * FROM bookings WHERE id=$1 FOR UPDATE", [bookingId])).rows[0];
  if (!b) throw notFound();
  if (!scope.staffRole) requireService(scope, b.account_id, "studio");   // 404 for strangers, 403 if studio is off
  return b;
}

export async function cancelBooking(scope, bookingId, { reason } = {}) {
  return tx(async (db) => {
    await loadForActor(db, scope, bookingId);
    if (scope.staffRole && !hasStaffRole(scope, "admin", "accounts", "producer")) throw forbidden();
    const cur = (await db.query("SELECT status FROM bookings WHERE id=$1", [bookingId])).rows[0];
    // Refund/credit rules are TBD: a cancelled paid booking is flagged for manual review by staff.
    return transitionBooking(db, scope.user.id, bookingId, "cancelled", { reason: reason || null, refund_review: cur.status === "confirmed" });
  });
}

export async function rescheduleBooking(scope, bookingId, newStart, { now = new Date() } = {}) {
  return tx(async (db) => {
    const b = await loadForActor(db, scope, bookingId);
    if (scope.staffRole && !hasStaffRole(scope, "admin", "producer")) throw forbidden();
    if (!["pending_payment", "confirmed"].includes(b.status)) throw conflict("Only upcoming bookings can be moved");
    const service = await getService(db, b.service_id);
    const start = new Date(newStart);
    if (!(await isValidStart(start, service, { now, db }))) throw badRequest("That time isn't available");
    await expireHolds(db);
    await db.query("SAVEPOINT move");
    try {
      const r = await db.query("UPDATE bookings SET starts_at=$2, ends_at=$3 WHERE id=$1 RETURNING *",
        [bookingId, start, addMinutes(start, service.duration_min)]);
      await db.query("RELEASE SAVEPOINT move");
      await audit(db, scope.user.id, "booking_rescheduled", "booking", bookingId, { from: b.starts_at, to: start });
      return r.rows[0];
    } catch (e) {
      if (e.code === OVERLAP) { await db.query("ROLLBACK TO SAVEPOINT move"); throw conflict("Sorry, that slot was just taken."); }
      throw e;
    }
  });
}

// ---------- Back office ----------
/** Staff create a booking for any account. `confirmed: true` skips payment (audited). */
export async function staffCreateBooking(scope, accountId, input) {
  requireStaff(scope, "admin", "accounts", "producer");
  return tx((db) => createBooking(db, { ...input, accountId, bookedBy: scope.user.id }));
}

export async function checkIn(scope, bookingId) {
  requireStaff(scope);   // any staff, including the assistant at the studio
  return tx((db) => transitionBooking(db, scope.user.id, bookingId, "checked_in"));
}

export async function markNoShow(scope, bookingId, { now = new Date() } = {}) {
  requireStaff(scope, "admin", "producer");
  return tx(async (db) => {
    const b = (await db.query("SELECT starts_at FROM bookings WHERE id=$1", [bookingId])).rows[0];
    if (!b) throw notFound();
    const { no_show_grace_min } = await getSettings(db);
    if (now < addMinutes(b.starts_at, no_show_grace_min)) throw conflict("Too early to mark a no-show: the grace period hasn't passed");
    return transitionBooking(db, scope.user.id, bookingId, "no_show");
  });
}

/** checked_in -> completed, and create the episode in 'recorded'. */
export async function completeBooking(scope, bookingId) {
  requireStaff(scope, "admin", "producer");
  return tx(async (db) => {
    const done = await transitionBooking(db, scope.user.id, bookingId, "completed");
    const svc = await getService(db, done.service_id);
    const ep = (await db.query(
      "INSERT INTO episodes(booking_id,account_id,title) VALUES ($1,$2,$3) RETURNING id",
      [done.id, done.account_id, `${svc.name} · ${done.starts_at.toISOString().slice(0, 10)}`])).rows[0];
    await audit(db, scope.user.id, "episode_created", "episode", ep.id, { booking_id: done.id });
    return { booking: done, episodeId: ep.id };
  });
}
