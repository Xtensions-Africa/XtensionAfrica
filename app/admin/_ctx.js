import { redirect, notFound, forbidden } from "next/navigation";
import { currentPortalUser } from "@/lib/portal/session";
import { loadScope, STAFF_NAV, staffHome } from "@/lib/portal/policy";

/** Staff-only context. Non-staff are sent to the client portal; staff without access to a page get a 403. */
export async function getStaff(allowed) {
  const user = await currentPortalUser();
  if (!user) redirect("/login?next=/admin/calendar");
  const scope = await loadScope(user.id);
  if (!scope.staffRole) redirect("/portal");
  if (allowed && !allowed.includes(scope.staffRole)) forbidden();
  return { scope, user, role: scope.staffRole, home: staffHome(scope.staffRole) };
}

export async function load(fn) {
  try { return await fn(); }
  catch (e) { if (e?.status === 404) notFound(); if (e?.status === 403) forbidden(); throw e; }
}
export { STAFF_NAV };
