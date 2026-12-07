"use server";
// Unified sign-in / sign-up for everyone (students, creators, organisations, journalists, sponsors).
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { loginWithPassword, loginWithMagicToken, loginWithOtp, signUp, issueToken, findUserByEmail, resetPassword, createSession, userFromSession } from "@/lib/portal/auth";
import { setSessionCookie, clearSession } from "@/lib/portal/session";
import { loadScope } from "@/lib/portal/policy";
import { sendMail, siteUrl } from "@/lib/portal/mail";
import { keyFor, getSubscriber } from "@/lib/store";
import { verifyPassword, startSession, endSession } from "@/lib/auth";
import { requestReset as legacyRequestReset } from "@/app/actions";
import { linkByEmail, ensureLegacySubscriber, portalEnabled } from "@/lib/legacy-bridge";

const str = (fd, k, max = 200) => String(fd.get(k) || "").trim().slice(0, max);
const back = (path, msg) => redirect(`${path}${path.includes("?") ? "&" : "?"}e=${encodeURIComponent(msg)}`);
const safeNext = (n) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/portal");
const isRedirect = (e) => String(e?.digest || "").startsWith("NEXT_REDIRECT");

/** After any successful sign-in: set the portal cookie, and the legacy one if they are a Media Network user. */
async function finishSignIn(token, next) {
  await setSessionCookie(token);
  try {
    const u = await userFromSession(token);
    const scope = await loadScope(u.id);
    if (scope.memberships.some((m) => m.services.has("media_network"))) {
      const sub = await ensureLegacySubscriber(u.id);
      if (sub) await startSession(sub.key);
    }
  } catch (e) { console.error("legacy session bridge", e?.message); }
  redirect(safeNext(next));
}

export async function unifiedLogin(fd) {
  const email = str(fd, "email", 160).toLowerCase(), pw = String(fd.get("password") || ""), next = str(fd, "next");
  let token;
  try {
    token = await loginWithPassword(email, pw);
  } catch (e) {
    if (e.status !== 401) throw e;
    // Existing Media Network subscriber who hasn't used the portal yet: check the legacy hash, then link them.
    const sub = await getSubscriber(keyFor(email));
    if (sub && sub.status !== "deleted" && verifyPassword(pw, sub.passwordHash)) {
      const linked = await linkByEmail(email);
      token = await createSession(linked.userId);
    } else back("/login" + (next ? `?next=${encodeURIComponent(next)}` : ""), "That email and password don't match.");
  }
  await finishSignIn(token, next);
}

export async function portalLogout() {
  await clearSession();
  await endSession();
  redirect("/");
}

/** Non-journalist sign-up. Journalists use the detailed form on /join?as=journalist (app/actions.js signup). */
export async function portalSignup(fd) {
  if (str(fd, "website")) redirect("/");
  const kind = str(fd, "kind", 20);
  const input = { name: str(fd, "name", 120), email: str(fd, "email", 160), phone: str(fd, "phone", 40), password: String(fd.get("password") || ""),
    kind, accountName: str(fd, "accountName", 120) || undefined, consentMarketing: fd.get("marketing") === "yes" };
  if (fd.get("consent") !== "yes") back(`/join?as=${kind}`, "Please agree to how we use your details so we can create your account.");
  let user;
  try { ({ user } = await signUp(input)); }
  catch (e) { if (e.status) back(`/join?as=${kind}`, e.message); throw e; }
  const token = await createSession(user.id);
  await finishSignIn(token, "/portal");
}

// ----- Magic link, one-time code, password reset -----
async function sendLink(email, purpose) {
  const u = await findUserByEmail(email);
  if (!u) return;   // never reveal whether the email exists
  const secret = await issueToken(u.id, purpose);
  if (purpose === "magic") {
    await sendMail({ to: u.email, subject: "Your Xtensions sign-in link", text: `Hi ${u.name},\n\nUse this link to sign in (valid 30 minutes, one use):\n\n${siteUrl()}/auth/magic?token=${secret}\n\nIf you didn't ask for it, ignore this email.` });
  } else if (purpose === "otp") {
    await sendMail({ to: u.email, subject: "Your Xtensions sign-in code", text: `Hi ${u.name},\n\nYour sign-in code is ${secret}. It works once and expires in 10 minutes.\n\nIf you didn't ask for it, ignore this email.` });
  } else {
    await sendMail({ to: u.email, subject: "Reset your Xtensions password", text: `Hi ${u.name},\n\nChoose a new password (link valid 1 hour):\n\n${siteUrl()}/login?reset=${secret}\n\nIf you didn't ask for this, ignore this email.` });
  }
}

export async function requestMagicLink(fd) { await sendLink(str(fd, "email", 160), "magic"); redirect("/login?mode=link"); }
export async function requestCode(fd) {
  const email = str(fd, "email", 160);
  await sendLink(email, "otp");
  redirect(`/login?mode=code&email=${encodeURIComponent(email)}`);
}
export async function submitCode(fd) {
  const email = str(fd, "email", 160);
  let token;
  try { token = await loginWithOtp(email, str(fd, "code", 12)); }
  catch (e) { if (e.status) back(`/login?mode=code&email=${encodeURIComponent(email)}`, e.message); throw e; }
  await finishSignIn(token, "/portal");
}

/** Portal users get a portal reset; subscribers not yet linked fall through to the legacy reset. */
export async function requestReset(fd) {
  const email = str(fd, "email", 160);
  if (await findUserByEmail(email)) { await sendLink(email, "reset"); redirect("/login?sent=1"); }
  return legacyRequestReset(fd);
}
export async function completePortalReset(fd) {
  const token = str(fd, "token", 300);
  let session;
  try { session = await resetPassword(token, String(fd.get("password") || "")); }
  catch (e) { if (e.status) back(`/login?reset=${token}`, e.message); throw e; }
  await finishSignIn(session, "/portal");
}
