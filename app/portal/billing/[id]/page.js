import Link from "next/link";
import { getCtx, load } from "../../_ctx";
import { Chip, Flash, PayChoice, gh, formatAccra } from "../../_ui";
import { getInvoiceDetail } from "@/lib/portal/data";
import { payInvoiceAction } from "../../actions";
import { reconcilePayment } from "@/lib/portal/payments";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { scope } = await getCtx();
  // Back from Paystack: ask Paystack (server to server) rather than believing the browser. The webhook is still the source of truth.
  if (sp.paid && /^XA-[0-9a-f]+$/.test(sp.paid)) await reconcilePayment(sp.paid).catch(() => null);
  const inv = await load(() => getInvoiceDetail(scope, id));
  const paid = inv.payments.filter((p) => p.status === "succeeded").reduce((s, p) => s + p.amount_p, 0);
  const owing = inv.total_p - paid;
  const payable = ["issued", "part_paid", "overdue"].includes(inv.status) && owing > 0;
  return (
    <>
      <div className="pt-kicker"><Link href="/portal/billing">← Billing</Link></div>
      <h1 className="pt-h1">Invoice {inv.number}</h1>
      <Flash sp={sp} />
      <div className="pt-card" style={{ marginBottom: 20 }}>
        <p><Chip status={inv.status} /> <span className="pt-meta">Issued {inv.issued_at ? formatAccra(inv.issued_at, { day: "numeric", month: "short", year: "numeric" }) : "-"}</span></p>
        <table className="pt-table"><thead><tr><th>Description</th><th className="r">Qty</th><th className="r">Amount</th></tr></thead><tbody>
          {inv.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="r">{l.qty}</td><td className="r">{gh(l.qty * l.unit_p)}</td></tr>)}
          <tr><td colSpan="2" className="r"><b>Total</b></td><td className="r"><b>{gh(inv.total_p)}</b></td></tr>
          <tr><td colSpan="2" className="r">Paid</td><td className="r">{gh(paid)}</td></tr>
          <tr><td colSpan="2" className="r"><b>Balance</b></td><td className="r"><b>{gh(Math.max(0, owing))}</b></td></tr>
        </tbody></table>
        <p style={{ marginTop: 14 }}><a className="pt-btn ghost sm" href={`/portal/billing/${inv.id}/receipt`}>Download PDF {inv.status === "paid" ? "receipt" : "invoice"}</a></p>
      </div>
      {payable && (
        <div className="pt-card gold" style={{ marginBottom: 20 }}>
          <h2 className="pt-h2">Pay {gh(owing)}</h2>
          <form action={payInvoiceAction} className="pt-form"><input type="hidden" name="invoiceId" value={inv.id} /><PayChoice /><button className="pt-btn">Pay {gh(owing)}</button></form>
        </div>
      )}
      {inv.payments.length > 0 && (
        <div className="pt-card"><h2 className="pt-h2">Payments</h2>
          {inv.payments.map((p) => <div className="pt-row" key={p.id}><span>{p.channel === "momo" ? "Mobile money" : "Card"} · {p.reference}</span><span><Chip status={p.status} /> {gh(p.amount_p)}</span></div>)}
        </div>
      )}
    </>
  );
}
