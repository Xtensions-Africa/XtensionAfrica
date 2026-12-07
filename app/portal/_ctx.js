import { cookies } from "next/headers";
import { redirect, notFound, forbidden } from "next/navigation";
import { currentPortalUser } from "@/lib/portal/session";
import { loadScope, staffHome } from "@/lib/portal/policy";

/** Signed-in client context for portal pages. Staff go to the back office. */
export async function getCtx() {
  const user = await currentPortalUser();
  if (!user) redirect("/login?next=/portal");
  const scope = await loadScope(user.id);
  if (scope.staffRole) redirect(staffHome(scope.staffRole));
  if (!scope.memberships.length) redirect("/login?e=" + encodeURIComponent("Your account is not active. Please contact us."));
  const want = (await cookies()).get("xp_acct")?.value;
  const active = scope.memberships.find((m) => m.accountId === want) || scope.memberships[0];
  return { scope, user, active };
}

/** Run a data call in a page; map service-layer errors to Next's 404 / 403 pages. */
export async function load(fn) {
  try { return await fn(); }
  catch (e) {
    if (e?.status === 404) notFound();
    if (e?.status === 403) forbidden();
    throw e;
  }
}
