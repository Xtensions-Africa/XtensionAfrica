// Studio settings (key/value jsonb) and the rate card.
import { query } from "./db.js";

export async function getSettings(db = { query }) {
  const { rows } = await db.query("SELECT key,value FROM studio_settings");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function getService(db, id) {
  return (await db.query("SELECT * FROM services WHERE id=$1", [id])).rows[0] || null;
}

export async function listActiveServices(db = { query }) {
  return (await db.query("SELECT * FROM services WHERE active ORDER BY price_p")).rows;
}
