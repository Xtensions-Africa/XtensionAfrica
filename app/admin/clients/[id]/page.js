import Link from "next/link";
import { getStaff, load } from "../../_ctx";
import { Chip, formatAccra, gh } from "@/app/portal/_ui";
import { getClient } from "@/lib/portal/admin";

export const dynamic = "force-dynamic";

export default async function Client({ params }) {
  const { id } = await params;
  const { scope } = await getStaff(["admin", "accounts"]);
  const c = await load(() => getClient(scope, id));
  return (
    <>
      <div className="pt-kicker"><Link href="/admin/clients">← Clients</Link></div>
      <h1 className="pt-h1">{c.account.name}</h1>
      <p><Chip>{c.account.type}</Chip><Chip status={c.account.status === "active" ? "confirmed" : "cancelled"}>{c.account.status}</Chip>{c.account.student_verified_at && <Chip status="approved">student verified</Chip>}</p>
      <div className="pt-grid">
        <div className="pt-card"><h2 className="pt-h2">People</h2>{c.members.map((m) => <div className="pt-row" key={m.id}><span><b>{m.name}</b><br /><span className="pt-meta">{m.email}{m.phone ? ` · ${m.phone}` : ""}</span></span><span className="pt-meta">{m.role}{m.can_see_billing ? " · billing" : ""}</span></div>)}</div>
        <div className="pt-card"><h2 className="pt-h2">Creator Pass</h2>{c.passes.length ? c.passes.map((p) => <div className="pt-row" key={p.id}><span>{p.credits_total - p.credits_used} of {p.credits_total} left</span><span className="pt-meta">{p.expires_at ? formatAccra(p.expires_at, { day: "numeric", month: "short", year: "numeric" }) : ""}</span></div>) : <p className="pt-empty">None.</p>}</div>
      </div>
      <div className="pt-card" style={{ marginBottom: 16 }}><h2 className="pt-h2">Bookings</h2>{c.bookings.length ? c.bookings.map((b) => <div className="pt-row" key={b.id}><span>{formatAccra(b.starts_at)} · {b.service_name}</span><span><Chip status={b.status} /> {b.price_basis === "pass" ? "Pass" : gh(b.price_p)}</span></div>) : <p className="pt-empty">None.</p>}</div>
      <div className="pt-card"><h2 className="pt-h2">Invoices</h2>{c.invoices.length ? c.invoices.map((i) => <div className="pt-row" key={i.id}><span>{i.number} · {i.kind}</span><span><Chip status={i.status} /> {gh(i.total_p)}</span></div>) : <p className="pt-empty">None.</p>}</div>
    </>
  );
}
