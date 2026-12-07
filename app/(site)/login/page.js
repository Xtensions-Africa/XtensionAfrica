import Link from "next/link";
import { login, requestReset, completeReset } from "@/app/actions";
import { Msg } from "@/app/_ui";

export const metadata = { title: "Sign in · Xtensions Africa Media Network" };

export default async function Login({ searchParams }) {
  const sp = await searchParams;
  if (sp?.reset) {
    return (
      <div className="page"><div className="wrap narrow">
        <h1 style={{ fontSize: 36 }}>Choose a new password</h1>
        <Msg sp={sp} />
        <form action={completeReset} className="panel">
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
      <form action={login} className="panel">
        <label className="f">Email</label><input type="email" name="email" required autoComplete="email" />
        <label className="f">Password</label><input type="password" name="password" required autoComplete="current-password" />
        <p style={{ marginTop: 18 }}><button className="btn">Sign in</button></p>
        <p className="small muted">New here? <Link href="/join">Create a free account</Link></p>
      </form>
      <details className="panel">
        <summary>Forgotten your password?</summary>
        <form action={requestReset} style={{ marginTop: 12 }}>
          <label className="f">Your account email</label><input type="email" name="email" required />
          <p style={{ marginTop: 14 }}><button className="btn sm navy">Send reset link</button></p>
        </form>
      </details>
    </div></div>
  );
}
