import Link from "next/link";
import { getCtx, load } from "../../_ctx";
import { Flash, NeedService, PayChoice, gh } from "../../_ui";
import { listActiveServices, getSettings } from "@/lib/portal/settings";
import { freeSlots } from "@/lib/portal/slots";
import { passSummary } from "@/lib/portal/passes";
import { priceFor, depositFor } from "@/lib/portal/pricing";
import { query } from "@/lib/portal/db";
import { toLocal } from "@/lib/portal/time";
import { bookNew } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewBooking({ searchParams }) {
  const sp = await searchParams;
  const { active } = await getCtx();
  if (!active.services.has("studio")) return <NeedService service="studio" accountId={active.accountId} />;
  const [services, settings, pass] = await Promise.all([listActiveServices(), getSettings(), passSummary([active.accountId])]);
  const account = (await query("SELECT id,type,student_verified_at FROM accounts WHERE id=$1", [active.accountId])).rows[0];
  const service = services.find((s) => s.id === sp.service);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null;
  const slots = service && date ? await load(() => freeSlots(date, service)) : [];
  const today = toLocal(new Date()).date;
  const credits = pass[0]?.credits_left || 0;
  const q = service ? priceFor(service, account) : null;
  const deposit = q && account.type === "organisation" ? depositFor(q.price_p, settings.org_deposit_pct) : 0;

  return (
    <>
      <div className="pt-kicker"><Link href="/portal/bookings">← Bookings</Link></div>
      <h1 className="pt-h1">Book a session</h1>
      <Flash sp={sp} />
      <form method="get" className="pt-card pt-form" style={{ marginBottom: 20 }}>
        <h2 className="pt-h2">1. Choose a session and day</h2>
        {services.map((s) => {
          const pq = priceFor(s, account);
          return (
            <label className="pt-opt" key={s.id}>
              <input type="radio" name="service" value={s.id} defaultChecked={sp.service === s.id} required />
              <div><b>{s.name}</b><small>{gh(pq.price_p)}{pq.basis === "student" ? " · student rate" : ""}{pq.verifyToSave_p ? ` · verify your student status to save ${gh(pq.verifyToSave_p)}` : ""}</small></div>
            </label>
          );
        })}
        <label className="f">Date</label><input type="date" name="date" min={today} defaultValue={date || ""} required />
        <p><button className="pt-btn ghost sm">See available times</button></p>
      </form>

      {service && date && (
        <form action={bookNew} className="pt-card pt-form">
          <h2 className="pt-h2">2. Pick a time, then confirm</h2>
          <input type="hidden" name="accountId" value={active.accountId} />
          <input type="hidden" name="serviceId" value={service.id} />
          <input type="hidden" name="date" value={date} />
          {slots.length ? (<>
            <div className="pt-slots">{slots.map((s) => <label key={s.toISOString()}><input type="radio" name="startsAt" value={s.toISOString()} required />{toLocal(s).hhmm}</label>)}</div>
            <label className="f">Guests joining you</label><input type="number" name="guests" min="0" max="20" defaultValue="0" />
            <h2 className="pt-h2" style={{ marginTop: 22 }}>How would you like to pay?</h2>
            {credits > 0 && <label className="pt-opt"><input type="radio" name="pay" value="pass" defaultChecked /><div><b>Use a Creator Pass credit</b><small>{credits} credit{credits > 1 ? "s" : ""} left. Confirms straight away.</small></div></label>}
            {active.canSeeBilling ? (
              <>
                <p className="pt-meta">{deposit ? `Organisations pay a deposit first: ${gh(deposit)} now, the balance of ${gh(q.price_p - deposit)} is invoiced.` : `${gh(q.price_p)} now.`}</p>
                <PayChoice name="pay" defaultValue={credits > 0 ? "" : "momo"} />
              </>
            ) : credits <= 0 && <p className="pt-err">Only people with billing access can pay. Ask your account owner.</p>}
            <p style={{ marginTop: 18 }}><button className="pt-btn">Confirm booking</button></p>
            <p className="pt-meta">We hold your slot for {settings.hold_minutes} minutes while you pay.</p>
          </>) : <p className="pt-empty">No free times on that day. Try another date.</p>}
        </form>
      )}
    </>
  );
}
