import { currentPortalUser } from "@/lib/portal/session";
import { resolveDownload, readBytes } from "@/lib/portal/files";

export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const q = new URL(req.url).searchParams;
    const user = await currentPortalUser();
    const f = await resolveDownload({ id, exp: q.get("exp"), u: q.get("u"), sig: q.get("sig") }, user?.id);
    const bytes = await readBytes(f.storage_key);
    if (!bytes) return new Response("Not found", { status: 404 });
    const ext = f.storage_key.split(".").pop();
    const type = { jpg: "image/jpeg", png: "image/png", pdf: "application/pdf" }[ext] || "application/octet-stream";
    return new Response(bytes, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${f.id}.${ext}"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    return new Response(e.status ? e.message : "Server error", { status: e.status || 500 });
  }
}
