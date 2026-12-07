import Link from "next/link";
import { redirect } from "next/navigation";
import { currentPortalUser } from "@/lib/portal/session";
import { listActiveServices } from "@/lib/portal/settings";
import { freeSlots } from "@/lib/portal/slots";
import { toLocal } from "@/lib/portal/time";
import { gh, Flash, PayChoice } from "@/app/portal/_ui";
import { guestCheckout } from "./actions";

export const dynamic = "force-dynamic";

export default async function PublicBook({ searchParams }) {
  const sp = await searchParams;
  if (await currentPortalUser().catch(() => null)) redirect("/portal/bookings/new" + (sp.service ? `?service=${sp.service}&date=${sp.date || ""}` : ""));
  const services = await listActiveServices();
  const service = services.find((s) => s.id === sp.service);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null;
  const slots = service && date ? await freeSlots(date, service) : [];
  const today = toLocal(new Date()).date;

  return (
    <>
      <div className="pt-kicker">Studio 105.7 · Radio Univers, Legon</div>
      <h1 className="pt-h1">Book a podcast session</h1>
      <p className="pt-meta" style={{ marginBottom: 18 }}>Choose a session and a time, pay by mobile money or card, and you're booked. No account needed first. We create it for you once you've paid.</p>
      <Flash sp={sp} />

      <form method="get" className="pt-card pt-form" style={{ marginBottom: 20 }}>
        <h2 className="pt-h2">1. Session and day</h2>
        {services.map((s) => (
          <label className="pt-opt" key={s.id}>
            <input type="radio" name="service" value={s.id} defaultChecked={sp.service === s.id} required />
            <div><b>{s.name}</b><small>{gh(s.price_p)}{s.student_price_p != null ? ` · University of Ghana students from ${gh(s.student_price_p)} once verified` : ""}</small></div>
          </label>
        ))}
        <label className="f">Date</label><input type="date" name="date" min={today} defaultValue={date || ""} required />
        <p><button className="pt-btn ghost sm">See available times</button></p>
      </form>

      {service && date && (
        <form action={guestCheckout} className="pt-card pt-form">
          <h2 className="pt-h2">2. Your time and details</h2>
          <input type="hidden" name="serviceId" value={service.id} /><input type="hidden" name="date" value={date} />
          {slots.length ? (<>
            <div className="pt-slots">{slots.map((s) => <label key={s.toISOString()}><input type="radio" name="startsAt" value={s.toISOString()} required />{toLocal(s).hhmm}</label>)}</div>
            <label className="f">I am a</label>
            <select name="kind" defaultValue="creator"><option value="student">Student</option><option value="creator">Creator or individual</option><option value="organisation">Organisation (pays a deposit)</option></select>
            <label className="f">Organisation name <span className="pt-meta">(organisations only)</span></label><input type="text" name="accountName" />
            <label className="f">Full name *</label><input type="text" name="name" required autoComplete="name" />
            <label className="f">Email *</label><input type="email" name="email" required autoComplete="email" />
            <label className="f">Phone / mobile money number</label><input type="text" name="phone" autoComplete="tel" />
            <label className="f">Guests joining you</label><input type="number" name="guests" min="0" max="20" defaultValue="0" />
            <h2 className="pt-h2" style={{ marginTop: 22 }}>Pay with</h2>
            <PayChoice name="channel" />
            <label className="pt-opt"><input type="checkbox" name="consent" value="yes" required /><div><b>I agree to how my details are used</b><small>Xtensions Africa stores my details to run my booking, payment and account. Privacy notice on request.</small></div></label>
            <p style={{ marginTop: 16 }}><button className="pt-btn">Continue to payment</button></p>
            <p className="pt-meta">Your slot is held for a few minutes while you pay. Already have an account? <Link href="/login?next=/portal/bookings/new">Sign in</Link>.</p>
          </>) : <p className="pt-empty">No free times that day. Try another date.</p>}
        </form>
      )}
    </>
  );
}
