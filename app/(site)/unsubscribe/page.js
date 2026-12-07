import Link from "next/link";
import { unsubscribe } from "@/app/actions";
import { readLinkToken } from "@/lib/auth";
import { getSubscriber } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Unsubscribe · Xtensions Africa Media Network" };

export default async function Unsub({ searchParams }) {
  const sp = await searchParams;
  if (sp?.done) {
    const msg = { paused: "You're unsubscribed. We won't email you again unless you sign in and resume.", deleted: "Your account and all your data have been deleted.", invalid: "That link isn't valid any more. If you still receive emails, reply to one with UNSUBSCRIBE." }[sp.done];
    return <div className="page"><div className="wrap narrow"><h1 style={{ fontSize: 36 }}>Done</h1><div className="alert ok">{msg}</div><Link href="/">Back to the Media Network</Link></div></div>;
  }
  const key = readLinkToken(sp?.t);
  const s = key && (await getSubscriber(key));
  if (!s) return <div className="page"><div className="wrap narrow"><h1 style={{ fontSize: 36 }}>Link not recognised</h1><p className="muted">This unsubscribe link is invalid or the account no longer exists.</p></div></div>;
  return (
    <div className="page"><div className="wrap narrow">
      <h1 style={{ fontSize: 36 }}>Stop your briefings?</h1>
      <p className="muted">For <b>{s.email}</b>. You can also <Link href="/preferences">adjust what you receive</Link> instead, for example switching to a weekly round-up.</p>
      <form action={unsubscribe} className="panel">
        <input type="hidden" name="t" value={sp.t} />
        <label className="opt"><input type="radio" name="mode" value="pause" defaultChecked /><div><b>Unsubscribe from all emails</b><small>Keep my account so I can come back later</small></div></label>
        <label className="opt" style={{ marginTop: 10 }}><input type="radio" name="mode" value="delete" /><div><b>Unsubscribe and delete all my data</b><small>Permanently erase my account and preferences</small></div></label>
        <p style={{ marginTop: 18 }}><button className="btn">Confirm</button></p>
      </form>
    </div></div>
  );
}
