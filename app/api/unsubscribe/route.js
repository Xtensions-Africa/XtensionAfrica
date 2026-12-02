import { NextResponse } from "next/server";
import { readLinkToken } from "@/lib/auth";
import { getSubscriber, saveSubscriber } from "@/lib/store";

// RFC 8058 one-click unsubscribe (List-Unsubscribe-Post) from mail clients.
export async function POST(req) {
  const key = readLinkToken(new URL(req.url).searchParams.get("t"));
  const s = key && (await getSubscriber(key));
  if (s) { s.status = "paused"; s.unsubscribedAt = new Date().toISOString(); await saveSubscriber(s); }
  return NextResponse.json({ ok: !!s });
}

export async function GET(req) {
  const t = new URL(req.url).searchParams.get("t") || "";
  return NextResponse.redirect(new URL(`/unsubscribe?t=${encodeURIComponent(t)}`, req.url));
}
