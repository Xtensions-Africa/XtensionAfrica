import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { savePrefs } from "@/app/actions";
import { Msg } from "@/app/_ui";
import { COUNTRIES, REGIONS, REGION_LABEL, BEATS, TYPES, FREQUENCIES, flag } from "@/lib/taxonomy";

export const metadata = { title: "Preferences · Xtensions Africa Media Network" };
export const dynamic = "force-dynamic";

function Chip({ name, value, checked, label, cls = "" }) {
  return (
    <label className={`chip ${cls}`}>
      <input type="checkbox" name={name} value={value} defaultChecked={checked} />
      <span>{label}</span>
    </label>
  );
}

export default async function Preferences({ searchParams }) {
  const sp = await searchParams;
  const u = await currentUser();
  if (!u) redirect("/login");
  const p = u.prefs || {};
  const all = (p.countries || []).includes("ALL");
  const has = (c) => all || (p.countries || []).includes(c);
  const allBeats = !(p.beats || []).length || p.beats.includes("ALL");
  return (
    <div className="page"><div className="wrap" style={{ maxWidth: 900 }}>
      {sp?.welcome && <div className="alert ok">Welcome aboard, {u.name.split(" ")[0]}! Your account is ready. Now choose what you want to hear about.</div>}
      <div className="step">{sp?.welcome ? "Step 2 of 2 · " : ""}Your briefing</div>
      <h1 style={{ fontSize: 38 }}>What should we send you?</h1>
      <p className="muted">You can change any of this whenever you like. We'll only send stories that match all three: your countries, your beats and your story types.</p>
      <Msg sp={sp} />
      <form action={savePrefs}>
        <div className="panel">
          <div className="step">1 · Countries</div>
          <h2>Which countries do you cover?</h2>
          <p className="muted small">Pick individual countries, whole regions, or the whole continent.</p>
          <div className="chips" style={{ marginTop: 10 }}>
            <Chip name="countries" value="ALL" checked={all} label="🌍 All 54 countries" cls="all" />
          </div>
          {REGIONS.map((r) => {
            const list = COUNTRIES.filter((c) => c[2] === r);
            const full = list.every((c) => has(c[0]));
            return (
              <div key={r}>
                <div className="region-h">{REGION_LABEL[r]}</div>
                <div className="chips">
                  <Chip name="countries" value={`R:${r}`} checked={full && !all} label={`All of ${REGION_LABEL[r]}`} cls="region" />
                  {list.map(([c, n]) => <Chip key={c} name="countries" value={c} checked={has(c) && !all && !full} label={`${flag(c)} ${n}`} />)}
                </div>
              </div>
            );
          })}
          <label className="opt" style={{ marginTop: 18 }}>
            <input type="checkbox" name="panAfrican" value="yes" defaultChecked={p.panAfrican !== false} />
            <div><b>Also include continental stories</b><small>AU, ECOWAS, AfCFTA and other Africa-wide news that isn't tied to one country</small></div>
          </label>
        </div>

        <div className="panel">
          <div className="step">2 · Beats</div>
          <h2>Which areas interest you?</h2>
          <div className="chips" style={{ marginTop: 10 }}>
            <Chip name="beats" value="ALL" checked={allBeats} label="Everything" cls="all" />
            {BEATS.map(([k, l]) => <Chip key={k} name="beats" value={k} checked={!allBeats && p.beats.includes(k)} label={l} />)}
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>"Everything" overrides individual picks. Untick it to narrow down.</p>
        </div>

        <div className="panel">
          <div className="step">3 · Story types</div>
          <h2>What kinds of stories?</h2>
          <div className="opts" style={{ marginTop: 10 }}>
            {TYPES.map(([k, l, d]) => (
              <label key={k} className="opt">
                <input type="checkbox" name="types" value={k} defaultChecked={(p.types || []).includes(k)} />
                <div><b>{l}</b><small>{d}</small></div>
              </label>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="step">4 · Frequency</div>
          <h2>How often?</h2>
          <div className="opts" style={{ marginTop: 10 }}>
            {FREQUENCIES.map(([k, l, d]) => (
              <label key={k} className="opt">
                <input type="radio" name="frequency" value={k} defaultChecked={(p.frequency || "daily") === k} />
                <div><b>{l}</b><small>{d}</small></div>
              </label>
            ))}
          </div>
          <label className="opt" style={{ marginTop: 14 }}>
            <input type="checkbox" name="breakingAlerts" value="yes" defaultChecked={p.breakingAlerts !== false} />
            <div><b>Send breaking alerts as they happen</b><small>Separate from your digest, and only for your countries and beats</small></div>
          </label>
          <div className="row" style={{ marginTop: 14 }}>
            <div><label className="f">Digest format</label>
              <select name="format" defaultValue={p.format || "full"}><option value="full">Headlines with summaries</option><option value="headlines">Headlines only (quick scan)</option></select></div>
            <div><label className="f">Language for Xtensions content</label>
              <select name="language" defaultValue={p.language || "en"}><option value="en">English</option><option value="fr">Français</option></select></div>
          </div>
        </div>

        <div className="sticky"><button className="btn">Save my preferences</button></div>
      </form>
    </div></div>
  );
}
