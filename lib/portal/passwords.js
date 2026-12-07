// Same pbkdf2 format as the legacy Media Network store, so migrated hashes keep working.
import crypto from "node:crypto";

const ITER = 210000;
const eq = (a, b) => {
  const A = Buffer.from(a || ""), B = Buffer.from(b || "");
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(pw, salt, ITER, 32, "sha256").toString("hex");
  return `pbkdf2$${ITER}$${salt}$${hash}`;
}

export function verifyPassword(pw, stored) {
  const [, iter, salt, hash] = String(stored || "").split("$");
  if (!salt || !hash) return false;
  return eq(crypto.pbkdf2Sync(pw, salt, Number(iter), 32, "sha256").toString("hex"), hash);
}

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = () => crypto.randomBytes(32).toString("base64url");
export const randomCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");
