// Usage: node scripts/migrate.mjs [--seed]   (DATABASE_URL from env)
import fs from "node:fs";
import path from "node:path";
import { runMigrations } from "../lib/portal/migrate.js";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set"); process.exit(1); }
const client = new pg.Client({ connectionString: url });
await client.connect();
const applied = await runMigrations(client);
console.log(applied.length ? `applied: ${applied.join(", ")}` : "up to date");
if (process.argv.includes("--seed")) {
  await client.query(fs.readFileSync(path.join(process.cwd(), "db", "seed.dev.sql"), "utf8"));
  console.log("dev seed applied");
}
await client.end();
