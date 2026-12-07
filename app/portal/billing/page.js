import Link from "next/link";
import { forbidden } from "next/navigation";
import { getCtx, load } from "../_ctx";
import { Chip, Flash, gh, formatAccra } from "../_ui";
import { listInvoices, amountDue } from "@/lib/portal/data";

export const dynamic = "force-dynamic";

export default async function Billing({ searchParams }) {
  const sp = await searchParams;
  const { scope, active } = await getCtx();
  if (!scope.memberships.some((m) => m.canSeeBilling)) forbidden();   // real 403
  const [invoices, due] = await load(() => Promise.all([listInvoices(scope), amountDue(scope)]));
  return (
    <>
      <div className="pt-kicker">Billing</div><h1 className="pt-h1">Invoices and payments</h1>
      <Flash sp={sp} />
      <div className="pt-card" style={{ marginBottom: 20 }}><div className="pt-label">Amount due</div><p className="pt-big">{due ? gh(due) : "Nothing due"}</p></div>
      <div className="pt-card">
        {invoices.length ? (
          <table className="pt-table"><thead><tr><th>Invoice</th><th>Issued</th><th>Status</th><th className="r">Total</th></tr></thead><tbody>
            {invoices.map((i) => (
              <tr key={i.id}><td><Link href={`/portal/billing/${i.id}`}>{i.number}</Link></td><td>{i.issued_at ? formatAccra(i.issued_at, { day: "numeric", month: "short", year: "numeric" }) : "-"}</td><td><Chip status={i.status} /></td><td className="r">{gh(i.total_p)}</td></tr>
            ))}
          </tbody></table>
        ) : <p className="pt-empty">No invoices yet.</p>}
      </div>
    </>
  );
}
