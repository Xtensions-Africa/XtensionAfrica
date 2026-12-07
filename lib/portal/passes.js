// Creator Pass: a bundle of session credits. Using a credit confirms a booking without payment
// and increments credits_used in the same transaction (spec rule 4).
import { tx, query } from "./db.js";
import { audit } from "./audit.js";
import { conflict } from "./errors.js";
import { getSettings } from "./settings.js";
import { createBooking, confirmBooking } from "./bookings.js";
import { requireService } from "./policy.js";

/** Called once when a 'pass' invoice becomes fully paid (idempotent via the unique invoice_id index). */
export async function createPassFromInvoice(db, invoice) {
  const s = await getSettings(db);
  const r = await db.query(
    `INSERT INTO creator_passes(account_id,credits_total,expires_at,invoice_id)
     VALUES ($1,$2, now() + ($3::text || ' days')::interval, $4)
     ON CONFLICT (invoice_id) WHERE invoice_id IS NOT NULL DO NOTHING RETURNING *`,
    [invoice.account_id, s.pass_credits, String(s.pass_valid_days), invoice.id]);
  if (r.rows[0]) await audit(db, null, "pass_created", "creator_pass", r.rows[0].id, { invoice_id: invoice.id, credits: s.pass_credits });
  return r.rows[0] || null;
}

export async function bookWithPass(scope, accountId, input) {
  requireService(scope, accountId, "studio");
  return tx(async (db) => {
    // Lock the soonest-expiring usable pass; concurrent bookings serialise here, so the last credit is used once.
    const pass = (await db.query(
      `SELECT * FROM creator_passes
       WHERE account_id=$1 AND credits_used < credits_total AND (expires_at IS NULL OR expires_at > now())
       ORDER BY expires_at NULLS LAST LIMIT 1 FOR UPDATE`, [accountId])).rows[0];
    if (!pass) throw conflict("You have no Creator Pass credits left");
    // If the slot is taken this throws and the whole transaction (including the credit) rolls back.
    const pending = await createBooking(db, { ...input, accountId, bookedBy: scope.user.id, passId: pass.id });
    await db.query("UPDATE creator_passes SET credits_used = credits_used + 1 WHERE id=$1", [pass.id]);
    const booking = await confirmBooking(db, scope.user.id, pending.id, { via: "pass", pass_id: pass.id });
    await audit(db, scope.user.id, "pass_credit_used", "creator_pass", pass.id, { booking_id: booking.id, left: pass.credits_total - pass.credits_used - 1 });
    return booking;
  });
}

/** Credits and expiry for display. Scoped by the caller to accounts they belong to. */
export async function passSummary(accountIds) {
  const { rows } = await query(
    `SELECT account_id,
            COALESCE(SUM(credits_total - credits_used) FILTER (WHERE expires_at IS NULL OR expires_at > now()),0)::int AS credits_left,
            COALESCE(SUM(credits_total) FILTER (WHERE expires_at IS NULL OR expires_at > now()),0)::int AS credits_total,
            MIN(expires_at) FILTER (WHERE credits_used < credits_total AND (expires_at IS NULL OR expires_at > now())) AS next_expiry
     FROM creator_passes WHERE account_id = ANY($1) GROUP BY account_id`, [accountIds]);
  return rows;
}
