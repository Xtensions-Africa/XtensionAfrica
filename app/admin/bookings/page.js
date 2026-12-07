import Link from "next/link";
import { getStaff, load } from "../_ctx";
import { Chip, Flash, formatAccra, gh } from "@/app/portal/_ui";
import { adminBookings, bookableAccounts } from "@/lib/portal/admin";
import { listActiveServices } from "@/lib/portal/settings";
import { freeSlots } from "@/lib/portal/slots";
import { toLocal } from "@/lib/portal/time";
import { createBookingAction, noShowAction, cancelAction, moveAction, checkInAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function AdminBookings({ searchParams }) {
  const sp = await searchParams;
  const { scope, role } = await getStaff(["admin", "producer", "accounts"]);
  const [rows, accounts, services] = await load(() => Promise.all([adminBookings(scope, { status: sp.status || undefined, q: sp.q || undefined }), bookableAccounts(scope), listActiveServices()]));
  const money = role !== "producer";
  const svc = services.find((s) => s.id === sp.service);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date || "") ? sp.date : null;
  const slots = svc && date ? await freeSlots(date, svc) : [];
  const canAct = role !== "accounts";
  const today = toLocal(new Date()).date;
  return (
    <>
      <div className="pt-kicker">Studio 105.7</div><h1 className="pt-h1">Bookings</h1>
      <Flash sp={sp} />
      {canAct || role === "accounts" ? (
        <div className="pt-card" style={{ marginBottom: 18 }}>
          <h2 className="pt-h2">New booking</h2>
          <form method="get" className="pt-form" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
            <div><label className="f">Session</label><select name="service" defaultValue={sp.service || ""}>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <div><label className="f">Date</label><input type="date" name="date" min={today} defaultValue={date || ""} required /></div>
            <button className="pt-btn ghost sm">See times</button>
          </form>
          {svc && date && (slots.length ? (
            <form action={createBookingAction} className="pt-form">
              <input type="hidden" name="serviceId" value={svc.id} /><input type="hidden" name="back" value="/admin/bookings" />
              <div className="pt-slots">{slots.map((s) => <label key={s.toISOString()}><input type="radio" name="startsAt" value={s.toISOString()} required />{toLocal(s).hhmm}</label>)}</div>
              <label className="f">Client account</label>
              <select name="accountId" required>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}</select>
              <label className="f">Guests</label><input type="number" name="guests" min="0" max="20" defaultValue="0" />
              <label className="f">Notes</label><input type="text" name="notes" />
              <label className="pt-opt"><input type="checkbox" name="paid" value="yes" /><div><b>Confirm without online payment</b><small>For cash, bank transfer or comped sessions. This is recorded in the audit log.</small></div></label>
              <button className="pt-btn sm">Create booking</button>
            </form>
          ) : <p className="pt-empty">No free times that day.</p>)}
        </div>
      ) : null}
      <form method="get" className="pt-form" style={{ display: "flex", gap: 10, marginBottom: 12, alignItems: "end" }}>
        <div><label className="f">Search client</label><input type="text" name="q" defaultValue={sp.q || ""} placeholder="Name or email" /></div>
        <div><label className="f">Status</label><select name="status" defaultValue={sp.status || ""}><option value="">All</option>{["pending_payment", "confirmed", "checked_in", "completed", "cancelled", "no_show"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></div>
        <button className="pt-btn ghost sm">Filter</button>
      </form>
      <div className="pt-card">
        <table className="pt-table"><thead><tr><th>When</th><th>Client</th><th>Session</th><th>Status</th>{money && <th className="r">Price</th>}<th></th></tr></thead><tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td>{formatAccra(b.starts_at)}</td>
              <td><b>{b.account_name}</b>{role !== "producer" && b.booked_by_email ? <div className="pt-meta">{b.booked_by_email}</div> : null}</td>
              <td>{b.service_name}</td>
              <td><Chip status={b.status} />{b.refund_review && <Chip status="warn">refund review</Chip>}</td>
              {money && <td className="r">{b.price_basis === "pass" ? "Pass" : gh(b.price_p)}</td>}
              <td>
                {canAct && ["pending_payment", "confirmed"].includes(b.status) && (
                  <details><summary className="pt-meta" style={{ cursor: "pointer" }}>Manage</summary>
                    <form action={cancelAction} className="pt-form"><input type="hidden" name="id" value={b.id} /><input type="hidden" name="back" value="/admin/bookings" /><input type="text" name="reason" placeholder="Reason" /><button className="pt-btn ghost sm">Cancel booking</button></form>
                    {b.status === "confirmed" && <form action={noShowAction}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="back" value="/admin/bookings" /><button className="pt-btn ghost sm" style={{ marginTop: 6 }}>Mark no-show</button></form>}
                    <form action={moveAction} className="pt-form"><input type="hidden" name="id" value={b.id} /><input type="hidden" name="back" value="/admin/bookings" /><label className="f">Move to (Accra time, on the hour)</label><input type="datetime-local" name="startsAt" step="3600" required /><button className="pt-btn ghost sm" style={{ marginTop: 6 }}>Move</button></form>
                  </details>
                )}
              </td>
            </tr>
          ))}
        </tbody></table>
        {!rows.length && <p className="pt-empty">No bookings match.</p>}
      </div>
    </>
  );
}
