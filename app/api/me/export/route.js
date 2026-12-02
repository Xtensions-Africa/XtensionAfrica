import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export async function GET() {
  const u = await currentUser();
  if (!u) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { passwordHash, ...data } = u;
  return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), controller: "Xtensions Africa, 11 Purple Street, Accra", ...data }, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="xtensions-network-my-data.json"` },
  });
}
