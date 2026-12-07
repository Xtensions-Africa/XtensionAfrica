// Server-only glue between the portal (Postgres) and the legacy Media Network store (Blob subscribers).
import "server-only";
import { keyFor, getSubscriber, saveSubscriber } from "./store";
import { linkLegacySubscriber } from "./portal/legacy";
import { query } from "./portal/db";

export const portalEnabled = () => !!process.env.DATABASE_URL;

/** Legacy subscriber for this email, linked into the portal. Returns { sub, userId } or null. */
export async function linkByEmail(email) {
  const sub = await getSubscriber(keyFor(email));
  if (!sub || sub.status === "deleted") return null;
  const r = await linkLegacySubscriber(sub);
  return { sub, userId: r.userId };
}

/**
 * A portal user has the media_network service: make sure a legacy subscriber exists so they get the digest.
 * Creates one with default preferences if missing (password hash copied so the old login also works).
 */
export async function ensureLegacySubscriber(userId) {
  const u = (await query("SELECT id,name,email,phone,password_hash FROM users WHERE id=$1", [userId])).rows[0];
  if (!u) return null;
  const key = keyFor(u.email);
  let sub = await getSubscriber(key);
  if (sub && sub.status !== "deleted") return sub;
  const now = new Date().toISOString();
  sub = {
    key, email: u.email, name: u.name, status: "active", createdAt: now, phone: u.phone || "", passwordHash: u.password_hash,
    organisation: "", affiliation: "", role: "", medium: "", country: "",
    consent: { at: now, version: "portal-2026-12", text: "Joined the Media Network from the Xtensions portal. I can unsubscribe or delete my data at any time." },
    prefs: { countries: ["ALL"], panAfrican: true, beats: ["ALL"], types: ["breaking", "news", "release", "events", "opportunities"], frequency: "daily", breakingAlerts: true, format: "full", language: "en" },
  };
  await saveSubscriber(sub);
  await query("UPDATE media_profiles SET legacy_key=$2 WHERE user_id=$1 AND legacy_key IS NULL", [userId, key]);
  return sub;
}
