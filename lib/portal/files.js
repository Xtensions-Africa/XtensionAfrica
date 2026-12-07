// File storage + expiring, user-bound download links. Access is checked when a link is signed
// (via data.getFile, which is account-scoped) and again when it is used (signature, expiry, same user).
import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { query } from "./db.js";
import { badRequest, forbidden, unauthorized } from "./errors.js";
import { getFile } from "./data.js";
import { siteUrl } from "./mail.js";

const useBlob = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const LOCAL = path.join(process.cwd(), ".data", "portal-files");
const TTL_MS = 15 * 60 * 1000;
const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };
const secret = () => process.env.SESSION_SECRET || "dev-only-secret-change-me";
const mac = (s) => crypto.createHmac("sha256", secret()).update(s).digest("base64url");

async function putBytes(key, buf, contentType) {
  if (useBlob) {
    const { put } = await import("@vercel/blob");
    await put(key, buf, { access: "private", addRandomSuffix: false, allowOverwrite: false, contentType });
    return;
  }
  const f = path.join(LOCAL, key);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, buf);
}

export async function readBytes(key) {
  if (useBlob) {
    const { get } = await import("@vercel/blob");
    const r = await get(key, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return Buffer.from(await new Response(r.stream).arrayBuffer());
  }
  try { return await fs.readFile(path.join(LOCAL, key)); } catch { return null; }
}

/** Store an upload and create its files row. The caller has already authorised the account. */
export async function saveUpload(db, { accountId, kind, bytes, contentType, uploadedBy, episodeId = null }) {
  const ext = ALLOWED[contentType];
  if (!ext) throw badRequest("Please upload a JPG, PNG or PDF");
  if (!bytes?.length) throw badRequest("That file is empty");
  if (bytes.length > MAX_BYTES) throw badRequest("Files must be under 8 MB");
  const key = `accounts/${accountId}/${kind}/${crypto.randomUUID()}.${ext}`;
  await putBytes(key, bytes, contentType);
  const r = await db.query(
    "INSERT INTO files(account_id,episode_id,kind,storage_key,bytes,uploaded_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
    [accountId, episodeId, kind, key, bytes.length, uploadedBy]);
  return r.rows[0];
}

/** Signed link for one user, valid 15 minutes. Throws 404 if the user can't access the file. */
export async function signDownloadUrl(scope, fileId, now = Date.now()) {
  const f = await getFile(scope, fileId);
  const exp = now + TTL_MS;
  const sig = mac(`${f.id}.${exp}.${scope.user.id}`);
  return `${siteUrl()}/api/portal/files/${f.id}?exp=${exp}&u=${scope.user.id}&sig=${sig}`;
}

/** Validate a link for the signed-in user. Returns the file row. */
export async function resolveDownload({ id, exp, u, sig }, sessionUserId, now = Date.now()) {
  const good = mac(`${id}.${exp}.${u}`);
  const a = Buffer.from(good), b = Buffer.from(String(sig || ""));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw forbidden("Invalid link");
  if (!(Number(exp) > now)) throw forbidden("This link has expired");
  if (!sessionUserId) throw unauthorized();
  if (sessionUserId !== u) throw forbidden("This link was issued to someone else");
  const f = (await query("SELECT * FROM files WHERE id=$1", [id])).rows[0];
  if (!f) throw forbidden("Invalid link");
  return f;
}
