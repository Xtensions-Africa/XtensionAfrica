// Authorisation in one place. Routes and services build a Scope from the signed-in user
// and pass it to the functions in data.js / accounts.js; nothing else queries client data.
import { query } from "./db.js";
import { forbidden, notFound, unauthorized } from "./errors.js";

export const STAFF = ["admin", "accounts", "producer", "assistant"];

export async function loadScope(userId) {
  const u = (await query("SELECT id,name,email,staff_role FROM users WHERE id=$1", [userId])).rows[0];
  if (!u) throw unauthorized();
  const { rows } = await query(
    `SELECT m.account_id, m.role, m.can_see_billing, a.type, a.name,
            COALESCE(array_agg(s.service::text) FILTER (WHERE s.service IS NOT NULL AND s.disabled_at IS NULL), '{}') AS services
     FROM account_members m
     JOIN accounts a ON a.id = m.account_id AND a.status = 'active'
     LEFT JOIN account_services s ON s.account_id = a.id
     WHERE m.user_id = $1
     GROUP BY m.account_id, m.role, m.can_see_billing, a.type, a.name`, [userId]);
  const memberships = rows.map((r) => ({
    accountId: r.account_id, role: r.role, type: r.type, name: r.name,
    services: new Set(r.services),
    // Owners always see billing; members only when the owner has allowed it.
    canSeeBilling: r.role === "owner" || r.can_see_billing,
  }));
  return { user: u, staffRole: u.staff_role, memberships, accountIds: memberships.map((m) => m.accountId) };
}

/** Where each staff role lands after sign-in (the pages they are allowed into). */
export const staffHome = (role) => (role === "accounts" ? "/admin/bookings" : "/admin/calendar");
export const STAFF_NAV = {
  admin: [["/admin/calendar", "Calendar"], ["/admin/bookings", "Bookings"], ["/admin/clients", "Clients"], ["/admin/verification", "Verification"], ["/admin/invoices", "Invoices"], ["/admin/settings", "Settings"]],
  accounts: [["/admin/bookings", "Bookings"], ["/admin/clients", "Clients"], ["/admin/verification", "Verification"], ["/admin/invoices", "Invoices"]],
  producer: [["/admin/calendar", "Calendar"], ["/admin/bookings", "Bookings"]],
  assistant: [["/admin/calendar", "Calendar"]],
};

export const isStaff = (scope) => !!scope.staffRole;
export const hasStaffRole = (scope, ...roles) => !!scope.staffRole && roles.includes(scope.staffRole);

export function requireStaff(scope, ...roles) {
  if (!hasStaffRole(scope, ...(roles.length ? roles : STAFF))) throw forbidden("Staff only");
}

export const membership = (scope, accountId) => scope.memberships.find((m) => m.accountId === accountId);

/** Account ids (of this user) that have `service` switched on. */
export const accountIdsWith = (scope, service) =>
  scope.memberships.filter((m) => m.services.has(service)).map((m) => m.accountId);

export const billingAccountIds = (scope) => scope.memberships.filter((m) => m.canSeeBilling).map((m) => m.accountId);

/** 404 (not 403) for accounts the user doesn't belong to, so ids don't leak existence. */
export function requireMember(scope, accountId) {
  const m = membership(scope, accountId);
  if (!m) throw notFound();
  return m;
}

export function requireService(scope, accountId, service) {
  const m = requireMember(scope, accountId);
  if (!m.services.has(service)) throw forbidden(`The ${service} service is not switched on for this account`);
  return m;
}

export function requireBilling(scope, accountId) {
  const m = requireMember(scope, accountId);
  if (!m.canSeeBilling) throw forbidden("You don't have access to billing for this account");
  return m;
}

export function requireOwner(scope, accountId) {
  const m = requireMember(scope, accountId);
  if (m.role !== "owner") throw forbidden("Only the account owner can do that");
  return m;
}

/** Route-level guard for the whole billing area: 403 if the user can see billing on no account. */
export function requireAnyBilling(scope) {
  if (isStaff(scope)) return requireStaff(scope, "admin", "accounts");
  if (!billingAccountIds(scope).length) throw forbidden("You don't have access to billing");
}
