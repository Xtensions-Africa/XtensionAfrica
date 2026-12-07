// Bridge to the legacy Media Network store (Vercel Blob subscribers). The Blob store stays the source
// for the daily digest; this links each subscriber to a portal user so there is one login.
// Pure DB code (no store import) so it can be tested; app/actions.js supplies the subscriber object.
import { tx } from "./db.js";
import { audit } from "./audit.js";

/**
 * Create or link the portal user for a legacy subscriber. Idempotent (media_profiles.legacy_key is unique).
 * Keeps the subscriber's password hash (same pbkdf2 format), so no reset is needed.
 * Returns { userId, accountId, created }.
 */
export function linkLegacySubscriber(sub) {
  return tx(async (db) => {
    const email = String(sub.email).trim().toLowerCase();
    const linked = (await db.query("SELECT user_id FROM media_profiles WHERE legacy_key=$1", [sub.key])).rows[0];
    let user = (await db.query("SELECT id FROM users WHERE email=$1", [email])).rows[0];
    let created = false;

    if (!user) {
      user = (await db.query("INSERT INTO users(name,email,phone,password_hash) VALUES ($1,$2,$3,$4) RETURNING id",
        [sub.name || email, email, sub.phone || null, sub.passwordHash || null])).rows[0];
      created = true;
      const consentAt = sub.consent?.at ? new Date(sub.consent.at) : new Date();
      await db.query("INSERT INTO consents(user_id,purpose,granted_at) VALUES ($1,'service',$2)", [user.id, consentAt]);
    } else if (!linked) {
      // Existing portal user (e.g. a student who is also a journalist): adopt the legacy hash only if they have none.
      await db.query("UPDATE users SET password_hash = COALESCE(password_hash,$2) WHERE id=$1", [user.id, sub.passwordHash || null]);
    }

    // Their account: the one they own, or a new individual account.
    let acc = (await db.query("SELECT a.id FROM accounts a JOIN account_members m ON m.account_id=a.id WHERE m.user_id=$1 AND m.role='owner' AND a.status='active' ORDER BY a.created_at LIMIT 1", [user.id])).rows[0];
    if (!acc) {
      acc = (await db.query("INSERT INTO accounts(type,name,billing_email) VALUES ('individual',$1,$2) RETURNING id", [sub.name || email, email])).rows[0];
      await db.query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'owner',true)", [acc.id, user.id]);
    }
    await db.query("SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE", [acc.id]);
    await db.query(
      `INSERT INTO account_services(account_id,service) VALUES ($1,'media_network')
       ON CONFLICT (account_id,service) DO UPDATE SET disabled_at=NULL`, [acc.id]);
    await db.query(
      `INSERT INTO media_profiles(user_id,legacy_key,prefs,status) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id) DO UPDATE SET legacy_key=COALESCE(media_profiles.legacy_key,EXCLUDED.legacy_key)`,
      [user.id, sub.key, JSON.stringify(sub.prefs || {}), sub.status || "active"]);
    if (created || !linked) await audit(db, user.id, "legacy_subscriber_linked", "user", user.id, { key: sub.key, created });
    return { userId: user.id, accountId: acc.id, created };
  });
}
