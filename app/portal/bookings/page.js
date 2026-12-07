import Link from "next/link";
import { getCtx, load } from "../_ctx";
import { Chip, Flash, NeedService, formatAccra, gh } from "../_ui";
import { listBookings } from "@/lib/portal/data";
import { listActiveServices } from "@/lib/portal/settings";

export const dynamic = "force-dynamic";

export default async function Bookings({ searchParams }) {
  const sp = await searchParams;
  const { scope, active } = await getCtx();
  if (!active.services.has("studio")) return <NeedService service="studio" accountId={active.accountId} />;
  const [rows, services] = await load(() => Promise.all([listBookings(scope, { accountId: active.accountId }), listActiveServices()]));
  const name = Object.fromEntries(services.map((s) => [s.id, s.name]));
  const now = new Date();
  const upcoming = rows.filter((b) => new Date(b.ends_at) > now && ["pending_payment", "confirmed", "checked_in"].includes(b.status)).reverse();
  const past = rows.filter((b) => !upcoming.includes(b));
  const table = (list) => (
    <table className="pt-table"><thead><tr><th>When</th><th>Session</th><th>Status</th><th className="r">Price</th></tr></thead><tbody>
      {list.map((b) => (
        <tr key={b.id}>
          <td><Link href={`/portal/bookings/${b.id}`}>{formatAccra(b.starts_at)}</Link></td>
          <td>{name[b.service_id] || "Session"}</td>
          <td><Chip status={b.status} /></td>
          <td className="r">{b.price_basis === "pass" ? "Pass credit" : gh(b.price_p)}</td>
        </tr>
      ))}
    </tbody></table>
  );
  return (
    <>
      <div className="pt-top"><div><div className="pt-kicker">Studio 105.7</div><h1 className="pt-h1">Bookings</h1></div><Link href="/portal/bookings/new" className="pt-btn">Book a session</Link></div>
      <Flash sp={sp} />
      <div className="pt-card" style={{ marginBottom: 20 }}><h2 className="pt-h2">Upcoming</h2>{upcoming.length ? table(upcoming) : <p className="pt-empty">No upcoming sessions.</p>}</div>
      <div className="pt-card"><h2 className="pt-h2">Past and cancelled</h2>{past.length ? table(past) : <p className="pt-empty">Nothing here yet.</p>}</div>
    </>
  );
}
