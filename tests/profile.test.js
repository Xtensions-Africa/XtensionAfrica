import { describe, it, expect, afterAll, beforeAll, beforeEach } from "vitest";
import { query, closePool, makeAccount, makeUser, makeService, futureDay, setHours, slotAt } from "./helpers.js";
import { loadScope } from "../lib/portal/policy.js";
import { submitVerification, reviewVerification, verificationQueue, latestVerification } from "../lib/portal/verification.js";
import { signDownloadUrl, resolveDownload, readBytes } from "../lib/portal/files.js";
import { bookForClient } from "../lib/portal/bookings.js";
import { getProfile, updateProfile, setConsent, setPassword } from "../lib/portal/profile.js";
import { linkLegacySubscriber } from "../lib/portal/legacy.js";
import { loginWithPassword, signUp } from "../lib/portal/auth.js";
import { hashPassword } from "../lib/portal/passwords.js";

afterAll(closePool);
const png = { bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), contentType: "image/png" };
let svc;
beforeAll(async () => { svc = await makeService({ price_p: 45000, student_price_p: 35000 }); });
beforeEach(() => setHours());

describe("student verification", () => {
  it("unverified -> standard price; after approval -> student price on the next booking", async () => {
    const { account, owner } = await makeAccount({ type: "student" });
    const s = await loadScope(owner.id);
    const b1 = await bookForClient(s, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "09:00") });
    expect(b1.price_p).toBe(45000);

    const v = await submitVerification(s, account.id, { universityEmail: "Ama@st.ug.edu.gh", upload: png });
    expect(v).toMatchObject({ status: "pending", university_email: "ama@st.ug.edu.gh" });
    expect(v.file_id).toBeTruthy();
    const staff = await loadScope((await makeUser({ staff_role: "accounts" })).id);
    expect((await verificationQueue(staff)).map((q) => q.id)).toContain(v.id);
    await reviewVerification(staff, v.id, { approve: true });

    expect((await query("SELECT student_verified_at FROM accounts WHERE id=$1", [account.id])).rows[0].student_verified_at).not.toBeNull();
    const b2 = await bookForClient(s, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "09:00") });
    expect(b2).toMatchObject({ price_p: 35000, price_basis: "student" });
    expect(b1.price_p).toBe(45000);   // earlier bookings keep the price they were charged
  });

  it("rejection needs a reason and leaves the standard price; a student can resubmit", async () => {
    const { account, owner } = await makeAccount({ type: "student" });
    const s = await loadScope(owner.id);
    const staff = await loadScope((await makeUser({ staff_role: "admin" })).id);
    const v = await submitVerification(s, account.id, { universityEmail: "a@st.ug.edu.gh" });
    await expect(reviewVerification(staff, v.id, { approve: false })).rejects.toMatchObject({ status: 400 });
    await reviewVerification(staff, v.id, { approve: false, note: "ID photo is blurry" });
    expect(await latestVerification(s, account.id)).toMatchObject({ status: "rejected", note: "ID photo is blurry" });
    expect((await query("SELECT student_verified_at FROM accounts WHERE id=$1", [account.id])).rows[0].student_verified_at).toBeNull();
    await expect(reviewVerification(staff, v.id, { approve: true })).rejects.toMatchObject({ status: 409 });   // already reviewed
    await expect(submitVerification(s, account.id, { universityEmail: "a@st.ug.edu.gh" })).resolves.toBeTruthy();
  });

  it("guards: students only, one pending at a time, valid input, staff roles only", async () => {
    const ind = await makeAccount({ type: "individual" });
    await expect(submitVerification(await loadScope(ind.owner.id), ind.account.id, { universityEmail: "a@b.co" })).rejects.toMatchObject({ status: 400 });
    const { account, owner } = await makeAccount({ type: "student" });
    const s = await loadScope(owner.id);
    await expect(submitVerification(s, account.id, {})).rejects.toMatchObject({ status: 400 });
    await expect(submitVerification(s, account.id, { universityEmail: "nope" })).rejects.toMatchObject({ status: 400 });
    await expect(submitVerification(s, account.id, { upload: { bytes: Buffer.from("x"), contentType: "text/html" } })).rejects.toMatchObject({ status: 400 });
    const v = await submitVerification(s, account.id, { universityEmail: "a@st.ug.edu.gh" });
    await expect(submitVerification(s, account.id, { universityEmail: "a@st.ug.edu.gh" })).rejects.toMatchObject({ status: 409 });
    const other = await makeAccount({ type: "student" });
    await expect(submitVerification(await loadScope(other.owner.id), account.id, { universityEmail: "a@b.co" })).rejects.toMatchObject({ status: 404 });
    for (const role of ["producer", "assistant"]) {
      await expect(reviewVerification(await loadScope((await makeUser({ staff_role: role })).id), v.id, { approve: true })).rejects.toMatchObject({ status: 403 });
    }
    await expect(verificationQueue(s)).rejects.toMatchObject({ status: 403 });
  });
});

