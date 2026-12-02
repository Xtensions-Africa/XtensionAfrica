import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, isAdmin } from "@/lib/auth";
import { getDigestDay, day, getSubscriber, recentStories } from "@/lib/store";
import { renderDigest, storiesByIds, pickFor } from "@/lib/digest";

export const dynamic = "force-dynamic";
export const metadata = { title: "Digest · Xtensions Africa Media Network" };

// Shows a saved digest for the signed-in member, or (admin) a live preview for any subscriber.
export default async function Digest({ searchParams }) {
  const sp = await searchParams;
  let sub = await currentUser();
  let items = [];
  let date = sp?.d || day();
  if (sp?.preview && (await isAdmin())) {
    sub = await getSubscriber(sp.preview);
    if (!sub) redirect("/admin");
    items = pickFor(sub, await recentStories(sub.prefs?.frequency === "weekly" ? 168 : 24));
    date = day();
  } else {
    if (!sub) redirect("/login");
    const rec = await getDigestDay(date);
    const ids = rec.users?.[sub.key]?.ids || [];
    items = await storiesByIds(ids);
  }
  if (!items.length) {
    return <div className="page"><div className="wrap narrow"><h1 style={{ fontSize: 34 }}>No digest for that day</h1><p className="muted">Nothing matched your preferences, or the digest hasn't run yet.</p><Link className="btn" href="/dashboard">Back to my feed</Link></div></div>;
  }
  const { subject, html } = renderDigest(sub, items, { date });
  return (
    <div className="page"><div className="wrap" style={{ maxWidth: 760 }}>
      <p className="small muted"><Link href={sp?.preview ? "/admin" : "/dashboard"}>← Back</Link> · {sp?.preview ? `Admin preview for ${sub.email}` : "Your digest"}</p>
      <h2 style={{ fontSize: 20 }}>{subject}</h2>
      <iframe className="digestframe" srcDoc={html} title="Digest" sandbox="allow-popups allow-popups-to-escape-sandbox" />
    </div></div>
  );
}
