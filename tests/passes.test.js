import crypto from "node:crypto";
import { describe, it, expect, afterAll, beforeAll, beforeEach } from "vitest";
import { query, closePool, makeAccount, makeService, makeUser, futureDay, setHours, slotAt } from "./helpers.js";
import { loadScope } from "../lib/portal/policy.js";
import { handleWebhook } from "../lib/portal/payments.js";
import { purchasePass } from "../lib/portal/checkout.js";
import { bookWithPass, passSummary } from "../lib/portal/passes.js";
import { bookForClient } from "../lib/portal/bookings.js";
import { getInvoiceDetail } from "../lib/portal/data.js";
import { buildReceiptPdf } from "../lib/portal/receipt.js";
import { setPaystackClient } from "../lib/portal/paystack.js";
import { setMailTransport } from "../lib/portal/mail.js";

afterAll(closePool);
const SECRET = process.env.PAYSTACK_SECRET_KEY;
const deliver = (ref, amt) => { const b = JSON.stringify({ event: "charge.success", data: { reference: ref, amount: amt, currency: "GHS", status: "success" } });
  return handleWebhook(b, crypto.createHmac("sha512", SECRET).update(b).digest("hex")); };

let svc;
beforeAll(async () => { svc = await makeService({ price_p: 45000, student_price_p: 35000 }); });
beforeEach(async () => {
  await setHours();
  setMailTransport(async () => {});
  setPaystackClient({ initialize: async ({ reference }) => ({ authorizationUrl: `https://pay.test/${reference}`, reference }) });
});

async function buyPass(owner, account) {
  const scope = await loadScope(owner.id);
  const out = await purchasePass(scope, account.id, { channel: "momo" });
  const pay = (await query("SELECT * FROM payments WHERE reference=$1", [out.reference])).rows[0];
  return { scope, out, pay };
}
const credits = async (accountId) => (await passSummary([accountId]))[0]?.credits_left ?? 0;

