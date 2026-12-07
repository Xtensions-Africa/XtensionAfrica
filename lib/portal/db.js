// Postgres access for the portal. Plain pg, no ORM.
import pg from "pg";

let pool;
export function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  }
  return pool;
}
export async function closePool() {
  if (pool) { await pool.end(); pool = undefined; }
}

export const query = (text, params) => getPool().query(text, params);

// Run fn(client) in a transaction; commits on return, rolls back on throw.
export async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
