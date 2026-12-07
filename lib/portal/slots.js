// Slot generation. Candidates come from opening hours; the DB exclusion constraint
// is the final word on overlaps, so this is for display and early validation.
import { query } from "./db.js";
import { addMinutes, fromLocal, minutesOf, toLocal } from "./time.js";
import { getSettings } from "./settings.js";

/** Candidate starts on one Accra-local date for a duration, ignoring bookings. */
export function candidatesForDay(dateStr, hoursRows, slotLen, durationMin) {
  const weekday = toLocal(fromLocal(dateStr, "12:00")).weekday;
  const out = [];
  for (const h of hoursRows.filter((r) => r.weekday === weekday)) {
    const opens = minutesOf(String(h.opens).slice(0, 5)), closes = minutesOf(String(h.closes).slice(0, 5));
    for (let t = opens; t + durationMin <= closes; t += slotLen) {
      const hh = String(Math.floor(t / 60)).padStart(2, "0"), mm = String(t % 60).padStart(2, "0");
      out.push(fromLocal(dateStr, `${hh}:${mm}`));
    }
  }
  return out;
}

const overlaps = (aS, aE, bS, bE) => aS < bE && bS < aE;

/** Free starts for a service on a date: within hours, in the future, not blacked out, not held or booked. */
export async function freeSlots(dateStr, service, { now = new Date(), db = { query } } = {}) {
  const settings = await getSettings(db);
  const hours = (await db.query("SELECT weekday,opens,closes FROM opening_hours")).rows;
  const cands = candidatesForDay(dateStr, hours, settings.slot_length_min, service.duration_min);
  if (!cands.length) return [];
  const from = cands[0], to = addMinutes(cands[cands.length - 1], service.duration_min);
  const busy = (await db.query(
    `SELECT starts_at s, ends_at e FROM bookings
     WHERE tstzrange(starts_at,ends_at) && tstzrange($1,$2)
       AND (status IN ('confirmed','checked_in') OR (status='pending_payment' AND hold_expires_at > now()))`, [from, to])).rows;
  const blackouts = (await db.query(
    "SELECT starts_at s, ends_at e FROM blackout_periods WHERE tstzrange(starts_at,ends_at) && tstzrange($1,$2)", [from, to])).rows;
  return cands.filter((s) => {
    const e = addMinutes(s, service.duration_min);
    return s > now && ![...busy, ...blackouts].some((b) => overlaps(s, e, b.s, b.e));
  });
}

/** Is `start` a legitimate slot start (hours, alignment, future, no blackout)? Bookings are not checked here. */
export async function isValidStart(start, service, { now = new Date(), db = { query } } = {}) {
  if (!(start instanceof Date) || isNaN(start)) return false;
  if (start <= now) return false;
  const settings = await getSettings(db);
  const hours = (await db.query("SELECT weekday,opens,closes FROM opening_hours")).rows;
  const { date } = toLocal(start);
  const ok = candidatesForDay(date, hours, settings.slot_length_min, service.duration_min).some((c) => c.getTime() === start.getTime());
  if (!ok) return false;
  const end = addMinutes(start, service.duration_min);
  const bo = await db.query("SELECT 1 FROM blackout_periods WHERE tstzrange(starts_at,ends_at) && tstzrange($1,$2)", [start, end]);
  return bo.rowCount === 0;
}
