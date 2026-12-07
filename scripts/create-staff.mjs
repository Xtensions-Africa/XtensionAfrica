// Create or promote a staff user and print a one-time sign-in link.
//   DATABASE_URL=... SITE_URL=https://xtensions.live node scripts/create-staff.mjs "Full Name" email@x.com admin|accounts|producer|assistant
import { query, closePool } from "../lib/portal/db.js";
import { issueToken } from "../lib/portal/auth.js";

const [name, email, role] = process.argv.slice(2);
if (!name || !email || !["admin", "accounts", "producer", "assistant"].includes(role)) {
  console.error('usage: node scripts/create-staff.mjs "Full Name" email@example.com admin|accounts|producer|assistant'); process.exit(1);
}
const r = await query(
  `INSERT INTO users(name,email,staff_role,email_verified_at) VALUES ($1,$2,$3,now())
   ON CONFLICT (email) DO UPDATE SET staff_role=EXCLUDED.staff_role RETURNING id`, [name, email.toLowerCase(), role]);
const token = await issueToken(r.rows[0].id, "magic");
console.log(`${role} ready: ${email}\nSign-in link (valid 30 min, one use):\n${(process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "")}/auth/magic?token=${token}`);
await closePool();
