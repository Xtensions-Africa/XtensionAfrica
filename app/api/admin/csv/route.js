import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { allSubscribers } from "@/lib/store";

export const dynamic = "force-dynamic";
const q = (v) => `"${String(Array.isArray(v) ? v.join("; ") : v ?? "").replace(/"/g, '""')}"`;
export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const subs = await allSubscribers();
  const cols = ["name", "email", "organisation", "affiliation", "role", "medium", "country", "phone", "status", "createdAt", "consentAt", "consentVersion", "frequency", "countries", "beats", "types", "breakingAlerts", "format", "language"];
  const rows = subs.map((s) => [s.name, s.email, s.organisation, s.affiliation, s.role, s.medium, s.country, s.phone, s.status, s.createdAt, s.consent?.at, s.consent?.version, s.prefs?.frequency, s.prefs?.countries, s.prefs?.beats, s.prefs?.types, s.prefs?.breakingAlerts, s.prefs?.format, s.prefs?.language].map(q).join(","));
  return new NextResponse("﻿" + [cols.join(","), ...rows].join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="xtensions-network-members-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
