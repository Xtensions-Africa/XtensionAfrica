import "./portal.css";
import { getCtx } from "./_ctx";
import Nav from "./Nav";
import { switchAccount } from "./actions";
import { portalLogout } from "@/app/auth-actions";
import { SERVICE_LABEL } from "./_ui";

export const metadata = { title: "Client portal · Xtensions Africa" };
export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }) {
  const { scope, user, active } = await getCtx();
  const items = [["/portal", "Dashboard"]];
  if (active.services.has("studio")) {
    items.push(["/portal/bookings", "Bookings"], ["/portal/pass", "Creator Pass"]);
    if (active.canSeeBilling) items.push(["/portal/billing", "Billing"]);
  }
  if (active.services.has("media_network")) items.push(["/dashboard", "My news feed"]);
  items.push(["/portal/profile", "Profile & services"]);
  return (
    <div className="pt">
      <aside className="pt-side">
        <div className="pt-brand">Xtensions</div>
        <div className="pt-sub">Africa · Client portal</div>
        <Nav items={items} />
        <div className="pt-me">
          <b>{user.name}</b>
          {active.name} · {[...active.services].map((s) => SERVICE_LABEL[s]).join(", ")}
          {scope.memberships.length > 1 && (
            <form action={switchAccount}>
              <select name="accountId" defaultValue={active.accountId} aria-label="Switch account">
                {scope.memberships.map((m) => <option key={m.accountId} value={m.accountId}>{m.name}</option>)}
              </select>
              <button style={{ marginTop: 6 }}>Switch</button>
            </form>
          )}
          <form action={portalLogout}><button>Sign out</button></form>
        </div>
      </aside>
      <main className="pt-main">{children}</main>
    </div>
  );
}
