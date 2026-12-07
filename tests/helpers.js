import { query, closePool } from "../lib/portal/db.js";

export { query, closePool };

let n = 0;
const uniq = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

export async function makeUser(over = {}) {
  const u = uniq();
  const { rows } = await query(
    "INSERT INTO users(name,email,staff_role) VALUES ($1,$2,$3) RETURNING *",
    [over.name || `User ${u}`, over.email || `${u}@example.test`, over.staff_role || null]
  );
  return rows[0];
}

export async function makeAccount({ type = "individual", services = ["studio"], owner, verified = false, members = [] } = {}) {
  const { rows } = await query(
    "INSERT INTO accounts(type,name,student_verified_at) VALUES ($1,$2,$3) RETURNING *",
    [type, `Acct ${uniq()}`, verified ? new Date() : null]
  );
  const acc = rows[0];
  for (const s of services) await query("INSERT INTO account_services(account_id,service) VALUES ($1,$2)", [acc.id, s]);
  const o = owner || (await makeUser());
  await query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'owner',true)", [acc.id, o.id]);
  for (const m of members) {
    await query("INSERT INTO account_members(account_id,user_id,role,can_see_billing) VALUES ($1,$2,'member',$3)",
      [acc.id, m.user.id, !!m.can_see_billing]);
  }
  return { account: acc, owner: o };
}

export async function makeService(over = {}) {
  const { rows } = await query(
    "INSERT INTO services(name,format,duration_min,price_p,student_price_p) VALUES ($1,$2,$3,$4,$5) RETURNING *",
    [over.name || "Test session", over.format || "audio", over.duration_min || 60, over.price_p ?? 45000, over.student_price_p ?? 35000]
  );
  return rows[0];
}
