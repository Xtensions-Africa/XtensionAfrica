import Link from "next/link";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/auth";
import { allSubscribers, recentStories, getRuns, storageMode } from "@/lib/store";
import { emailLive } from "@/lib/mail";
import { adminIngest, adminDigest, adminPostStory, adminDeleteStory, adminLogout } from "@/app/actions";
import { Msg, StoryList } from "@/app/_ui";
import { COUNTRIES, REGIONS, REGION_LABEL, BEATS, TYPES, FREQUENCIES, countryName } from "@/lib/taxonomy";

export const metadata = { title: "Admin · Xtensions Media Network", robots: { index: false } };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Admin({ searchParams }) {
  const sp = await searchParams;
  if (!(await isAdmin())) redirect("/admin/login");
  const [subs, stories, runs] = await Promise.all([allSubscribers(), recentStories(24), getRuns()]);
  const active = subs.filter((s) => s.status === "active");
  const byFreq = Object.fromEntries(FREQUENCIES.map(([k]) => [k, active.filter((s) => s.prefs?.frequency === k).length]));
  const countryCount = {};
  for (const s of active) for (const c of s.prefs?.countries || []) countryCount[c] = (countryCount[c] || 0) + 1;
  const topCountries = Object.entries(countryCount).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const own = stories.filter((s) => s.origin === "xtensions");
  return (
    <div className="page"><div className="wrap">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div><div className="step">Xtensions desk</div><h1 style={{ fontSize: 38, margin: 0 }}>Network admin</h1></div>
        <form action={adminLogout}><button className="btn sm ghost">Sign out</button></form>
      </div>
      <Msg sp={sp} />
      <div className="alert info small">
        Storage: <b>{storageMode}</b> · Email delivery: <b>{emailLive ? "LIVE (Resend)" : "Dashboard-only mode. Add RESEND_API_KEY to switch on email"}</b> · Scheduled run: daily 05:00 GMT (ingest, alerts, digests)
      </div>
      <div className="kpis" style={{ margin: "20px 0" }}>
        <div className="kpi"><b>{active.length}</b><span>active members ({subs.length - active.length} paused)</span></div>
        <div className="kpi"><b>{stories.length}</b><span>stories in last 24h</span></div>
        <div className="kpi"><b style={{ color: "#D00000" }}>{stories.filter((s) => s.breaking).length}</b><span>breaking in last 24h</span></div>
        <div className="kpi"><b>{byFreq.daily || 0}/{byFreq.weekdays || 0}/{byFreq.weekly || 0}/{byFreq.breaking || 0}</b><span>daily / weekday / weekly / alerts-only</span></div>
      </div>

      <div className="grid2">
        <div className="panel" style={{ margin: 0 }}>
          <h3>Run now</h3>
          <form action={adminIngest} style={{ marginBottom: 12 }}>
            <button className="btn sm navy">Fetch latest news from all feeds</button>
            <p className="small muted">57 feeds: AllAfrica for every country, plus Africanews and Premium Times. Sends breaking alerts for new breaking items.</p>
          </form>
          <form action={adminDigest}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn sm ghost" name="mode" value="dry">Dry run (count only)</button>
              <button className="btn sm" name="mode" value="send">Send today's digests</button>
            </div>
            <label className="small" style={{ display: "block", marginTop: 8 }}><input type="checkbox" name="force" value="yes" /> Re-send to members who already got today's digest</label>
          </form>
        </div>
        <div className="panel" style={{ margin: 0 }}>
          <h3>Who's on the network</h3>
          <p className="small">{topCountries.length ? topCountries.map(([c, n]) => <span key={c} className="pill">{c === "ALL" ? "All Africa" : countryName(c)} · {n}</span>) : <span className="muted">No members yet.</span>}</p>
          <p><a className="btn sm ghost" href="/api/admin/csv">Export members (CSV)</a></p>
        </div>
      </div>

      <form action={adminPostStory} className="panel">
        <div className="step">Publish to the network</div>
        <h2>Post a press release, briefing or opportunity</h2>
        <label className="f">Headline *</label><input type="text" name="title" required />
        <label className="f">Summary</label><textarea name="summary" placeholder="Two or three sentences that a journalist can act on" />
        <div className="row">
          <div><label className="f">Link (release, media kit, registration page)</label><input type="url" name="link" placeholder="https://" /></div>
          <div><label className="f">Source / client name</label><input type="text" name="source" placeholder="Xtensions Africa" /></div>
        </div>
        <div className="row">
          <div><label className="f">Story type</label><select name="type" defaultValue="release">{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label className="f">Countries <span className="muted">(Ctrl/Cmd-click for several)</span></label>
            <select name="countries" multiple size={6}>
              <option value="AF">🌍 Pan-African</option>
              {REGIONS.map((r) => <optgroup key={r} label={REGION_LABEL[r]}><option value={`R:${r}`}>All of {REGION_LABEL[r]}</option>{COUNTRIES.filter((c) => c[2] === r).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</optgroup>)}
            </select></div>
        </div>
        <label className="f">Beats <span className="muted">(leave blank to auto-detect)</span></label>
        <div className="chips">{BEATS.map(([k, l]) => <label key={k} className="chip"><input type="checkbox" name="beats" value={k} /><span>{l}</span></label>)}</div>
        <div style={{ display: "flex", gap: 20, marginTop: 16, flexWrap: "wrap" }}>
          <label className="small"><input type="checkbox" name="breaking" value="yes" /> Mark as breaking</label>
          <label className="small"><input type="checkbox" name="alertNow" value="yes" /> Send breaking alert now to matching members</label>
        </div>
        <p style={{ marginTop: 16 }}><button className="btn">Publish</button></p>
      </form>

      <div className="side">
        <div className="panel">
          <h2>Last 24 hours</h2>
          {own.length > 0 && <><h3 style={{ marginTop: 10 }}>Posted by Xtensions</h3><StoryList stories={own} admin onDelete={adminDeleteStory} /><h3 style={{ marginTop: 20 }}>From feeds</h3></>}
          <StoryList stories={stories.filter((s) => s.origin !== "xtensions").slice(0, 60)} full={false} />
        </div>
        <div>
          <div className="panel">
            <h3>Members</h3>
            <table className="t"><thead><tr><th>Name</th><th>Settings</th></tr></thead><tbody>
              {subs.slice(0, 50).map((s) => (
                <tr key={s.key}><td><b>{s.name}</b><br /><span className="muted small">{s.organisation || "—"} · {s.email}</span>{s.status !== "active" && <><br /><span className="tag brk">{s.status}</span></>}</td>
                  <td className="small">{s.prefs?.frequency}<br />{(s.prefs?.countries || []).includes("ALL") ? "All Africa" : `${(s.prefs?.countries || []).length} countries`}<br /><Link href={`/digest?preview=${s.key}`}>Preview digest</Link></td></tr>
              ))}
            </tbody></table>
          </div>
          <div className="panel">
            <h3>Run log</h3>
            {runs.length ? runs.slice(0, 12).map((r, i) => (
              <p key={i} className="small" style={{ margin: "6px 0" }}><b>{r.task}</b> · {r.at.slice(0, 16).replace("T", " ")}<br /><span className="muted">{Object.entries(r).filter(([k]) => !["task", "at", "failed"].includes(k)).map(([k, v]) => `${k}: ${v}`).join(" · ")}</span></p>
            )) : <p className="small muted">No runs yet.</p>}
          </div>
        </div>
      </div>
    </div></div>
  );
}
