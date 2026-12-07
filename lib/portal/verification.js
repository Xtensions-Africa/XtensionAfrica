// Student verification: a student submits a university email and/or a student ID upload;
// accounts staff approve or reject. Approval sets accounts.student_verified_at (unlocks the student price).
import { query, tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict, notFound } from "./errors.js";
import { requireMember, requireStaff } from "./policy.js";
import { saveUpload } from "./files.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function submitVerification(scope, accountId, { universityEmail, upload }) {
  const m = requireMember(scope, accountId);
  if (m.type !== "student") throw badRequest("Only student accounts need verification");
  const email = universityEmail ? String(universityEmail).trim().toLowerCase() : null;
  if (email && !EMAIL_RE.test(email)) throw badRequest("Enter a valid university email");
  if (!email && !upload) throw badRequest("Add your university email or upload your student ID");
  return tx(async (db) => {
    const acc = (await db.query("SELECT student_verified_at FROM accounts WHERE id=$1 FOR UPDATE", [accountId])).rows[0];
    if (acc.student_verified_at) throw conflict("You're already verified");
    const pending = await db.query("SELECT 1 FROM student_verifications WHERE account_id=$1 AND status='pending'", [accountId]);
    if (pending.rowCount) throw conflict("Your verification is already waiting for review");
    let fileId = null;
    if (upload) fileId = (await saveUpload(db, { accountId, kind: "student_id", bytes: upload.bytes, contentType: upload.contentType, uploadedBy: scope.user.id })).id;
    const v = (await db.query(
      "INSERT INTO student_verifications(account_id,submitted_by,university_email,file_id) VALUES ($1,$2,$3,$4) RETURNING *",
      [accountId, scope.user.id, email, fileId])).rows[0];
    await audit(db, scope.user.id, "verification_submitted", "student_verification", v.id, { account_id: accountId });
    return v;
  });
}

export async function latestVerification(scope, accountId) {
  requireMember(scope, accountId);
  return (await query("SELECT id,status,note,created_at,reviewed_at FROM student_verifications WHERE account_id=$1 ORDER BY created_at DESC LIMIT 1", [accountId])).rows[0] || null;
}

/** Staff queue: pending first. */
export async function verificationQueue(scope, { status = "pending" } = {}) {
  requireStaff(scope, "admin", "accounts");
  return (await query(
    `SELECT v.*, a.name AS account_name, u.name AS submitted_by_name, u.email AS submitted_by_email
     FROM student_verifications v JOIN accounts a ON a.id=v.account_id JOIN users u ON u.id=v.submitted_by
     WHERE v.status=$1 ORDER BY v.created_at`, [status])).rows;
}

export async function reviewVerification(scope, verificationId, { approve, note }) {
  requireStaff(scope, "admin", "accounts");
  if (!approve && !String(note || "").trim()) throw badRequest("Say why it was rejected so the student can fix it");
  return tx(async (db) => {
    const v = (await db.query("SELECT * FROM student_verifications WHERE id=$1 FOR UPDATE", [verificationId])).rows[0];
    if (!v) throw notFound();
    if (v.status !== "pending") throw conflict("That request has already been reviewed");
    await db.query("UPDATE student_verifications SET status=$2, reviewed_by=$3, reviewed_at=now(), note=$4 WHERE id=$1",
      [v.id, approve ? "approved" : "rejected", scope.user.id, note || null]);
    if (approve) await db.query("UPDATE accounts SET student_verified_at = now() WHERE id=$1 AND student_verified_at IS NULL", [v.account_id]);
    await audit(db, scope.user.id, approve ? "verification_approved" : "verification_rejected", "student_verification", v.id, { account_id: v.account_id });
    return { id: v.id, status: approve ? "approved" : "rejected" };
  });
}
