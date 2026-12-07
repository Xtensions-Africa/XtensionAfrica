import Link from "next/link";
import { signup } from "@/app/actions";
import { Msg } from "@/app/_ui";
import { COUNTRIES, ROLES, MEDIUMS } from "@/lib/taxonomy";

export const metadata = { title: "Join · Xtensions Africa Media Network" };

export default async function Join({ searchParams }) {
  const sp = await searchParams;
  return (
    <div className="page"><div className="wrap narrow">
      <div className="step">Step 1 of 2 · Your account</div>
      <h1 style={{ fontSize: 38 }}>Join the Media Network</h1>
      <p className="muted">Free for journalists, editors, producers, bloggers and creators. Next, you'll choose your countries, beats and how often you hear from us.</p>
      <Msg sp={sp} />
      <form action={signup} className="panel">
        <label className="f">Full name *</label>
        <input type="text" name="name" required autoComplete="name" />
        <div className="row">
          <div><label className="f">Work email *</label><input type="email" name="email" required autoComplete="email" /></div>
          <div><label className="f">Password * <span className="muted">(8+ characters)</span></label><input type="password" name="password" minLength={8} required autoComplete="new-password" /></div>
        </div>
        <div className="row">
          <div><label className="f">Organisation</label><input type="text" name="organisation" placeholder="e.g. Daily Graphic, or Freelance" /></div>
          <div><label className="f">Affiliation</label>
            <select name="affiliation" defaultValue="Staff"><option>Staff</option><option>Freelance</option><option>Contributor</option><option>Independent creator</option></select></div>
        </div>
        <div className="row">
          <div><label className="f">Role</label><select name="role" defaultValue="Reporter">{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
          <div><label className="f">Main medium</label><select name="medium" defaultValue="Online">{MEDIUMS.map((r) => <option key={r}>{r}</option>)}</select></div>
        </div>
        <div className="row">
          <div><label className="f">Country you're based in</label>
            <select name="country" defaultValue=""><option value="">Outside Africa / prefer not to say</option>{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div>
          <div><label className="f">Phone / WhatsApp <span className="muted">(optional)</span></label><input type="text" name="phone" placeholder="+233 …" /></div>
        </div>
        <input type="text" name="website" tabIndex={-1} autoComplete="off" style={{ position: "absolute", left: -9999 }} aria-hidden="true" />
        <label className="opt" style={{ marginTop: 20 }}>
          <input type="checkbox" name="consent" value="yes" required />
          <div><b>I'd like to receive news digests and alerts</b>
            <small>I agree to receive news digests and alerts from the Xtensions Africa Media Network and for Xtensions Africa to store my details for that purpose. I can unsubscribe or delete my data at any time. See the <Link href="/privacy">privacy notice</Link>.</small></div>
        </label>
        <p style={{ marginTop: 22 }}><button className="btn">Create account &amp; choose my news →</button></p>
        <p className="small muted">Already a member? <Link href="/login">Sign in</Link></p>
      </form>
    </div></div>
  );
}
