// Account services: add or remove a service, never dropping to zero.
import { tx } from "./db.js";
import { audit } from "./audit.js";
import { badRequest, conflict, forbidden } from "./errors.js";
import { requireOwner } from "./policy.js";

// Services a client can switch on themselves. sponsor / pr are set up by staff.
export const SELF_SERVE = ["studio", "media_network"];

export async function addService(scope, accountId, service) {
  requireOwner(scope, accountId);
  if (!SELF_SERVE.includes(service)) throw forbidden("That service is arranged with our team");
  return tx(async (db) => {
    await db.query("SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE", [accountId]);
    await db.query(
      `INSERT INTO account_services(account_id,service) VALUES ($1,$2)
       ON CONFLICT (account_id,service) DO UPDATE SET disabled_at = NULL, enabled_at = now()`, [accountId, service]);
    if (service === "media_network") {
      await db.query("INSERT INTO media_profiles(user_id) VALUES ($1) ON CONFLICT DO NOTHING", [scope.user.id]);
    }
    await audit(db, scope.user.id, "service_added", "account", accountId, { service });
  });
}

export async function removeService(scope, accountId, service) {
  requireOwner(scope, accountId);
  if (!SELF_SERVE.includes(service)) throw forbidden("That service is arranged with our team");
  try {
    return await tx(async (db) => {
      // Serialise concurrent changes to this account, then check.
      await db.query("SELECT 1 FROM accounts WHERE id=$1 FOR UPDATE", [accountId]);
      const active = (await db.query(
        "SELECT service FROM account_services WHERE account_id=$1 AND disabled_at IS NULL", [accountId])).rows.map((r) => r.service);
      if (!active.includes(service)) throw badRequest("That service isn't switched on");
      if (active.length === 1) throw conflict("You need to keep at least one service. Add another before removing this one.");
      await db.query("UPDATE account_services SET disabled_at = now() WHERE account_id=$1 AND service=$2", [accountId, service]);
      await audit(db, scope.user.id, "service_removed", "account", accountId, { service });
    });
  } catch (e) {
    if (e.code === "23514") throw conflict("You need to keep at least one service.");
    throw e;
  }
}
