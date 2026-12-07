import { getStaff, load } from "../_ctx";
import { Flash } from "@/app/portal/_ui";
import { query } from "@/lib/portal/db";
import { getSettings } from "@/lib/portal/settings";
import { pesewasToCedis } from "@/lib/portal/money";
import { saveSettingsAction, saveServiceAction, saveHoursAction } from "../actions";

export const dynamic = "force-dynamic";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function Settings({ searchParams }) {
  const sp = await searchParams;
  const { scope } = await getStaff(["admin"]);
  const [s, services, hours] = await load(async () => [await getSettings(), (await query("SELECT * FROM services ORDER BY active DESC, price_p")).rows, (await query("SELECT weekday,opens,closes FROM opening_hours ORDER BY weekday")).rows]);
  const hr = Object.fromEntries(hours.map((h) => [h.weekday, h]));
  const n = (label, name, hint) => (<div><label className="f">{label}</label><input type="number" name={name} defaultValue={s[name]} required />{hint && <div className="pt-meta">{hint}</div>}</div>);
  return (
    <>
      <div className="pt-kicker">Admin</div><h1 className="pt-h1">Rates and settings</h1>
      <Flash sp={sp} />
      <div className="pt-card" style={{ marginBottom: 18 }}>
        <h2 className="pt-h2">Services and prices</h2>
        {[...services, null].map((v) => (
          <form action={saveServiceAction} className="pt-form" key={v?.id || "new"} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr auto auto", gap: 8, alignItems: "end", borderBottom: "1px solid #EFEBE0", paddingBottom: 10 }}>
            <input type="hidden" name="id" value={v?.id || ""} />
            <div><label className="f">{v ? "Name" : "New service"}</label><input type="text" name="name" defaultValue={v?.name || ""} required /></div>
            <div><label className="f">Format</label><select name="format" defaultValue={v?.format || "audio"}><option>audio</option><option>video</option><option>branded</option></select></div>
            <div><label className="f">Minutes</label><input type="number" name="duration" defaultValue={v?.duration_min || 60} required /></div>
            <div><label className="f">Price (GH₵)</label><input type="text" name="price" defaultValue={v ? pesewasToCedis(v.price_p) : ""} required /></div>
            <div><label className="f">Student (GH₵)</label><input type="text" name="studentPrice" defaultValue={v ? pesewasToCedis(v.student_price_p) : ""} placeholder="none" /></div>
            <label className="pt-meta"><input type="checkbox" name="active" value="yes" defaultChecked={v ? v.active : true} /> active</label>
            <button className="pt-btn navy sm">{v ? "Save" : "Add"}</button>
          </form>
        ))}
        <p className="pt-meta">Student prices apply only to verified student accounts. Existing bookings keep the price they were charged.</p>
      </div>
      <div className="pt-card" style={{ marginBottom: 18 }}>
        <h2 className="pt-h2">Opening hours (Accra time)</h2>
        <form action={saveHoursAction} className="pt-form">
          {DAYS.map((d, i) => (
            <div className="pt-row" key={d} style={{ alignItems: "center" }}>
              <label style={{ width: 130 }}><input type="checkbox" name={`open${i}`} value="yes" defaultChecked={!!hr[i]} /> {d}</label>
              <span style={{ display: "flex", gap: 8 }}><input type="text" name={`opens${i}`} defaultValue={hr[i] ? String(hr[i].opens).slice(0, 5) : "09:00"} style={{ width: 90 }} /> to <input type="text" name={`closes${i}`} defaultValue={hr[i] ? String(hr[i].closes).slice(0, 5) : "18:00"} style={{ width: 90 }} /></span>
            </div>
          ))}
          <p style={{ marginTop: 12 }}><button className="pt-btn navy sm">Save opening hours</button></p>
        </form>
      </div>
      <div className="pt-card">
        <h2 className="pt-h2">Booking rules</h2>
        <form action={saveSettingsAction} className="pt-form" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12 }}>
          {n("Slot length (minutes)", "slot_length_min", "Sessions start on this grid.")}
          {n("Slot hold (minutes)", "hold_minutes", "How long an unpaid booking holds its slot.")}
          {n("No-show grace (minutes)", "no_show_grace_min")}
          {n("Organisation deposit (%)", "org_deposit_pct")}
          {n("Creator Pass credits", "pass_credits")}
          <div><label className="f">Creator Pass price (GH₵)</label><input type="text" name="pass_price" defaultValue={pesewasToCedis(s.pass_price_p)} required /></div>
          {n("Creator Pass valid for (days)", "pass_valid_days")}
          <div style={{ alignSelf: "end" }}><button className="pt-btn navy sm">Save rules</button></div>
        </form>
      </div>
    </>
  );
}
