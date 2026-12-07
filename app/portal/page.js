import Link from "next/link";
import { getCtx, load } from "./_ctx";
import { Chip, Flash, gh, formatAccra, SERVICE_LABEL } from "./_ui";
import { listBookings, amountDue, listPayments } from "@/lib/portal/data";
import { passSummary } from "@/lib/portal/passes";
import { listActiveServices } from "@/lib/portal/settings";
import { toLocal } from "@/lib/portal/time";
import { addServiceAction } from "./actions";
import { SELF_SERVE } from "@/lib/portal/accounts";

export const dynamic = "force-dynamic";

const greeting = () => {
  const h = Number(toLocal(new Date()).hhmm.slice(0, 2));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

export default async function Dashboard({ searchParams }) {
  const sp = await searchParams;
  const { scope, user, active } = await getCtx();
  const studio = active.services.has("studio");
  const [bookings, services, due, payments, pass] = studio
    ? await load(() => Promise.all([listBookings(scope, { accountId: active.accountId }), listActiveServices(), active.canSeeBilling ? amountDue(scope) : 0, active.canSeeBilling ? listPayments(scope, 4) : [], passSummary([active.accountId])]))
    : [[], [], 0, [], []];
  const svcName = Object.fromEntries(services.map((s) => [s.id, s]));
  const next = bookings.filter((b) => ["pending_payment", "confirmed"].includes(b.status) && new Date(b.ends_at) > new Date()).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0];
  const p = pass[0];
  const activity = [
    ...bookings.slice(0, 4).map((b) => ({ at: b.created_at, text: `${b.status === "confirmed" ? "Booking confirmed" : b.status === "cancelled" ? "Booking cancelled" : "Booking started"} for ${formatAccra(b.starts_at)}`, href: `/portal/bookings/${b.id}` })),
    ...payments.map((x) => ({ at: x.paid_at, text: `Payment received · ${gh(x.amount_p)} by ${x.channel === "momo" ? "mobile money" : "card"}`, href: `/portal/billing/${x.invoice_id}` })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 5);
  const addable = SELF_SERVE.filter((s) => !active.services.has(s));

  return (
    <>
      <div className="pt-top">
        <div><div className="pt-kicker">Dashboard</div><h1 className="pt-h1">{greeting()}, {user.name.split(" ")[0]}</h1></div>
        {studio && <Link href="/portal/bookings/new" className="pt-btn">Book a session</Link>}
      </div>
      <Flash sp={sp} />
      <div className="pt-grid">
        {studio && (
          <div className="pt-card">
            <div className="pt-label">Next session</div>
            {next ? (<>
              <p className="pt-big"><Link href={`/portal/bookings/${next.id}`} style={{ color: "inherit", textDecoration: "none" }}>{formatAccra(next.starts_at)}</Link></p>
              <p className="pt-meta">{svcName[next.service_id]?.name}{next.guests_count ? ` · ${next.guests_count} guest${next.guests_count > 1 ? "s" : ""}` : ""}</p>
              <Chip status={next.status}>{next.status === "confirmed" ? "Confirmed" : "Awaiting payment"}</Chip>
            </>) : (<><p className="pt-big">No session booked</p><p className="pt-meta"><Link href="/portal/bookings/new">Book your next session →</Link></p></>)}
          </div>
        )}
        {studio && (
          <div className="pt-card">
            <div className="pt-label">Creator Pass</div>
            {p && p.credits_left > 0 ? (<>
              <p className="pt-big">{p.credits_left} of {p.credits_total} credits left</p>
              <div className="pt-bar"><i style={{ width: `${(p.credits_left / p.credits_total) * 100}%` }} /></div>
              <p className="pt-meta">Expires {p.next_expiry ? formatAccra(p.next_expiry, { day: "numeric", month: "short", year: "numeric" }) : "never"}</p>
            </>) : (<><p className="pt-big">No credits</p><p className="pt-meta"><Link href="/portal/pass">Get a Creator Pass →</Link></p></>)}
          </div>
        )}
        {studio && active.canSeeBilling && (
          <div className={`pt-card ${due ? "gold" : ""}`}>
            <div className="pt-label">Amount due</div>
            <p className="pt-big">{due ? gh(due) : "Nothing due"}</p>
            <p className="pt-meta">{due ? <Link href="/portal/billing">Pay now →</Link> : "You're all paid up."}</p>
          </div>
        )}
        {active.services.has("media_network") && (
          <div className="pt-card">
            <div className="pt-label">Media Network</div>
            <p className="pt-big">Your news feed</p>
            <p className="pt-meta"><Link href="/dashboard">Open my feed →</Link> · <Link href="/preferences">Preferences</Link></p>
          </div>
        )}
      </div>
      {studio && (
        <div className="pt-card" style={{ marginBottom: 20 }}>
          <h2 className="pt-h2">Recent activity</h2>
          {activity.length ? activity.map((a, i) => (
            <div className="pt-row" key={i}><Link href={a.href} style={{ color: "inherit", textDecoration: "none" }}>{a.text}</Link><span className="pt-meta">{formatAccra(a.at, { day: "numeric", month: "short" })}</span></div>
          )) : <p className="pt-empty">Nothing yet. Your bookings and payments will show up here.</p>}
        </div>
      )}
      {addable.length > 0 && (
        <div className="pt-card">
          <h2 className="pt-h2">Add a service</h2>
          {addable.map((s) => (
            <form action={addServiceAction} key={s} className="pt-row" style={{ alignItems: "center" }}>
              <span><b>{SERVICE_LABEL[s]}</b><br /><span className="pt-meta">{s === "studio" ? "Book podcast and video sessions at Studio 105.7." : "Free daily Africa news digests by country and beat."}</span></span>
              <input type="hidden" name="accountId" value={active.accountId} /><input type="hidden" name="service" value={s} />
              <button className="pt-btn navy sm">Add</button>
            </form>
          ))}
        </div>
      )}
    </>
  );
}