describe("buying a Creator Pass", () => {
  it("creates no pass until paid, then exactly one with the configured credits and expiry", async () => {
    const { account, owner } = await makeAccount();
    const { out, pay } = await buyPass(owner, account);
    expect(pay.amount_p).toBe(150000);
    expect(await credits(account.id)).toBe(0);
    await deliver(out.reference, pay.amount_p);
    await deliver(out.reference, pay.amount_p);       // replay
    const passes = (await query("SELECT * FROM creator_passes WHERE account_id=$1", [account.id])).rows;
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ credits_total: 5, credits_used: 0, invoice_id: out.invoiceId });
    expect(new Date(passes[0].expires_at) - Date.now()).toBeGreaterThan(179 * 86400000);
    expect(await credits(account.id)).toBe(5);
  });

  it("needs the studio service and billing permission", async () => {
    const owner = await makeUser(), member = await makeUser();
    const { account } = await makeAccount({ type: "organisation", owner, members: [{ user: member, can_see_billing: false }] });
    await expect(purchasePass(await loadScope(member.id), account.id, { channel: "momo" })).rejects.toMatchObject({ status: 403 });
    const mn = await makeAccount({ services: ["media_network"] });
    await expect(purchasePass(await loadScope(mn.owner.id), mn.account.id, { channel: "momo" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("using a credit", () => {
  async function accountWithPass() {
    const { account, owner } = await makeAccount();
    const { out, pay } = await buyPass(owner, account);
    await deliver(out.reference, pay.amount_p);
    return { account, owner, scope: await loadScope(owner.id) };
  }

  it("confirms the booking with no payment and uses one credit atomically", async () => {
    const { account, scope } = await accountWithPass();
    const b = await bookWithPass(scope, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") });
    expect(b).toMatchObject({ status: "confirmed", price_p: 0, price_basis: "pass", deposit_p: 0 });
    expect(b.pass_id).toBeTruthy();
    expect(await credits(account.id)).toBe(4);
    expect((await query("SELECT 1 FROM invoices WHERE account_id=$1 AND kind IN ('booking','deposit')", [account.id])).rowCount).toBe(0);
  });

  it("a taken slot leaves the credit untouched", async () => {
    const { account, scope } = await accountWithPass();
    const day = futureDay(2);
    const other = await makeAccount();
    await bookForClient(await loadScope(other.owner.id), other.account.id, { serviceId: svc.id, startsAt: slotAt(day, "11:00") });
    await expect(bookWithPass(scope, account.id, { serviceId: svc.id, startsAt: slotAt(day, "11:00") })).rejects.toMatchObject({ status: 409 });
    expect(await credits(account.id)).toBe(5);
  });

  it("with one credit left, two simultaneous bookings: exactly one succeeds", async () => {
    const { account, scope } = await accountWithPass();
    await query("UPDATE creator_passes SET credits_used = credits_total - 1 WHERE account_id=$1", [account.id]);
    const day = futureDay(2);
    const res = await Promise.allSettled([
      bookWithPass(scope, account.id, { serviceId: svc.id, startsAt: slotAt(day, "09:00") }),
      bookWithPass(scope, account.id, { serviceId: svc.id, startsAt: slotAt(day, "13:00") }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.find((r) => r.status === "rejected").reason.status).toBe(409);
    expect(await credits(account.id)).toBe(0);
    expect((await query("SELECT credits_used,credits_total FROM creator_passes WHERE account_id=$1", [account.id])).rows[0]).toEqual({ credits_used: 5, credits_total: 5 });
  });

  it("refuses with no pass, an expired pass, or a stranger's account", async () => {
    const none = await makeAccount();
    await expect(bookWithPass(await loadScope(none.owner.id), none.account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") })).rejects.toMatchObject({ status: 409 });
    const { account, scope } = await accountWithPass();
    await query("UPDATE creator_passes SET expires_at = now() - interval '1 day' WHERE account_id=$1", [account.id]);
    await expect(bookWithPass(scope, account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") })).rejects.toMatchObject({ status: 409 });
    expect(await credits(account.id)).toBe(0);
    await expect(bookWithPass(await loadScope(none.owner.id), account.id, { serviceId: svc.id, startsAt: slotAt(futureDay(2), "10:00") })).rejects.toMatchObject({ status: 404 });
  });

  it("can't push credits_used past the total at the database level", async () => {
    const { account } = await accountWithPass();
    await expect(query("UPDATE creator_passes SET credits_used = credits_total + 1 WHERE account_id=$1", [account.id])).rejects.toMatchObject({ code: "23514" });
  });
});

describe("receipt PDF", () => {
  it("renders a valid PDF with the invoice details, and respects billing scope", async () => {
    const { account, owner } = await makeAccount();
    const { out, pay } = await buyPass(owner, account);
    await deliver(out.reference, pay.amount_p);
    const scope = await loadScope(owner.id);
    const pdf = buildReceiptPdf(await getInvoiceDetail(scope, out.invoiceId));
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("RECEIPT");
    expect(text).toContain("Creator Pass");
    expect(text).toContain("GHS 1,500.00");
    expect(text).toContain(out.reference);
    // xref offset of the first object points at "1 0 obj"
    const xrefPos = Number(/startxref\n(\d+)/.exec(text)[1]);
    expect(text.slice(xrefPos, xrefPos + 4)).toBe("xref");
    const firstOff = Number(/0000000000 65535 f \n(\d{10})/.exec(text)[1]);
    expect(text.slice(firstOff, firstOff + 7)).toBe("1 0 obj");
    const stranger = await makeAccount();
    await expect(getInvoiceDetail(await loadScope(stranger.owner.id), out.invoiceId)).rejects.toMatchObject({ status: 404 });
  });
  it("labels unpaid invoices as INVOICE and escapes odd characters", async () => {
    const { account, owner } = await makeAccount();
    const { out } = await buyPass(owner, account);
    const d = await getInvoiceDetail(await loadScope(owner.id), out.invoiceId);
    d.lines[0].description = "Weird (name) \\ ₵ test";
    const text = buildReceiptPdf(d).toString("latin1");
    expect(text).toContain("INVOICE");
    expect(text).toContain("Weird \\(name\\) \\\\ ? test");
  });
});
