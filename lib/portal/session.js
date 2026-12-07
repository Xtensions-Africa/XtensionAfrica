// Cookie plumbing for Next.js routes. Kept apart from auth.js so tests don't need Next.
import { cookies } from "next/headers";
import { createSession, destroySession, userFromSession } from "./auth.js";
import { loadScope } from "./policy.js";
import { unauthorized } from "./errors.js";

const COOKIE = "xp_s";   // portal session; distinct from the legacy Media Network cookie
const opts = {
  httpOnly: true, sameSite: "lax", path: "/",
  secure: process.env.NODE_ENV === "production", maxAge: 30 * 86400,
};

export async function setSessionCookie(token) { (await cookies()).set(COOKIE, token, opts); }
export async function clearSession() {
  const jar = await cookies();
  const t = jar.get(COOKIE)?.value;
  if (t) await destroySession(t);
  jar.delete(COOKIE);
}
export async function currentPortalUser() { return userFromSession((await cookies()).get(COOKIE)?.value); }

/** For pages and routes: the signed-in user's Scope, or throws 401. */
export async function requireScope() {
  const u = await currentPortalUser();
  if (!u) throw unauthorized();
  return loadScope(u.id);
}
export { createSession };
