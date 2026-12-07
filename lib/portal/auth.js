// Identity: sign-up, password login, sessions, magic links / one-time codes / password reset.
import { query, tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict, unauthorized } from "./errors.js";
import { hashPassword, verifyPassword, sha256, randomToken, randomCode } from "./passwords.js";

const SESSION_DAYS = 30;
const TOKEN_TTL_MIN = { magic: 30, otp: 10, reset: 60 };
const MAX_OTP_ATTEMPTS = 5;

// What the user picks at sign-up -> account type and starting services.
export const SIGNUP_KINDS = {
  student:      { type: "student",      services: ["studio"] },
  creator:      { type: "individual",   services: ["studio"] },
  organisation: { type: "organisation", services: ["studio"] },
  journalist:   { type: "individual",   services: ["media_network"] },
  sponsor:      { type: "sponsor",      services: ["sponsor"] },
};

const normEmail = (e) => String(e || "").trim().toLowerCase();

/** Create user + account + member(owner) + services + consent, in the caller's transaction. */
export async function createUserWithAccount(db, { name, email, phone, password, kind, accountName, consentService = true, consentMarketing = false }) {
  const k = SIGNUP_KINDS[kind];
  if (!k) throw badRequest("Choose what you are signing up as");
  email = normEmail(email);
  if (!email.includes("@")) throw badRequest("A valid email is required");
  if (!String(name || "").trim()) throw badRequest("Name is required");
  if (password !== undefined && password !== null && String(password).length < 8) throw badRequest("Password must be at least 8 characters");

  const dup = await db.query("SELECT 1 FROM users WHERE email = $1", [email]);
  if (dup.rowCount) throw conflict("An account with that email already exists");

  const u = (await db.query(
    "INSERT INTO users(name,email,phone,password_hash) VALUES ($1,$2,$3,$4) RETURNING id,name,email",
    [name.trim(), email, phone || null, password ? hashPassword(password) : null]
  )).rows[0];
  const a = (await db.query(
    "INSERT INTO accounts(type,name,billing_email) VALUES ($1,$2,$3) RETURNING id,type,name",
    [k.type, (accountName || name).trim(), email]
  )).rows[0];
  await db.query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'owner',true)", [a.id, u.id]);
  for (const s of k.services) await db.query("INSERT INTO account_services(account_id,service) VALUES ($1,$2)", [a.id, s]);
  if (k.services.includes("media_network")) await db.query("INSERT INTO media_profiles(user_id) VALUES ($1)", [u.id]);
  if (consentService) await db.query("INSERT INTO consents(user_id,purpose,granted_at) VALUES ($1,'service',now())", [u.id]);
  if (consentMarketing) await db.query("INSERT INTO consents(user_id,purpose,granted_at) VALUES ($1,'marketing',now())", [u.id]);
  await audit(db, u.id, "signup", "user", u.id, { kind });
  return { user: u, account: a };
}

export const signUp = (input) => tx((db) => createUserWithAccount(db, input));

// ---------- Sessions ----------
export async function createSession(userId, db = { query }) {
  const token = randomToken();
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2, now() + ($3 || ' days')::interval)",
    [sha256(token), userId, String(SESSION_DAYS)]
  );
  await db.query("UPDATE users SET last_login_at = now() WHERE id = $1", [userId]);
  return token;
}

export async function userFromSession(token) {
  if (!token) return null;
  const { rows } = await query(
    `SELECT u.id,u.name,u.email,u.staff_role FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
  return rows[0] || null;
}

export const destroySession = (token) => query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);

export async function loginWithPassword(email, password) {
  const { rows } = await query("SELECT id,password_hash FROM users WHERE email = $1", [normEmail(email)]);
  const u = rows[0];
  // Hash even when the user is missing, to keep timing similar.
  const ok = verifyPassword(password, u?.password_hash || "pbkdf2$1$00$00");
  if (!u || !u.password_hash || !ok) throw unauthorized("Wrong email or password");
  return createSession(u.id);
}

// ---------- One-time tokens ----------
/** Returns the raw secret to email. magic/reset: long token. otp: 6-digit code. */
export async function issueToken(userId, purpose, db = { query }) {
  if (!TOKEN_TTL_MIN[purpose]) throw badRequest("Unknown token purpose");
  const secret = purpose === "otp" ? randomCode() : randomToken();
  const hash = purpose === "otp" ? sha256(userId + ":" + secret) : sha256(secret);
  // One live token per user+purpose.
  await db.query("UPDATE login_tokens SET used_at = now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL", [userId, purpose]);
  await db.query(
    "INSERT INTO login_tokens(user_id,purpose,token_hash,expires_at) VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)",
    [userId, purpose, hash, String(TOKEN_TTL_MIN[purpose])]
  );
  return secret;
}

/** Single use. magic/reset: pass token. otp: pass userId + token (the code). Returns userId or null. */
export async function consumeToken({ purpose, token, userId }, db = { query }) {
  if (!token) return null;
  if (purpose === "otp") {
    if (!userId) return null;
    const live = (await db.query(
      "SELECT id,attempts FROM login_tokens WHERE user_id=$1 AND purpose='otp' AND used_at IS NULL AND expires_at > now() FOR UPDATE",
      [userId])).rows[0];
    if (!live || live.attempts >= MAX_OTP_ATTEMPTS) return null;
    const r = await db.query(
      "UPDATE login_tokens SET used_at = now() WHERE id=$1 AND token_hash=$2 RETURNING user_id",
      [live.id, sha256(userId + ":" + token)]);
    if (r.rowCount) return r.rows[0].user_id;
    await db.query("UPDATE login_tokens SET attempts = attempts + 1 WHERE id=$1", [live.id]);
    return null;
  }
  const r = await db.query(
    `UPDATE login_tokens SET used_at = now()
     WHERE token_hash=$1 AND purpose=$2 AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
    [sha256(token), purpose]);
  return r.rowCount ? r.rows[0].user_id : null;
}

export async function loginWithMagicToken(token) {
  const userId = await consumeToken({ purpose: "magic", token });
  if (!userId) throw unauthorized("That link has expired or was already used");
  await query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id=$1", [userId]);
  return createSession(userId);
}

export async function loginWithOtp(email, code) {
  const { rows } = await query("SELECT id FROM users WHERE email=$1", [normEmail(email)]);
  const userId = rows[0] && (await consumeToken({ purpose: "otp", token: code, userId: rows[0].id }));
  if (!userId) throw unauthorized("That code is wrong or has expired");
  return createSession(userId);
}

export async function resetPassword(token, newPassword) {
  if (String(newPassword || "").length < 8) throw badRequest("Password must be at least 8 characters");
  return tx(async (db) => {
    const userId = await consumeToken({ purpose: "reset", token }, db);
    if (!userId) throw unauthorized("That reset link has expired or was already used");
    await db.query("UPDATE users SET password_hash=$2 WHERE id=$1", [userId, hashPassword(newPassword)]);
    await db.query("DELETE FROM sessions WHERE user_id=$1", [userId]);   // sign out everywhere
    await audit(db, userId, "password_reset", "user", userId);
    return createSession(userId, db);
  });
}

/** Look up by email for "send me a link" flows. Callers must not reveal whether the user exists. */
export async function findUserByEmail(email) {
  return (await query("SELECT id,name,email FROM users WHERE email=$1", [normEmail(email)])).rows[0] || null;
}
