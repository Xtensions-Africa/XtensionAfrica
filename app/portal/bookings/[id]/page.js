import Link from "next/link";
import { getCtx, load } from "../../_ctx";
import { Chip, Flash, PayChoice, formatAccra, gh } from "../../_ui";
import { getBooking } from "@/lib/portal/data";
import { getService } from "@/lib/portal/settings";
import { query } from "@/lib/portal/db";
import { freeSlots } from "@/lib/portal/slots";
import { signDownloadUrl } from "@/lib/portal/files";
import { payBooking, cancelBookingAction, rescheduleAction, runSheetAction } from "../../actions";
import { toLocal } from "@/lib/portal/time";

export const dynamic = "force-dynamic";

export default async function BookingDetail({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { scope, active } = await getCtx();
  const b = await load(() => getBooking(scope, id));
  const svc = await getService({ query }, b.service_id);
  const upcoming = ["pending_payment", "confirmed"].includes(b.status) && new Date(b.starts_at) > new Date();
  const canPay = b.status === "pending_payment" && active.canSeeBilling;
  const dueNow = b.deposit_p > 0 ? b.deposit_p : b.price_p;
  const runSheetUrl = b.run_sheet_file_id ? await load(() => signDownloadUrl(scope, b.run_sheet_file_id)) : null;
  const newDate = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null;
  const slots = upcoming && newDate ? await freeSlots(newDate, svc) : [];
  const today = toLocal(new Date()).date;

  return (
    <>
      <div className="pt-kicker"><Link href="/portal/bookings">← Bookings</Link></div>
      <h1 className="pt-h1">{formatAccra(b.starts_at)}</h1>
      <Flash sp={sp} />
      <div className="pt-grid">
        <div className="pt-card">
          <div className="pt-label">Session</div>
          <p className="pt-big">{svc.name}</p>
          <p className="pt-meta">{svc.duration_min} min · {b.format} · {b.guests_count} guest{b.guests_count === 1 ? "" : "s"}</p>
          <p><Chip status={b.status} /></p>
          <p className="pt-meta">{b.price_basis === "pass" ? "Paid with a Creator Pass credit" : `${gh(b.price_p)}${b.price_basis === "student" ? " (student rate)" : ""}${b.deposit_p ? ` · deposit ${gh(b.deposit_p)}` : ""}`}</p>
          {b.status === "pending_payment" && b.hold_expires_at && <p className="pt-meta">Slot held until {formatAccra(b.hold_expires_at, { hour: "2-digit", minute: "2-digit", hour12: false })}.</p>}
        </div>
        <div className="pt-card">
          <div className="pt-label">Run sheet</div>
          {runSheetUrl ? <p><a href={runSheetUrl}>Download your run sheet</a></p> : <p className="pt-empty">No run sheet yet. Upload an outline or topic list for the crew.</p>}
          {upcoming && (
            <form action={runSheetAction} className="pt-form">
              <input type="hidden" name="bookingId" value={b.id} />
              <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" required />
              <p><button className="pt-btn ghost sm">{runSheetUrl ? "Replace" : "Upload"}</button></p>
            </form>
          )}
        </div>
      </div>

      {canPay && (
        <div className="pt-card gold" style={{ marginBottom: 20 }}>
          <h2 className="pt-h2">{b.deposit_p > 0 ? "Pay your deposit to confirm" : "Pay to confirm"} · {gh(dueNow)}</h2>
          <form action={payBooking} className="pt-form"><input type="hidden" name="bookingId" value={b.id} /><PayChoice /><button className="pt-btn">Pay {gh(dueNow)}</button></form>
        </div>
      )}

      {upcoming && (
        <div className="pt-card" style={{ marginBottom: 20 }}>
          <h2 className="pt-h2">Reschedule</h2>
          <form method="get" className="pt-form" style={{ display: "flex", gap: 10, alignItems: "end" }}>
            <div><label className="f">New date</label><input type="date" name="date" min={today} defaultValue={newDate || ""} required /></div>
            <button className="pt-btn ghost sm">See times</button>
          </form>
          {newDate && (slots.length ? (
            <form action={rescheduleAction} className="pt-form">
              <input type="hidden" name="bookingId" value={b.id} />
              <div className="pt-slots">{slots.map((s) => <label key={s.toISOString()}><input type="radio" name="startsAt" value={s.toISOString()} required />{toLocal(s).hhmm}</label>)}</div>
              <button className="pt-btn sm">Move my booking</button>
            </form>
          ) : <p className="pt-empty">No free times on {newDate}.</p>)}
        </div>
      )}

      {upcoming && (
        <div className="pt-card">
          <h2 className="pt-h2">Cancel</h2>
          <p className="pt-meta">{b.status === "confirmed" ? "Refunds and credits follow our booking terms; we'll review a paid booking and get back to you." : "This frees the slot straight away."}</p>
          <form action={cancelBookingAction} className="pt-form"><input type="hidden" name="bookingId" value={b.id} /><input type="text" name="reason" placeholder="Reason (optional)" /><p><button className="pt-btn ghost sm">Cancel this booking</button></p></form>
        </div>
      )}
    </>
  );
}
