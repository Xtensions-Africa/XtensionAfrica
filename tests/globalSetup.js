// Rebuild the test database schema once per run, then apply migrations.
import pg from "pg";
import { runMigrations } from "../lib/portal/migrate.js";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:54329/xtensions_test";
  if (!/test/.test(new URL(url).pathname)) throw new Error("refusing to reset a database whose name lacks 'test'");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await runMigrations(c);
  await c.end();
}