describe("file downloads", () => {
  async function setup() {
    const { account, owner } = await makeAccount({ type: "student" });
    const s = await loadScope(owner.id);
    const v = await submitVerification(s, account.id, { upload: png });
    return { owner, s, fileId: v.file_id };
  }
  it("stores bytes and serves them through a signed, user-bound, expiring link", async () => {
    const { owner, s, fileId } = await setup();
    const url = new URL(await signDownloadUrl(s, fileId));
    const q = Object.fromEntries(url.searchParams);
    const f = await resolveDownload({ id: fileId, ...q }, owner.id);
    expect((await readBytes(f.storage_key)).equals(png.bytes)).toBe(true);
  });
  it("won't sign for another account's file", async () => {
    const { fileId } = await setup();
    const stranger = await makeAccount();
    await expect(signDownloadUrl(await loadScope(stranger.owner.id), fileId)).rejects.toMatchObject({ status: 404 });
  });
  it("rejects tampered, expired, other-user and signed-out use", async () => {
    const { owner, s, fileId } = await setup();
    const q = Object.fromEntries(new URL(await signDownloadUrl(s, fileId)).searchParams);
    await expect(resolveDownload({ id: fileId, ...q, sig: q.sig.slice(0, -2) + "xx" }, owner.id)).rejects.toMatchObject({ status: 403 });
    await expect(resolveDownload({ id: fileId, ...q, exp: String(Number(q.exp) + 1) }, owner.id)).rejects.toMatchObject({ status: 403 });
    await expect(resolveDownload({ id: fileId, ...q }, owner.id, Date.now() + 16 * 60000)).rejects.toMatchObject({ status: 403 });
    await expect(resolveDownload({ id: fileId, ...q }, (await makeUser()).id)).rejects.toMatchObject({ status: 403 });
    await expect(resolveDownload({ id: fileId, ...q }, null)).rejects.toMatchObject({ status: 401 });
  });
  it("staff can sign any file; links expire after 15 minutes", async () => {
    const { s, fileId } = await setup();
    const staff = await loadScope((await makeUser({ staff_role: "accounts" })).id);
    const q = Object.fromEntries(new URL(await signDownloadUrl(staff, fileId)).searchParams);
    expect(Number(q.exp) - Date.now()).toBeLessThanOrEqual(15 * 60000);
    expect(Number(q.exp) - Date.now()).toBeGreaterThan(14 * 60000);
    expect(s).toBeTruthy();
  });
});

