import Link from "next/link";
import { login, completeReset } from "@/app/actions";
import { unifiedLogin, requestReset, completePortalReset, requestMagicLink, requestCode, submitCode } from "@/app/auth-actions";
import { portalEnabled } from "@/lib/legacy-bridge";
import { Msg } from "@/app/_ui";

export const metadata = { title: "Sign in · Xtensions Africa Media Network" };

export default async function Login({ searchParams }) {
  const sp = await searchParams;
  const portal = portalEnabled();
  const doLogin = portal ? unifiedLogin : login;
  const doReset = portal ? requestReset : (await import("@/app/actions")).requestReset;
  if (sp?.reset) {
    return (
      <div className="page"><div className="wrap narrow">
        <h1 style={{ fontSize: 36 }}>Choose a new password</h1>
        <Msg sp={sp} />
        <form action={portal && !String(sp.reset).includes(".") ? completePortalReset : completeReset} className="panel">
          <input type="hidden" name="token" value={sp.reset} />
          <label className="f">New password</label><input type="password" name="password" minLength={8} required autoComplete="new-password" />
          <p style={{ marginTop: 18 }}><button className="btn">Save and sign in</button></p>
        </form>
      </div></div>
    );
  }
  return (
    <div className="page"><div className="wrap narrow">
      <h1 style={{ fontSize: 38 }}>Welcome back</h1>
      <Msg sp={sp} />
      {sp?.sent === "1" && <div className="alert ok">If that email has an account, a reset link is on its way.</div>}
      {sp?.sent === "0" && <div className="alert info">Password reset by email isn't switched on yet. Email mkoranteng@xtensions.live and we'll help you get back in.</div>}
      <form action={doLogin} className="panel">
        <input type="hidden" name="next" value={sp?.next || ""} />
        <label className="f">Email</label><input type="email" name="email" required autoComplete="email" />
        <label className="f">Password</label><input type="password" name="password" required autoComplete="current-password" />
        <p style={{ marginTop: 18 }}><button className="btn">Sign in</button></p>
        <p className="small muted">New here? <Link href="/join">Create a free account</Link></p>
      </form>
      {portal && (
        <>
          {sp?.mode === "link" && <div className="alert ok">If that email has an account, a sign-in link is on its way.</div>}
          {sp?.mode === "code" ? (
            <form action={submitCode} className="panel">
              <input type="hidden" name="email" value={sp.email || ""} />
              <label className="f">Enter the 6-digit code we emailed to {sp.email}</label>
              <input type="text" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" />
              <p style={{ marginTop: 14 }}><button className="btn sm navy">Sign in with code</button></p>
            </form>
          ) : (
            <details className="panel">
              <summary>Sign in without a password</summary>
              <form action={requestMagicLink} style={{ marginTop: 12 }}>
                <label className="f">Email me a sign-in link</label><input type="email" name="email" required />
                <p style={{ marginTop: 14 }}><button className="btn sm navy">Send link</button></p>
              </form>
              <form action={requestCode} style={{ marginTop: 18 }}>
                <label className="f">Or email me a one-time code</label><input type="email" name="email" required />
                <p style={{ marginTop: 14 }}><button className="btn sm ghost">Send code</button></p>
              </form>
            </details>
          )}
        </>
      )}
      <details className="panel">
        <summary>Forgotten your password?</summary>
        <form action={doReset} style={{ marginTop: 12 }}>
          <label className="f">Your account email</label><input type="email" name="email" required />
          <p style={{ marginTop: 14 }}><button className="btn sm navy">Send reset link</button></p>
        </form>
      </details>
    </div></div>
  );
}
