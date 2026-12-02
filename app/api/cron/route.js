import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/auth";
import { ingestAll } from "@/lib/ingest";
import { runDigests, sendBreakingAlerts } from "@/lib/digest";
import { logRun } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron calls this daily with "Authorization: Bearer $CRON_SECRET".
// An external scheduler can call /api/cron?task=ingest&key=CRON_SECRET every 15–30 min for faster breaking alerts.
export async function GET(req) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const task = new URL(req.url).searchParams.get("task") || "all";
  const out = {};
  if (task === "ingest" || task === "all") {
    const r = await ingestAll();
    const a = await sendBreakingAlerts(r.fresh);
    out.ingest = { added: r.added, feedsOk: `${r.ok}/${r.feeds}`, breaking: r.breaking, alertRecipients: a.recipients, ms: r.ms, failed: r.failed.slice(0, 10) };
    await logRun({ task: "ingest (scheduled)", added: r.added, feedsOk: out.ingest.feedsOk, breaking: r.breaking, alertRecipients: a.recipients, ms: r.ms });
  }
  if (task === "digest" || task === "all") {
    out.digest = await runDigests({ send: true });
    await logRun({ task: "digest (scheduled)", ...out.digest });
  }
  return NextResponse.json({ ok: true, ...out });
}
