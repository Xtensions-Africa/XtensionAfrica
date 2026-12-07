import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { recentStories } from "@/lib/store";
import { StoryList } from "@/app/_ui";
import { TYPES } from "@/lib/taxonomy";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }) {
  const sp = await searchParams;
  if (await currentUser()) redirect("/dashboard");
  const latest = (await recentStories(24)).slice(0, 6);
  return (
    <>
      <section className="hero">
        <div className="wrap">
          {sp?.deleted && <div className="alert ok" style={{ maxWidth: 560 }}>Your account and data have been deleted.</div>}
          <div className="kicker">Xtensions Africa Media Network</div>
          <h1>Africa's stories,<br />the moment they <span className="accent">matter.</span></h1>
          <p className="lead">A free briefing service for journalists, editors, bloggers and creators. Choose your countries and beats, and get trending and breaking news from all 54 African countries, verified story leads and spokesperson access. Delivered when you want it.</p>
          <div className="cta">
            <Link className="btn" href="/join">Create your free account</Link>
            <Link className="btn ghost" href="/login">Sign in</Link>
          </div>
          <div className="stats">
            <div><b>54</b><span>countries covered</span></div>
            <div><b>15</b><span>beats to choose from</span></div>
            <div><b>05:00</b><span>GMT daily digest</span></div>
            <div><b>Free</b><span>always, for media</span></div>
          </div>
        </div>
      </section>
      <section className="section">
        <div className="wrap">
          <div className="grid3">
            <div className="card"><div className="num">01 · SIGN UP</div><h3 style={{ marginTop: 10 }}>Create an account</h3><p className="muted">Two minutes. Tell us who you are and where you report from.</p></div>
            <div className="card"><div className="num">02 · TAILOR</div><h3 style={{ marginTop: 10 }}>Pick what matters</h3><p className="muted">Countries or whole regions, beats like politics, business or health, and the kinds of stories you want.</p></div>
            <div className="card"><div className="num">03 · RECEIVE</div><h3 style={{ marginTop: 10 }}>Get your briefing</h3><p className="muted">A daily, weekday or weekly digest, plus instant breaking alerts if you want them. Change or stop it any time.</p></div>
          </div>
          <div className="panel">
            <h2>What you can choose to receive</h2>
            <div className="opts" style={{ marginTop: 14 }}>
              {TYPES.map(([k, l, d]) => (
                <div key={k} className="opt" style={{ cursor: "default" }}><div><b>{l}</b><small>{d}</small></div></div>
              ))}
            </div>
          </div>
          {latest.length > 0 && (
            <div className="panel">
              <div className="step">Live on the network</div>
              <h2>Latest from across the continent</h2>
              <StoryList stories={latest} full={false} />
              <p style={{ marginTop: 18 }}><Link className="btn navy" href="/join">Get stories like these, filtered for you</Link></p>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
