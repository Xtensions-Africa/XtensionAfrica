import { loginWithMagicToken } from "@/lib/portal/auth";
import { setSessionCookie } from "@/lib/portal/session";

export const dynamic = "force-dynamic";

// Emailed sign-in / set-password links land here. GET with a one-time token.
export async function GET(req) {
  const url = new URL(req.url);
  try {
    const token = await loginWithMagicToken(url.searchParams.get("token") || "");
    await setSessionCookie(token);
    return Response.redirect(new URL("/portal/profile?welcome=1", url.origin), 303);
  } catch (e) {
    if (!e.status) throw e;
    return Response.redirect(new URL("/login?e=" + encodeURIComponent(e.message), url.origin), 303);
  }
}
