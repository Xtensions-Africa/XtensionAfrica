import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { recentStories, getDigestDay, daysBack } from "@/lib/store";
import { matches } from "@/lib/digest";
import { emailLive } from "@/lib/mail";
import { pauseOrResume } from "@/app/actions";
import { StoryList } from "@/app/_ui";
import { countryName, BEAT_LABEL, TYPE_LABEL, FREQUENCIES } from "@/lib/taxonomy";

export const metadata = { title: "My feed · Xtensions Africa Media Network" };
export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }) {
  const sp = await searchParams;
  const u = await currentUser();
  if (!u) redirect("/login");
  const p = u.prefs || {};
  const stories = await recentStories(48);
  const mine = stories.filter((s) => matches(s, p));
  const breaking = mine.filter((s) => s.breaking);
  // latest digest in the past week
  let latest = null;
  for (const d of daysBack(8)) {
    const rec = await getDigestDay(d);
    if (rec.users?.[u.key]) { latest = { date: d, ...rec.users[u.key] }; break; }
  }
  const freq = FREQUENCIES.find((f) => f[0] === p.frequency);
  const cs = (p.countries || []).includes("ALL") ? ["All 54 countries"] : (p.countries || []).map(countryName);
  return (
    <div className="page"><div className="wrap">
      {sp?.saved && <div className="alert ok">Preferences saved. Your next briefing will follow them.</div>}
      {u.status === "paused" && <div className="alert err">Your briefings are paused. <form action={pauseOrResume} style={{ display: "inline" }}><button className="linkbtn" style={{ color: "#8B0000", textDecoration: "underline" }}>Resume them</button></form></div>}
      <div className="step">Hello {u.name.split(" ")[0]}</div>
      <h1 style={{ fontSize: 40 }}>Your feed</h1>
      <div className="kpis" style={{ margin: "22px 0" }}>
        <div className="kpi"><b>{mine.length}</b><span>matching stories, last 48h</span></div>
        <div className="kpi"><b style={{ color: "#D00000" }}>{breaking.length}</b><span>breaking</span></div>
        <div className="kpi"><b>{new Set(mine.flatMap((s) => s.countries)).size}</b><span>countries in your feed</span></div>
        <div className="kpi"><b style={{ fontSize: 20, paddingTop: 6 }}>{freq?.[1] || "Daily digest"}</b><span>{freq?.[2]}</span></div>
      </div>
      <div className="side">
        <div className="panel" style={{ marginTop: 0 }}>
          <h2>Matching stories</h2>
          <p className="muted small">Live from {stories.length} stories gathered across Africa in the last 48 hours, filtered to your preferences.</p>
          <StoryList stories={mine.slice(0, 40)} />
          {!mine.length && <p className="muted">Nothing matches yet. Try adding more countries or beats in <Link href="/preferences">preferences</Link>.</p>}
        </div>
        <div>
          <div className="panel" style={{ marginTop: 0 }}>
            <h3>Your latest digest</h3>
            {latest ? (
              <>
                <p className="small" style={{ margin: "6px 0" }}><b>{latest.subject}</b></p>
                <p className="small muted">{new Date(latest.at).toUTCString().slice(0, 22)} GMT · {latest.delivered === "email" ? "sent by email" : "available here"}</p>
                <Link className="btn sm navy" href={`/digest?d=${latest.date}`}>Open digest</Link>
              </>
            ) : <p className="small muted">Your first digest will appear here after the next morning run (05:00 GMT).</p>}
            {!emailLive && <p className="small muted" style={{ marginTop: 12 }}>Email delivery is being switched on. Until then, every digest is saved here for you.</p>}
          </div>
          <div className="panel">
            <h3>Your settings</h3>
            <p className="small"><b>Countries:</b><br />{cs.slice(0, 12).map((c) => <span key={c} className="pill">{c}</span>)}{cs.length > 12 && <span className="pill">+{cs.length - 12} more</span>}</p>
            <p className="small"><b>Beats:</b><br />{(p.beats || []).includes("ALL") ? <span className="pill">Everything</span> : (p.beats || []).map((b) => <span key={b} className="pill">{BEAT_LABEL[b]}</span>)}</p>
            <p className="small"><b>Story types:</b><br />{(p.types || []).map((t) => <span key={t} className="pill">{TYPE_LABEL[t]}</span>)}</p>
            <p className="small"><b>Breaking alerts:</b> {p.breakingAlerts ? "On" : "Off"}</p>
            <Link className="btn sm" href="/preferences">Edit preferences</Link>
          </div>
          <div className="panel">
            <h3>Have a story or need a spokesperson?</h3>
            <p className="small muted">The Xtensions desk can connect you with sources across the continent.</p>
            <a className="btn sm ghost" href="mailto:mkoranteng@xtensions.live?subject=Media%20Network%20request">Contact the desk</a>
          </div>
        </div>
      </div>
    </div></div>
  );
}
