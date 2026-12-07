"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import crypto from "node:crypto";
import { keyFor, getSubscriber, saveSubscriber, remove, subPath, day, getStoriesFor, saveStoriesFor, logRun } from "@/lib/store";
import { hashPassword, verifyPassword, startSession, endSession, currentUser, adminLogin as doAdminLogin, adminLogout as doAdminLogout, isAdmin, readLinkToken, resetToken, readResetToken } from "@/lib/auth";
import { expandCountrySelection, BEATS, TYPES, FREQUENCIES, detectBeats } from "@/lib/taxonomy";
import { ingestAll } from "@/lib/ingest";
import { runDigests, sendBreakingAlerts, SITE } from "@/lib/digest";
import { sendMany, emailLive } from "@/lib/mail";
import { linkLegacySubscriber } from "@/lib/portal/legacy";
import { createSession } from "@/lib/portal/auth";
import { setSessionCookie, clearSession } from "@/lib/portal/session";
import { portalEnabled } from "@/lib/legacy-bridge";

const CONSENT_VERSION = "2026-11-v1";
const str = (fd, k, max = 200) => String(fd.get(k) || "").trim().slice(0, max);
const back = (path, msg) => redirect(`${path}${path.includes("?") ? "&" : "?"}e=${encodeURIComponent(msg)}`);

export async function signup(fd) {
  const name = str(fd, "name", 120), email = str(fd, "email", 160).toLowerCase(), pw = String(fd.get("password") || "");
  if (str(fd, "website")) redirect("/"); // honeypot
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) back("/join", "Please enter your name and a valid email address.");
  if (pw.length < 8) back("/join", "Your password needs at least 8 characters.");
  if (fd.get("consent") !== "yes") back("/join", "Please tick the consent box so we can send you briefings.");
  const key = keyFor(email);
  const existing = await getSubscriber(key);
  if (existing && existing.status !== "deleted") back("/login", "You already have an account. Please sign in.");
  const now = new Date().toISOString();
  await saveSubscriber({
    key, email, name, status: "active", createdAt: now,
    organisation: str(fd, "organisation"), affiliation: str(fd, "affiliation", 40), role: str(fd, "role", 60),
    medium: str(fd, "medium", 40), country: str(fd, "country", 4), phone: str(fd, "phone", 40),
    passwordHash: hashPassword(pw),
    consent: { at: now, version: CONSENT_VERSION, text: "I agree to receive news digests and alerts from the Xtensions Africa Media Network and for Xtensions Africa to store my details for that purpose. I can unsubscribe or delete my data at any time." },
    prefs: { countries: str(fd, "country", 4) ? [str(fd, "country", 4)] : ["ALL"], panAfrican: true, beats: ["ALL"], types: ["breaking", "news", "release", "events", "opportunities"], frequency: "daily", breakingAlerts: true, format: "full", language: "en" },
  });
  await startSession(key);
  if (portalEnabled()) {
    // One identity: mirror the new subscriber into the portal (same password hash) and sign them in there too.
    // If this fails the subscriber still works; the next sign-in links them.
    try {
      const sub = await getSubscriber(key);
      const linked = await linkLegacySubscriber(sub);
      await setSessionCookie(await createSession(linked.userId));
    } catch (e) { console.error("portal link on signup failed", e?.message); }
  }
  redirect("/preferences?welcome=1");
}

export async function login(fd) {
  const email = str(fd, "email", 160).toLowerCase();
  const s = await getSubscriber(keyFor(email));
  if (!s || s.status === "deleted" || !verifyPassword(String(fd.get("password") || ""), s.passwordHash)) back("/login", "That email and password don't match.");
  s.lastLoginAt = new Date().toISOString();
  await saveSubscriber(s);
  await startSession(s.key);
  redirect("/dashboard");
}

export async function logout() {
  await endSession();
  if (portalEnabled()) await clearSession();
  redirect("/");
}

export async function savePrefs(fd) {
  const u = await currentUser();
  if (!u) redirect("/login");
  const valid = (arr, list) => arr.filter((x) => list.some((l) => l[0] === x));
  const beats = fd.getAll("beats");
  const countries = expandCountrySelection(fd.getAll("countries"));
  const types = valid(fd.getAll("types"), TYPES);
  if (!countries.length) back("/preferences", "Choose at least one country or region.");
  if (!types.length) back("/preferences", "Choose at least one kind of story.");
  u.prefs = {
    countries, panAfrican: fd.get("panAfrican") === "yes",
    beats: beats.includes("ALL") || !beats.length ? ["ALL"] : valid(beats, BEATS),
    types,
    frequency: valid([String(fd.get("frequency"))], FREQUENCIES)[0] || "daily",
    breakingAlerts: fd.get("breakingAlerts") === "yes",
    format: fd.get("format") === "headlines" ? "headlines" : "full",
    language: fd.get("language") === "fr" ? "fr" : "en",
  };
  if (u.status === "paused") u.status = "active";
  await saveSubscriber(u);
  redirect("/dashboard?saved=1");
}

export async function updateProfile(fd) {
  const u = await currentUser();
  if (!u) redirect("/login");
  for (const k of ["name", "organisation", "affiliation", "role", "medium", "country", "phone"]) u[k] = str(fd, k);
  const np = String(fd.get("newPassword") || "");
  if (np) {
    if (!verifyPassword(String(fd.get("currentPassword") || ""), u.passwordHash)) back("/account", "Your current password is incorrect.");
    if (np.length < 8) back("/account", "New password needs at least 8 characters.");
    u.passwordHash = hashPassword(np);
  }
  await saveSubscriber(u);
  redirect("/account?saved=1");
}

