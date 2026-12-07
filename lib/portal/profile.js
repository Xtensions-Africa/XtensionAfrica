// Profile, consents, password. Self-service for the signed-in user.
import { query, tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, unauthorized } from "./errors.js";
import { hashPassword, verifyPassword } from "./passwords.js";

export const CONSENT_PURPOSES = { marketing: "News, offers and updates from Xtensions Africa", publish_likeness: "Publish my name and likeness on episodes" };

export async function getProfile(userId) {
  const u = (await query("SELECT id,name,email,phone,notify_channel,(password_hash IS NOT NULL) AS has_password FROM users WHERE id=$1", [userId])).rows[0];
  const { rows } = await query(
    `SELECT DISTINCT ON (purpose) purpose, granted_at, withdrawn_at FROM consents WHERE user_id=$1 ORDER BY purpose, granted_at DESC`, [userId]);
  return { ...u, consents: Object.fromEntries(rows.map((c) => [c.purpose, { granted: !c.withdrawn_at, at: c.granted_at }])) };
}

export async function updateProfile(userId, { name, phone, notifyChannel }) {
  if (!String(name || "").trim()) throw badRequest("Name is required");
  if (notifyChannel === "sms" && !String(phone || "").trim()) throw badRequest("Add a phone number to get SMS notifications");
  if (!["email", "sms"].includes(notifyChannel)) throw badRequest("Choose email or SMS");
  await query("UPDATE users SET name=$2, phone=$3, notify_channel=$4 WHERE id=$1", [userId, String(name).trim(), phone ? String(phone).trim() : null, notifyChannel]);
}

/** Grant or withdraw a consent. Withdrawing keeps the history: the row gets withdrawn_at. */
export async function setConsent(userId, purpose, granted) {
  if (!CONSENT_PURPOSES[purpose]) throw badRequest("Unknown consent");
  return tx(async (db) => {
    const cur = (await db.query("SELECT id FROM consents WHERE user_id=$1 AND purpose=$2 AND withdrawn_at IS NULL", [userId, purpose])).rows[0];
    if (granted && !cur) await db.query("INSERT INTO consents(user_id,purpose,granted_at) VALUES ($1,$2,now())", [userId, purpose]);
    if (!granted && cur) await db.query("UPDATE consents SET withdrawn_at=now() WHERE id=$1", [cur.id]);
    await audit(db, userId, granted ? "consent_granted" : "consent_withdrawn", "user", userId, { purpose });
  });
}

/** Set or change a password. Users who have none (guest checkout) don't need a current one. */
export async function setPassword(userId, { current, next }) {
  if (String(next || "").length < 8) throw badRequest("Password must be at least 8 characters");
  const u = (await query("SELECT password_hash FROM users WHERE id=$1", [userId])).rows[0];
  if (u.password_hash && !verifyPassword(current || "", u.password_hash)) throw unauthorized("Your current password is wrong");
  await query("UPDATE users SET password_hash=$2 WHERE id=$1", [userId, hashPassword(next)]);
  await audit({ query }, userId, "password_changed", "user", userId);
}
