import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getSubscriber } from "./store";

const SECRET = process.env.SESSION_SECRET || "dev-only-secret-change-me";
const sign = (v) => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
const safeEq = (a, b) => {
  const A = Buffer.from(a || ""), B = Buffer.from(b || "");
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(pw, salt, 210000, 32, "sha256").toString("hex");
  return `pbkdf2$210000$${salt}$${hash}`;
}
export function verifyPassword(pw, stored) {
  const [, iter, salt, hash] = String(stored || "").split("$");
  if (!salt) return false;
  const h = crypto.pbkdf2Sync(pw, salt, Number(iter), 32, "sha256").toString("hex");
  return safeEq(h, hash);
}

const COOKIE = "xn_s";
const ADMIN = "xn_a";
const cookieOpts = (maxAge) => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge });

export async function startSession(key) {
  const exp = Date.now() + 30 * 86400000;
  const v = `${key}.${exp}`;
  (await cookies()).set(COOKIE, `${v}.${sign("s:" + v)}`, cookieOpts(30 * 86400));
}
export async function endSession() {
  (await cookies()).delete(COOKIE);
}
export async function currentUser() {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  const [key, exp, sig] = raw.split(".");
  if (!key || Number(exp) < Date.now() || !safeEq(sig, sign(`s:${key}.${exp}`))) return null;
  const s = await getSubscriber(key);
  return s && s.status !== "deleted" ? s : null;
}

// Unsubscribe / one-click links (no login needed)
export const linkToken = (key, purpose = "unsub") => `${key}.${sign(`${purpose}:${key}`)}`;
export function readLinkToken(t, purpose = "unsub") {
  const [key, sig] = String(t || "").split(".");
  return key && safeEq(sig, sign(`${purpose}:${key}`)) ? key : null;
}

// Password reset (signed + expiring)
export function resetToken(key, pwHash) {
  const exp = Date.now() + 3600000;
  return `${key}.${exp}.${sign(`reset:${key}.${exp}.${String(pwHash).slice(-12)}`)}`;
}
export function readResetToken(t, getHash) {
  const [key, exp, sig] = String(t || "").split(".");
  if (!key || Number(exp) < Date.now()) return null;
  return { key, check: (pwHash) => safeEq(sig, sign(`reset:${key}.${exp}.${String(pwHash).slice(-12)}`)) };
}

// Admin
export async function adminLogin(pw) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real || !safeEq(pw, real)) return false;
  const exp = Date.now() + 12 * 3600000;
  (await cookies()).set(ADMIN, `${exp}.${sign("admin:" + exp)}`, cookieOpts(12 * 3600));
  return true;
}
export async function isAdmin() {
  const raw = (await cookies()).get(ADMIN)?.value;
  if (!raw) return false;
  const [exp, sig] = raw.split(".");
  return Number(exp) > Date.now() && safeEq(sig, sign("admin:" + exp));
}
export async function adminLogout() {
  (await cookies()).delete(ADMIN);
}
export function cronAuthorized(req) {
  const s = process.env.CRON_SECRET;
  if (!s) return false;
  const h = req.headers.get("authorization") || "";
  const q = new URL(req.url).searchParams.get("key") || "";
  return safeEq(h, `Bearer ${s}`) || safeEq(q, s);
}
