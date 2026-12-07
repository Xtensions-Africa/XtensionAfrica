import { getCtx, load } from "../_ctx";
import { Chip, Flash, SERVICE_LABEL } from "../_ui";
import { getProfile, CONSENT_PURPOSES } from "@/lib/portal/profile";
import { latestVerification } from "@/lib/portal/verification";
import { SELF_SERVE } from "@/lib/portal/accounts";
import { query } from "@/lib/portal/db";
import { saveProfile, consentAction, passwordAction, verifyStudentAction, addServiceAction, removeServiceAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function Profile({ searchParams }) {
  const sp = await searchParams;
  const { scope, user, active } = await getCtx();
  const p = await load(() => getProfile(user.id));
  const acct = (await query("SELECT type,student_verified_at FROM accounts WHERE id=$1", [active.accountId])).rows[0];
  const verification = acct.type === "student" ? await latestVerification(scope, active.accountId) : null;
  const isOwner = active.role === "owner";
  const on = [...active.services];
  return (
    <>
      <div className="pt-kicker">Account</div><h1 className="pt-h1">Profile and services</h1>
      <Flash sp={sp} />
      {sp.welcome && !p.has_password && <div className="pt-ok">Welcome! Your payment went through. Set a password below so you can sign in next time.</div>}

      <div className="pt-card" style={{ marginBottom: 20 }}>
        <h2 className="pt-h2">Your services</h2>
        <p className="pt-meta">You can switch services on or off, but you always keep at least one.</p>
        {SELF_SERVE.map((s) => (
          <div className="pt-row" key={s} style={{ alignItems: "center" }}>
            <span><b>{SERVICE_LABEL[s]}</b> {active.services.has(s) && <Chip status="confirmed">On</Chip>}</span>
            {isOwner && (
              <form action={active.services.has(s) ? removeServiceAction : addServiceAction}>
                <input type="hidden" name="accountId" value={active.accountId} /><input type="hidden" name="service" value={s} />
                <button className={`pt-btn sm ${active.services.has(s) ? "ghost" : "navy"}`} disabled={active.services.has(s) && on.length === 1} title={active.services.has(s) && on.length === 1 ? "Keep at least one service" : ""}>{active.services.has(s) ? "Remove" : "Add"}</button>
              </form>
            )}
          </div>
        ))}
        {!isOwner && <p className="pt-meta">Only the account owner can change services.</p>}
      </div>

      <div className="pt-card" style={{ marginBottom: 20 }}>
        <h2 className="pt-h2">Your details</h2>
        <form action={saveProfile} className="pt-form">
          <label className="f">Name</label><input type="text" name="name" defaultValue={p.name} required />
          <label className="f">Email</label><input type="email" value={p.email} disabled readOnly />
          <label className="f">Phone / mobile money number</label><input type="text" name="phone" defaultValue={p.phone || ""} />
          <label className="f">Send me notifications by</label>
          <select name="notifyChannel" defaultValue={p.notify_channel}><option value="email">Email</option><option value="sms">SMS (needs a phone number)</option></select>
          <p style={{ marginTop: 14 }}><button className="pt-btn navy sm">Save</button></p>
        </form>
      </div>

      {acct.type === "student" && (
        <div className="pt-card" style={{ marginBottom: 20 }}>
          <h2 className="pt-h2">Student verification</h2>
          {acct.student_verified_at ? <p><Chip status="approved">Verified</Chip> You get the student price on bookings.</p> : (<>
            <p className="pt-meta">Verify to unlock the student price. Until then, bookings are charged at the standard price.</p>
            {verification?.status === "pending" && <p><Chip status="pending">Waiting for review</Chip></p>}
            {verification?.status === "rejected" && <p className="pt-err">Not approved: {verification.note}. You can send it again below.</p>}
            {verification?.status !== "pending" && isOwner && (
              <form action={verifyStudentAction} className="pt-form">
                <input type="hidden" name="accountId" value={active.accountId} />
                <label className="f">University email (e.g. @st.ug.edu.gh)</label><input type="email" name="universityEmail" />
                <label className="f">…or upload your student ID (JPG, PNG or PDF, under 8 MB)</label><input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" />
                <p style={{ marginTop: 14 }}><button className="pt-btn navy sm">Send for review</button></p>
              </form>
            )}
          </>)}
        </div>
      )}

      <div className="pt-card" style={{ marginBottom: 20 }}>
        <h2 className="pt-h2">Consent</h2>
        <p className="pt-meta">We use your details to run your account, bookings and payments. Beyond that, only with your say-so. Change your mind any time.</p>
        {Object.entries(CONSENT_PURPOSES).map(([k, label]) => {
          const granted = p.consents[k]?.granted;
          return (
            <form action={consentAction} className="pt-row" key={k} style={{ alignItems: "center" }}>
              <span>{label}</span>
              <input type="hidden" name="purpose" value={k} /><input type="hidden" name="grant" value={granted ? "no" : "yes"} />
              <button className={`pt-btn sm ${granted ? "ghost" : "navy"}`}>{granted ? "Withdraw" : "Allow"}</button>
            </form>
          );
        })}
      </div>

      <div className="pt-card">
        <h2 className="pt-h2">{p.has_password ? "Change password" : "Set a password"}</h2>
        <form action={passwordAction} className="pt-form">
          {p.has_password && <><label className="f">Current password</label><input type="password" name="current" autoComplete="current-password" required /></>}
          <label className="f">New password (8+ characters)</label><input type="password" name="next" minLength={8} autoComplete="new-password" required />
          <p style={{ marginTop: 14 }}><button className="pt-btn navy sm">Save password</button></p>
        </form>
      </div>
    </>
  );
}
