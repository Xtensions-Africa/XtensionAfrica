import { describe, it, expect, afterAll } from "vitest";
import { query, closePool, makeUser, makeAccount, makeService } from "./helpers.js";
import { tx as realTx } from "../lib/portal/db.js";

afterAll(closePool);

const at = (h, m = 0) => new Date(Date.UTC(2027, 0, 14, h, m));

async function book(accountId, serviceId, start, end, status = "confirmed") {
  return query(
    `INSERT INTO bookings(account_id,service_id,starts_at,ends_at,status,format,price_p)
     VALUES ($1,$2,$3,$4,$5,'audio',45000) RETURNING id`,
    [accountId, serviceId, start, end, status]
  );
}

describe("bookings overlap constraint", () => {
  it("rejects an overlapping live booking", async () => {
    const { account } = await makeAccount();
    const svc = await makeService();
    await book(account.id, svc.id, at(10), at(11));
    await expect(book(account.id, svc.id, at(10, 30), at(11, 30))).rejects.toMatchObject({ code: "23P01" });
  });

  it("allows back-to-back bookings", async () => {
    const { account } = await makeAccount();
    const svc = await makeService();
    await book(account.id, svc.id, at(12), at(13));
    await expect(book(account.id, svc.id, at(13), at(14))).resolves.toBeTruthy();
  });

  it("frees the slot once a booking is cancelled", async () => {
    const { account } = await makeAccount();
    const svc = await makeService();
    const { rows } = await book(account.id, svc.id, at(15), at(16));
    await query("UPDATE bookings SET status='cancelled' WHERE id=$1", [rows[0].id]);
    await expect(book(account.id, svc.id, at(15), at(16))).resolves.toBeTruthy();
  });
});

describe("episodes", () => {
  it("cannot be delivered without approved_by", async () => {
    const { account, owner } = await makeAccount();
    const svc = await makeService();
    const { rows } = await book(account.id, svc.id, at(17), at(18), "completed");
    const ep = await query(
      "INSERT INTO episodes(booking_id,account_id,title) VALUES ($1,$2,'Ep 1') RETURNING id",
      [rows[0].id, account.id]
    );
    await expect(query("UPDATE episodes SET status='delivered' WHERE id=$1", [ep.rows[0].id]))
      .rejects.toMatchObject({ code: "23514" });
    await expect(query("UPDATE episodes SET status='delivered', approved_by=$2, approved_at=now() WHERE id=$1",
      [ep.rows[0].id, owner.id])).resolves.toBeTruthy();
  });
});

describe("account services", () => {
  it("refuses to disable the last active service", async () => {
    const { account } = await makeAccount({ services: ["studio"] });
    await expect(query("UPDATE account_services SET disabled_at=now() WHERE account_id=$1", [account.id]))
      .rejects.toMatchObject({ code: "23514" });
  });

  it("allows disabling one when another stays active", async () => {
    const { account } = await makeAccount({ services: ["studio", "media_network"] });
    await expect(query("UPDATE account_services SET disabled_at=now() WHERE account_id=$1 AND service='studio'", [account.id]))
      .resolves.toBeTruthy();
  });

  it("allows swapping services inside one transaction", async () => {
    const { account } = await makeAccount({ services: ["studio"] });
    await realTx(async (c) => {
      await c.query("UPDATE account_services SET disabled_at=now() WHERE account_id=$1", [account.id]);
      await c.query("INSERT INTO account_services(account_id,service) VALUES ($1,'media_network')", [account.id]);
    });
    const { rows } = await query("SELECT service FROM account_services WHERE account_id=$1 AND disabled_at IS NULL", [account.id]);
    expect(rows.map((r) => r.service)).toEqual(["media_network"]);
  });
});

describe("invoice numbers", () => {
  it("are sequential and formatted", async () => {
    const a = (await query("SELECT next_invoice_number() n")).rows[0].n;
    const b = (await query("SELECT next_invoice_number() n")).rows[0].n;
    expect(a).toMatch(/^XA-\d{4}-\d{4}$/);
    expect(Number(b.slice(-4))).toBe(Number(a.slice(-4)) + 1);
  });
});
