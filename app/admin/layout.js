import "../portal/portal.css";
import { getStaff, STAFF_NAV } from "./_ctx";
import Nav from "../portal/Nav";
import { portalLogout } from "@/app/auth-actions";

export const metadata = { title: "Back office · Xtensions Africa" };
export const dynamic = "force-dynamic";

// Wraps /admin/calendar, /admin/bookings, ... The legacy Media Network admin (/admin, /admin/login) lives in the (site) group and is unaffected.
export default async function AdminLayout({ children }) {
  const { user, role } = await getStaff();
  return (
    <div className="pt">
      <aside className="pt-side">
        <div className="pt-brand">Xtensions</div>
        <div className="pt-sub">Back office · {role}</div>
        <Nav items={STAFF_NAV[role]} />
        <div className="pt-me"><b>{user.name}</b>{user.email}<form action={portalLogout}><button>Sign out</button></form></div>
      </aside>
      <main className="pt-main" style={{ maxWidth: 1240 }}>{children}</main>
    </div>
  );
}
