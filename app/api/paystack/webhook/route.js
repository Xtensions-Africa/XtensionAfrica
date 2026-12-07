import { handleWebhook } from "@/lib/portal/payments";

export const dynamic = "force-dynamic";

// Paystack posts here. Must read the raw body: the signature covers the exact bytes.
export async function POST(req) {
  const raw = await req.text();
  try {
    const out = await handleWebhook(raw, req.headers.get("x-paystack-signature"));
    return Response.json({ ok: true, ...out });
  } catch (e) {
    if (e.status === 401 || e.status === 400) return Response.json({ ok: false }, { status: e.status });
    console.error("paystack webhook error", e);
    return Response.json({ ok: false }, { status: 500 });   // non-2xx makes Paystack retry
  }
}