describe("profile and consent", () => {
  it("updates details, validates SMS needs a phone", async () => {
    const { owner } = await makeAccount();
    await updateProfile(owner.id, { name: "Ama M", phone: "0240000000", notifyChannel: "sms" });
    expect(await getProfile(owner.id)).toMatchObject({ name: "Ama M", phone: "0240000000", notify_channel: "sms" });
    await expect(updateProfile(owner.id, { name: "Ama", phone: "", notifyChannel: "sms" })).rejects.toMatchObject({ status: 400 });
  });
  it("consent can be granted and withdrawn, and history is kept", async () => {
    const { user } = await signUp({ name: "C", email: `c${Date.now()}@example.test`, password: "longenough1", kind: "creator" });
    await setConsent(user.id, "marketing", true);
    expect((await getProfile(user.id)).consents.marketing.granted).toBe(true);
    await setConsent(user.id, "marketing", false);
    expect((await getProfile(user.id)).consents.marketing.granted).toBe(false);
    await setConsent(user.id, "marketing", true);
    expect((await getProfile(user.id)).consents.marketing.granted).toBe(true);
    expect((await query("SELECT 1 FROM consents WHERE user_id=$1 AND purpose='marketing'", [user.id])).rowCount).toBe(2);
    expect((await query("SELECT 1 FROM audit_log WHERE entity_id=$1 AND action='consent_withdrawn'", [user.id])).rowCount).toBe(1);
    await expect(setConsent(user.id, "everything", true)).rejects.toMatchObject({ status: 400 });
  });
  it("password: a guest with none can set one; changing needs the current one", async () => {
    const { owner } = await makeAccount();
    await setPassword(owner.id, { next: "first password" });
    await expect(setPassword(owner.id, { current: "wrong", next: "second password" })).rejects.toMatchObject({ status: 401 });
    await setPassword(owner.id, { current: "first password", next: "second password" });
    await expect(loginWithPassword(owner.email, "second password")).resolves.toBeTruthy();
    await expect(setPassword(owner.id, { current: "second password", next: "short" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("legacy Media Network bridge", () => {
  const sub = (over = {}) => ({ key: "k" + Math.random().toString(36).slice(2, 10), email: `j${Date.now()}${Math.random().toString(36).slice(2, 6)}@news.test`,
    name: "Kwame Journo", status: "active", phone: "0200000000", passwordHash: hashPassword("legacy-pass-1"),
    prefs: { countries: ["GH"], beats: ["ALL"] }, consent: { at: "2026-11-05T10:00:00.000Z" }, ...over });

  it("creates a portal user with the media_network service, keeping the password hash", async () => {
    const s = sub();
    const r = await linkLegacySubscriber(s);
    expect(r.created).toBe(true);
    const scope = await loadScope(r.userId);
    expect([...scope.memberships[0].services]).toEqual(["media_network"]);
    await expect(loginWithPassword(s.email, "legacy-pass-1")).resolves.toBeTruthy();   // old password still works
    const mp = (await query("SELECT legacy_key,prefs FROM media_profiles WHERE user_id=$1", [r.userId])).rows[0];
    expect(mp).toMatchObject({ legacy_key: s.key, prefs: { countries: ["GH"] } });
    expect((await query("SELECT granted_at FROM consents WHERE user_id=$1 AND purpose='service'", [r.userId])).rows[0].granted_at.toISOString()).toBe("2026-11-05T10:00:00.000Z");
  });
  it("is idempotent", async () => {
    const s = sub();
    const a = await linkLegacySubscriber(s), b = await linkLegacySubscriber(s);
    expect(b).toMatchObject({ userId: a.userId, accountId: a.accountId, created: false });
    expect((await query("SELECT 1 FROM users WHERE email=$1", [s.email])).rowCount).toBe(1);
    expect((await query("SELECT 1 FROM account_members WHERE user_id=$1", [a.userId])).rowCount).toBe(1);
  });
  it("adds the service to an existing portal user instead of making a duplicate (student who is also a journalist)", async () => {
    const { user, account } = await signUp({ name: "Efua", email: `efua${Date.now()}@st.test`, password: "my-portal-pass", kind: "student" });
    const r = await linkLegacySubscriber(sub({ email: user.email, key: "kk" + Date.now(), passwordHash: hashPassword("legacy-other") }));
    expect(r).toMatchObject({ userId: user.id, accountId: account.id, created: false });
    expect([...(await loadScope(user.id)).memberships[0].services].sort()).toEqual(["media_network", "studio"]);
    await expect(loginWithPassword(user.email, "my-portal-pass")).resolves.toBeTruthy();   // portal password wins
    await expect(loginWithPassword(user.email, "legacy-other")).rejects.toMatchObject({ status: 401 });
  });
  it("re-enables the service if it had been switched off", async () => {
    const s = sub();
    const r = await linkLegacySubscriber(s);
    await query("INSERT INTO account_services(account_id,service) VALUES ($1,'studio')", [r.accountId]);
    await query("UPDATE account_services SET disabled_at=now() WHERE account_id=$1 AND service='media_network'", [r.accountId]);
    await linkLegacySubscriber(s);
    expect([...(await loadScope(r.userId)).memberships[0].services].sort()).toEqual(["media_network", "studio"]);
  });
});

import { payForBooking } from "../lib/portal/checkout.js";
import { attachRunSheet } from "../lib/portal/runsheet.js";
import { amountDue, listPayments } from "../lib/portal/data.js";
import { setPaystackClient } from "../lib/portal/paystack.js";
import { setMailTransport } from "../lib/portal/mail.js";
import { handleWebhook } from "../lib/portal/payments.js";
import crypto from "node:crypto";

describe("pay for a booking, run sheets, amounts", () => {
  beforeEach(() => {
    setMailTransport(async () => {});
    setPaystackClient({ initialize: async ({ reference }) => ({ authorizationUrl: `https://pay.test/${reference}`, reference }) });
  });
  const deliver = (ref, amt) => { const b = JSON.stringify({ event: "charge.success", data: { reference: ref, amount: amt, currency: "GHS", status: "success" } });
    return handleWebhook(b, crypto.createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(b).digest("hex")); };

  it("issues one invoice and reuses it on retry; paying confirms and clears the amount due", async () => {
    const { account, owner } = await makeAccount();
    const s = await loadScope(owner.id);
    const b = await bookForClient(s, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") });
    const first = await payForBooking(s, b.id, { channel: "momo" });
    const second = await payForBooking(s, b.id, { channel: "card" });
    expect(second.invoiceId).toBe(first.invoiceId);
    expect((await query("SELECT 1 FROM invoices WHERE account_id=$1", [account.id])).rowCount).toBe(1);
    expect(await amountDue(s)).toBe(45000);
    const pay = (await query("SELECT * FROM payments WHERE reference=$1", [second.reference])).rows[0];
    await deliver(second.reference, pay.amount_p);
    expect((await query("SELECT status FROM bookings WHERE id=$1", [b.id])).rows[0].status).toBe("confirmed");
    expect(await amountDue(s)).toBe(0);
    expect((await listPayments(s)).map((p) => p.amount_p)).toEqual([45000]);
    await expect(payForBooking(s, b.id, { channel: "momo" })).rejects.toMatchObject({ status: 409 });
  });
  it("is scoped: strangers 404, staff refused, no-billing members 403", async () => {
    const owner = await makeUser(), nb = await makeUser();
    const { account } = await makeAccount({ type: "organisation", owner, members: [{ user: nb, can_see_billing: false }] });
    const b = await bookForClient(await loadScope(owner.id), account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") });
    await expect(payForBooking(await loadScope((await makeAccount()).owner.id), b.id, { channel: "momo" })).rejects.toMatchObject({ status: 404 });
    await expect(payForBooking(await loadScope((await makeUser({ staff_role: "admin" })).id), b.id, { channel: "momo" })).rejects.toMatchObject({ status: 403 });
    await expect(payForBooking(await loadScope(nb.id), b.id, { channel: "momo" })).rejects.toMatchObject({ status: 403 });
    expect(await amountDue(await loadScope(nb.id))).toBe(0);   // can't see what is owed
  });
  it("attaches a run sheet to an upcoming booking only, and only in scope", async () => {
    const { account, owner } = await makeAccount();
    const s = await loadScope(owner.id);
    const b = await bookForClient(s, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") });
    const f = await attachRunSheet(s, b.id, { bytes: Buffer.from("%PDF-1.4 x"), contentType: "application/pdf" });
    expect((await query("SELECT run_sheet_file_id FROM bookings WHERE id=$1", [b.id])).rows[0].run_sheet_file_id).toBe(f.id);
    await expect(attachRunSheet(await loadScope((await makeAccount()).owner.id), b.id, { bytes: Buffer.from("x"), contentType: "application/pdf" })).rejects.toMatchObject({ status: 404 });
    await query("UPDATE bookings SET status='cancelled' WHERE id=$1", [b.id]);
    await expect(attachRunSheet(s, b.id, { bytes: Buffer.from("x"), contentType: "application/pdf" })).rejects.toMatchObject({ status: 409 });
  });
});
