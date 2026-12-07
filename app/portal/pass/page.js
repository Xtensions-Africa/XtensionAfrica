import { getCtx, load } from "../_ctx";
import { Flash, NeedService, PayChoice, formatAccra, gh } from "../_ui";
import { passSummary } from "@/lib/portal/passes";
import { getSettings } from "@/lib/portal/settings";
import { buyPassAction } from "../actions";
import { query } from "@/lib/portal/db";

export const dynamic = "force-dynamic";

export default async function PassPage({ searchParams }) {
  const sp = await searchParams;
  const { active } = await getCtx();
  if (!active.services.has("studio")) return <NeedService service="studio" accountId={active.accountId} />;
  const [sum, s] = await load(() => Promise.all([passSummary([active.accountId]), getSettings()]));
  const p = sum[0];
  const history = (await query("SELECT credits_total,credits_used,expires_at FROM creator_passes WHERE account_id=$1 ORDER BY expires_at DESC NULLS LAST", [active.accountId])).rows;
  return (
    <>
      <div className="pt-kicker">Studio 105.7</div><h1 className="pt-h1">Creator Pass</h1>
      <Flash sp={sp} />
      <div className="pt-grid">
        <div className="pt-card">
          <div className="pt-label">Your credits</div>
          {p && p.credits_left > 0 ? (<>
            <p className="pt-big">{p.credits_left} of {p.credits_total} left</p>
            <div className="pt-bar"><i style={{ width: `${(p.credits_left / p.credits_total) * 100}%` }} /></div>
            <p className="pt-meta">Next expiry {p.next_expiry ? formatAccra(p.next_expiry, { day: "numeric", month: "short", year: "numeric" }) : "none"}</p>
          </>) : <p className="pt-big">No credits yet</p>}
          <p className="pt-meta">One credit books one session. Use it when you book.</p>
        </div>
        <div className="pt-card gold">
          <div className="pt-label">Buy a pass</div>
          <p className="pt-big">{s.pass_credits} sessions · {gh(s.pass_price_p)}</p>
          <p className="pt-meta">Valid for {s.pass_valid_days} days from purchase.</p>
          {active.canSeeBilling ? (
            <form action={buyPassAction} className="pt-form"><input type="hidden" name="accountId" value={active.accountId} /><PayChoice /><button className="pt-btn">Buy Creator Pass</button></form>
          ) : <p className="pt-meta">Ask your account owner to buy it.</p>}
        </div>
      </div>
      {history.length > 0 && (
        <div className="pt-card"><h2 className="pt-h2">Your passes</h2>
          {history.map((h, i) => <div className="pt-row" key={i}><span>{h.credits_total - h.credits_used} of {h.credits_total} credits left</span><span className="pt-meta">{h.expires_at ? (new Date(h.expires_at) < new Date() ? "Expired " : "Expires ") + formatAccra(h.expires_at, { day: "numeric", month: "short", year: "numeric" }) : "No expiry"}</span></div>)}
        </div>
      )}
    </>
  );
}
