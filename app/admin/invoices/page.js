import Link from "next/link";
import { getStaff, load } from "../_ctx";
import { Chip, Flash, formatAccra, gh } from "@/app/portal/_ui";
import { listInvoicesAdmin, collectionsSummary } from "@/lib/portal/admin";
import { remindAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function AdminInvoices({ searchParams }) {
  const sp = await searchParams;
  const { scope } = await getStaff(["admin", "accounts"]);
  const [rows, sum] = await load(() => Promise.all([listInvoicesAdmin(scope, { status: sp.status || undefined, kind: sp.kind || undefined }), collectionsSummary(scope)]));
  return (
    <>
      <div className="pt-kicker">Accounts</div><h1 className="pt-h1">Invoices and collections</h1>
      <Flash sp={sp} />
      <div className="pt-grid">
        <div className="pt-card"><div className="pt-label">Outstanding</div><p className="pt-big">{gh(sum.outstanding_p)}</p></div>
        <div className="pt-card gold"><div className="pt-label">Overdue</div><p className="pt-big">{sum.overdue_count} · {gh(sum.overdue_p)}</p></div>
        <div className="pt-card"><div className="pt-label">Deposits not yet paid</div><p className="pt-big">{sum.open_deposits}</p></div>
      </div>
      <form method="get" className="pt-form" style={{ display: "flex", gap: 10, marginBottom: 12, alignItems: "end" }}>
        <div><label className="f">Status</label><select name="status" defaultValue={sp.status || ""}><option value="">All</option>{["issued", "part_paid", "overdue", "paid", "void"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></div>
        <div><label className="f">Kind</label><select name="kind" defaultValue={sp.kind || ""}><option value="">All</option>{["booking", "deposit", "pass"].map((s) => <option key={s}>{s}</option>)}</select></div>
        <button className="pt-btn ghost sm">Filter</button>
      </form>
      <div className="pt-card"><table className="pt-table"><thead><tr><th>Invoice</th><th>Client</th><th>Kind</th><th>Status</th><th>Due</th><th className="r">Total</th><th className="r">Paid</th><th></th></tr></thead><tbody>
        {rows.map((i) => (
          <tr key={i.id}><td>{i.number}</td><td><Link href={`/admin/clients/${i.account_id}`}>{i.account_name}</Link></td><td>{i.kind}</td><td><Chip status={i.status} /></td>
            <td>{i.due_at ? formatAccra(i.due_at, { day: "numeric", month: "short" }) : "-"}</td><td className="r">{gh(i.total_p)}</td><td className="r">{gh(i.paid_p)}</td>
            <td>{["issued", "part_paid", "overdue"].includes(i.status) && <form action={remindAction}><input type="hidden" name="id" value={i.id} /><button className="pt-btn ghost sm">Send reminder</button></form>}</td></tr>
        ))}
      </tbody></table>{!rows.length && <p className="pt-empty">No invoices match.</p>}</div>
    </>
  );
}
