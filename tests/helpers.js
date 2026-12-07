import crypto from "node:crypto";
import { expect } from "vitest";
import { query, closePool } from "../lib/portal/db.js";

export { query, closePool };

let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

export async function makeUser(over = {}) {
  const u = uniq();
  const { rows } = await query(
    "INSERT INTO users(name,email,staff_role) VALUES ($1,$2,$3) RETURNING *",
    [over.name || `User ${u}`, over.email || `${u}@example.test`, over.staff_role || null]
  );
  return rows[0];
}

export async function makeAccount({ type = "individual", services = ["studio"], owner, verified = false, members = [] } = {}) {
  const { rows } = await query(
    "INSERT INTO accounts(type,name,student_verified_at) VALUES ($1,$2,$3) RETURNING *",
    [type, `Acct ${uniq()}`, verified ? new Date() : null]
  );
  const acc = rows[0];
  for (const s of services) await query("INSERT INTO account_services(account_id,service) VALUES ($1,$2)", [acc.id, s]);
  const o = owner || (await makeUser());
  await query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'owner',true)", [acc.id, o.id]);
  for (const m of members) {
    await query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'member',$3)",
      [acc.id, m.user.id, !!m.can_see_billing]);
  }
  return { account: acc, owner: o };
}

export async function makeService(over = {}) {
  const { rows } = await query(
    "INSERT INTO services(name,format,duration_min,price_p,student_price_p) VALUES ($1,$2,$3,$4,$5) RETURNING *",
    [over.name || "Test session", over.format || "audio", over.duration_min || 60, over.price_p ?? 45000, over.student_price_p ?? 35000]
  );
  return rows[0];
}

// ---- Booking test helpers ----
let dayCounter = 0;
let fileBase;
/**
 * A unique future Accra date (YYYY-MM-DD) on `weekday` (0=Sun..6=Sat). All test files share one database,
 * so each file draws from its own range of weeks (derived from its path) and never collides with another.
 */
export function futureDay(weekday = 2) {
  if (fileBase === undefined) {
    const h = crypto.createHash("sha1").update(expect.getState().testPath || "").digest().readUInt16BE(0);
    fileBase = (h % 1000) * 50;   // 1000 buckets x 50 weeks
  }
  const d = new Date(Date.UTC(2030, 0, 6 + weekday + 7 * (fileBase + dayCounter++)));   // 2030-01-06 is a Sunday
  return d.toISOString().slice(0, 10);
}

export async function setHours({ days = [1, 2, 3, 4, 5, 6], opens = "09:00", closes = "18:00" } = {}) {
  await query("DELETE FROM opening_hours");
  for (const d of days) await query("INSERT INTO opening_hours(weekday,opens,closes) VALUES ($1,$2,$3)", [d, opens, closes]);
}

export const slotAt = (dateStr, hhmm) => new Date(`${dateStr}T${hhmm}:00Z`);   // Accra is UTC+0