export async function pauseOrResume() {
  const u = await currentUser();
  if (!u) redirect("/login");
  u.status = u.status === "paused" ? "active" : "paused";
  await saveSubscriber(u);
  redirect("/dashboard");
}

export async function deleteAccount(fd) {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (str(fd, "confirm") !== "DELETE") back("/account", "Type DELETE to confirm.");
  await remove(subPath(u.key));
  await endSession();
  redirect("/?deleted=1");
}

export async function unsubscribe(fd) {
  const key = readLinkToken(str(fd, "t", 200));
  const s = key && (await getSubscriber(key));
  if (!s) redirect("/unsubscribe?done=invalid");
  if (fd.get("mode") === "delete") await remove(subPath(key));
  else { s.status = "paused"; s.unsubscribedAt = new Date().toISOString(); await saveSubscriber(s); }
  redirect(`/unsubscribe?done=${fd.get("mode") === "delete" ? "deleted" : "paused"}`);
}

export async function requestReset(fd) {
  const s = await getSubscriber(keyFor(str(fd, "email", 160).toLowerCase()));
  if (s && emailLive) {
    const url = `${SITE}/login?reset=${resetToken(s.key, s.passwordHash)}`;
    await sendMany([{ to: s.email, subject: "Reset your Xtensions Media Network password", html: `<p>Hello ${s.name},</p><p><a href="${url}">Click here to choose a new password</a>. The link expires in one hour.</p><p>If you didn't ask for this, ignore this email.</p>`, text: `Reset your password: ${url}` }]);
  }
  redirect(`/login?sent=${emailLive ? 1 : 0}`);
}

export async function completeReset(fd) {
  const t = readResetToken(str(fd, "token", 300));
  const s = t && (await getSubscriber(t.key));
  if (!s || !t.check(s.passwordHash)) back("/login", "That reset link has expired. Please request a new one.");
  const pw = String(fd.get("password") || "");
  if (pw.length < 8) back(`/login?reset=${str(fd, "token", 300)}`, "Password needs at least 8 characters.");
  s.passwordHash = hashPassword(pw);
  await saveSubscriber(s);
  await startSession(s.key);
  redirect("/dashboard");
}

// ---------------- admin ----------------
export async function adminLogin(fd) {
  if (!(await doAdminLogin(String(fd.get("password") || "")))) back("/admin/login", "Wrong password.");
  redirect("/admin");
}
export async function adminLogout() {
  await doAdminLogout();
  redirect("/admin/login");
}
async function guard() {
  if (!(await isAdmin())) redirect("/admin/login");
}

export async function adminIngest() {
  await guard();
  const r = await ingestAll();
  const a = await sendBreakingAlerts(r.fresh);
  await logRun({ task: "ingest (manual)", added: r.added, feedsOk: `${r.ok}/${r.feeds}`, breaking: r.breaking, alertRecipients: a.recipients, ms: r.ms });
  revalidatePath("/admin");
  redirect(`/admin?m=${encodeURIComponent(`Fetched ${r.ok}/${r.feeds} feeds · ${r.added} new stories · ${r.breaking} breaking · ${a.recipients} alert recipients`)}`);
}

export async function adminDigest(fd) {
  await guard();
  const send = fd.get("mode") === "send";
  const r = await runDigests({ send, force: fd.get("force") === "yes" });
  if (send) await logRun({ task: "digest (manual)", ...r });
  redirect(`/admin?m=${encodeURIComponent(`${send ? "Digest run" : "Dry run"}: ${r.built} digests built for ${r.subscribers} active subscribers (${r.notDue} not due today, ${r.skippedEmpty} with no matching stories${r.already ? `, ${r.already} already done today` : ""}). Delivery: ${r.mode}${r.mode === "live" ? ` · ${r.sent} sent, ${r.failed} failed` : ""}.`)}`);
}

export async function adminPostStory(fd) {
  await guard();
  const title = str(fd, "title", 240), link = str(fd, "link", 500);
  if (!title) back("/admin", "A story needs a title.");
  const countries = expandCountrySelection(fd.getAll("countries")).filter((c) => c !== "ALL");
  const beats = fd.getAll("beats").filter((b) => BEATS.some((x) => x[0] === b));
  const summary = str(fd, "summary", 600);
  const story = {
    id: crypto.randomBytes(8).toString("hex"), title, summary,
    link: link || `${SITE}/dashboard`, source: str(fd, "source", 80) || "Xtensions Africa",
    publishedAt: new Date().toISOString(), countries: countries.length ? countries : ["AF"],
    beats: beats.length ? beats : detectBeats(`${title} ${summary}`),
    type: TYPES.some((t) => t[0] === fd.get("type")) ? String(fd.get("type")) : "release",
    breaking: fd.get("breaking") === "yes", origin: "xtensions", ingestedAt: new Date().toISOString(),
  };
  const today = day();
  await saveStoriesFor(today, [...(await getStoriesFor(today)), story]);
  let note = "Story published to the network.";
  if (story.breaking && fd.get("alertNow") === "yes") {
    const a = await sendBreakingAlerts([story]);
    note += ` Breaking alert → ${a.recipients} subscribers (${a.mode === "live" ? "emailed" : "shown on dashboards"}).`;
    await logRun({ task: "breaking alert", story: title, recipients: a.recipients, mode: a.mode });
  }
  redirect(`/admin?m=${encodeURIComponent(note)}`);
}

export async function adminDeleteStory(fd) {
  await guard();
  const id = str(fd, "id", 40), d = str(fd, "day", 10);
  await saveStoriesFor(d, (await getStoriesFor(d)).filter((s) => s.id !== id));
  redirect("/admin?m=Story%20removed");
}
