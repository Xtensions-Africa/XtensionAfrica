import { requireScope } from "@/lib/portal/session";
import { getInvoiceDetail } from "@/lib/portal/data";
import { buildReceiptPdf } from "@/lib/portal/receipt";

export const dynamic = "force-dynamic";

// PDF receipt/invoice. Access goes through getInvoiceDetail: account scope + billing permission.
export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    const detail = await getInvoiceDetail(await requireScope(), id);
    return new Response(buildReceiptPdf(detail), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${detail.number}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return new Response(e.status ? e.message : "Server error", { status: e.status || 500 });
  }
}
