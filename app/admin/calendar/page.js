import Link from "next/link";
import { getStaff, load } from "../_ctx";
import { Chip, Flash, formatAccra } from "@/app/portal/_ui";
import { calendarRange } from "@/lib/portal/admin";
import { toLocal } from "@/lib/portal/time";
import { checkInAction, completeAction, addBlackoutAction, removeBlackoutAction } from "../actions";

export const dynamic = "force-dynamic";
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

export default async function Calendar({ searchParams }) {
  const sp = await searchParams;
  const { scope, role } = await getStaff(["admin", "producer", "assistant"]);
  const today = toLocal(new Date()).date;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date || "") ? sp.date : today;
  const view = sp.view === "week" ? "week" : "day";
  const days = view === "week" ? 7 : 1;
  const cal = await load(() => calendarRange(scope, date, days));
  const here = `/admin/calendar?view=${view}&date=${date}`;
  const canManage = role !== "assistant";
  const dayList = Array.from({ length: days }, (_, i) => addDays(date, i));

  return (
    <>
      <div className="pt-top"><div><div className="pt-kicker">Studio 105.7</div><h1 className="pt-h1">Studio calendar</h1></div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link className="pt-btn ghost sm" href={`/admin/calendar?view=${view}&date=${addDays(date, -days)}`}>←</Link>
          <Link className="pt-btn ghost sm" href={`/admin/calendar?view=${view}&date=${today}`}>Today</Link>
          <Link className="pt-btn ghost sm" href={`/admin/calendar?view=${view}&date=${addDays(date, days)}`}>→</Link>
          <Link className={`pt-btn sm ${view === "day" ? "navy" : "ghost"}`} href={`/admin/calendar?view=day&date=${date}`}>Day</Link>
          <Link className={`pt-btn sm ${view === "week" ? "navy" : "ghost"}`} href={`/admin/calendar?view=week&date=${date}`}>Week</Link>
        </div></div>
      <Flash sp={sp} />
      {dayList.map((d) => {
        const rows = cal.bookings.filter((b) => toLocal(new Date(b.starts_at)).date === d);
        const bos = cal.blackouts.filter((b) => toLocal(new Date(b.starts_at)).date <= d && toLocal(new Date(b.ends_at)).date >= d);
        return (
          <div className="pt-card" style={{ marginBottom: 14 }} key={d}>
            <h2 className="pt-h2">{formatAccra(new Date(`${d}T12:00:00Z`), { weekday: "long", day: "numeric", month: "long" })}</h2>
            {bos.map((b) => (
              <div className="pt-row" key={b.id}><span><Chip status="cancelled">Closed</Chip> {toLocal(new Date(b.starts_at)).hhmm}–{toLocal(new Date(b.ends_at)).hhmm} {b.reason}</span>
                {canManage && <form action={removeBlackoutAction}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="back" value={here} /><button className="pt-btn ghost sm">Remove</button></form>}</div>
            ))}
            {rows.length ? rows.map((b) => (
              <div className="pt-row" key={b.id} style={{ alignItems: "center" }}>
                <span><b>{toLocal(new Date(b.starts_at)).hhmm}–{toLocal(new Date(b.ends_at)).hhmm}</b> · {b.account_name} · {b.service_name} · {b.guests_count} guest{b.guests_count === 1 ? "" : "s"} <Chip status={b.status} />{b.run_sheet_file_id ? <Chip>run sheet</Chip> : null}{b.price_p != null && <span className="pt-meta"> · GH₵ {(b.price_p / 100).toFixed(2)}</span>}</span>
                <span style={{ display: "flex", gap: 6 }}>
                  {b.status === "confirmed" && <form action={checkInAction}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="back" value={here} /><button className="pt-btn navy sm">Check in</button></form>}
                  {b.status === "checked_in" && canManage && <form action={completeAction}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="back" value={here} /><button className="pt-btn sm">Complete</button></form>}
                </span>
              </div>
            )) : <p className="pt-empty">No sessions.</p>}
          </div>
        );
      })}
      {canManage && (
        <div className="pt-card"><h2 className="pt-h2">Close the studio</h2>
          <form action={addBlackoutAction} className="pt-form" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
            <input type="hidden" name="back" value={here} />
            <div><label className="f">Date</label><input type="date" name="date" defaultValue={date} required /></div>
            <div><label className="f">From</label><input type="text" name="from" placeholder="09:00" defaultValue="00:00" /></div>
            <div><label className="f">To</label><input type="text" name="to" placeholder="18:00" defaultValue="23:59" /></div>
            <div style={{ flex: 1, minWidth: 160 }}><label className="f">Reason</label><input type="text" name="reason" /></div>
            <button className="pt-btn sm">Add blackout</button>
          </form></div>
      )}
    </>
  );
}
