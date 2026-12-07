import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { updateProfile, deleteAccount, pauseOrResume } from "@/app/actions";
import { Msg } from "@/app/_ui";
import { COUNTRIES, ROLES, MEDIUMS } from "@/lib/taxonomy";

export const metadata = { title: "Account · Xtensions Africa Media Network" };
export const dynamic = "force-dynamic";

export default async function Account({ searchParams }) {
  const sp = await searchParams;
  const u = await currentUser();
  if (!u) redirect("/login");
  return (
    <div className="page"><div className="wrap" style={{ maxWidth: 760 }}>
      <h1 style={{ fontSize: 38 }}>Your account</h1>
      {sp?.saved && <div className="alert ok">Saved.</div>}
      <Msg sp={sp} />
      <form action={updateProfile} className="panel">
        <h2>Profile</h2>
        <p className="small muted">Signed in as <b>{u.email}</b> · member since {u.createdAt.slice(0, 10)}</p>
        <div className="row">
          <div><label className="f">Full name</label><input type="text" name="name" defaultValue={u.name} required /></div>
          <div><label className="f">Organisation</label><input type="text" name="organisation" defaultValue={u.organisation} /></div>
        </div>
        <div className="row">
          <div><label className="f">Affiliation</label><select name="affiliation" defaultValue={u.affiliation}><option>Staff</option><option>Freelance</option><option>Contributor</option><option>Independent creator</option></select></div>
          <div><label className="f">Role</label><select name="role" defaultValue={u.role}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
        </div>
        <div className="row">
          <div><label className="f">Main medium</label><select name="medium" defaultValue={u.medium}>{MEDIUMS.map((r) => <option key={r}>{r}</option>)}</select></div>
          <div><label className="f">Based in</label><select name="country" defaultValue={u.country}><option value="">Outside Africa / prefer not to say</option>{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div>
        </div>
        <label className="f">Phone / WhatsApp</label><input type="text" name="phone" defaultValue={u.phone} />
        <details style={{ marginTop: 18 }}>
          <summary>Change password</summary>
          <div className="row">
            <div><label className="f">Current password</label><input type="password" name="currentPassword" autoComplete="current-password" /></div>
            <div><label className="f">New password</label><input type="password" name="newPassword" minLength={8} autoComplete="new-password" /></div>
          </div>
        </details>
        <p style={{ marginTop: 18 }}><button className="btn navy">Save profile</button></p>
      </form>
      <div className="panel">
        <h2>Your data &amp; consent</h2>
        <p className="small">You agreed to receive briefings on <b>{u.consent?.at?.slice(0, 10)}</b> (consent version {u.consent?.version}). We store your profile and preferences only to send you Network briefings, and we never sell or share them.</p>
        <p style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a className="btn sm ghost" href="/api/me/export">Download my data (JSON)</a>
          <form action={pauseOrResume}><button className="btn sm ghost">{u.status === "paused" ? "Resume briefings" : "Pause all briefings"}</button></form>
        </p>
      </div>
      <form action={deleteAccount} className="panel" style={{ borderColor: "#F5C2C2" }}>
        <h2 style={{ color: "#AC0000" }}>Delete account</h2>
        <p className="small">This permanently erases your account, preferences and consent record. Type <b>DELETE</b> to confirm.</p>
        <input type="text" name="confirm" placeholder="DELETE" style={{ maxWidth: 220 }} />
        <p style={{ marginTop: 12 }}><button className="btn sm">Delete my account</button></p>
      </form>
    </div></div>
  );
}
