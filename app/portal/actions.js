"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireScope } from "@/lib/portal/session";
import { addService, removeService } from "@/lib/portal/accounts";
import { bookForClient, cancelBooking, rescheduleBooking } from "@/lib/portal/bookings";
import { bookWithPass } from "@/lib/portal/passes";
import { payForBooking, purchasePass } from "@/lib/portal/checkout";
import { startPayment } from "@/lib/portal/payments";
import { attachRunSheet } from "@/lib/portal/runsheet";
import { submitVerification } from "@/lib/portal/verification";
import { updateProfile, setConsent, setPassword } from "@/lib/portal/profile";
import { ensureLegacySubscriber } from "@/lib/legacy-bridge";

const str = (fd, k, max = 200) => String(fd.get(k) || "").trim().slice(0, max);
const isRedirect = (e) => String(e?.digest || "").startsWith("NEXT_REDIRECT");
const go = (path, key, msg) => redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}`);

/** Run an action; show service-layer errors on the page instead of crashing. */
async function act(backTo, fn) {
  try { return await fn(); }
  catch (e) {
    if (isRedirect(e)) throw e;
    if (e?.status && e.status < 500) go(backTo, "e", e.message);
    console.error("portal action failed", e);
    go(backTo, "e", "Something went wrong on our side. Please try again.");
  }
}
const file = async (fd, k) => {
  const f = fd.get(k);
  if (!f || typeof f === "string" || !f.size) return null;
  return { bytes: Buffer.from(await f.arrayBuffer()), contentType: f.type };
};

export async function switchAccount(fd) {
  (await cookies()).set("xp_acct", str(fd, "accountId", 60), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 86400 });
  redirect("/portal");
}

export async function addServiceAction(fd) {
  await act("/portal/profile", async () => {
    const scope = await requireScope();
    const service = str(fd, "service", 30);
    await addService(scope, str(fd, "accountId", 60), service);
    if (service === "media_network") await ensureLegacySubscriber(scope.user.id);   // so they receive the digest
  });
  revalidatePath("/portal", "layout");
  redirect("/portal/profile?ok=" + encodeURIComponent("Service added."));
}

export async function removeServiceAction(fd) {
  await act("/portal/profile", async () => removeService(await requireScope(), str(fd, "accountId", 60), str(fd, "service", 30)));
  revalidatePath("/portal", "layout");
  redirect("/portal/profile?ok=" + encodeURIComponent("Service removed."));
}

export async function bookNew(fd) {
  const back = `/portal/bookings/new?service=${str(fd, "serviceId", 60)}&date=${str(fd, "date", 12)}`;
  const dest = await act(back, async () => {
    const scope = await requireScope();
    const input = { serviceId: str(fd, "serviceId", 60), startsAt: new Date(str(fd, "startsAt", 40)), guests: Number(fd.get("guests") || 0) };
    if (isNaN(input.startsAt)) { const { badRequest } = await import("@/lib/portal/errors"); throw badRequest("Pick a time slot"); }
    const accountId = str(fd, "accountId", 60), pay = str(fd, "pay", 10);
    if (pay === "pass") return `/portal/bookings/${(await bookWithPass(scope, accountId, input)).id}?ok=${encodeURIComponent("Booked with your Creator Pass.")}`;
    const b = await bookForClient(scope, accountId, input);
    try { return (await payForBooking(scope, b.id, { channel: pay })).authorizationUrl; }
    catch (e) {   // slot is held; let them retry payment from the booking page
      console.error("payment start failed", e);
      return `/portal/bookings/${b.id}?e=${encodeURIComponent("We held your slot but couldn't start the payment. Try 'Pay now' below.")}`;
    }
  });
  redirect(dest);
}

export async function payBooking(fd) {
  const id = str(fd, "bookingId", 60);
  const url = await act(`/portal/bookings/${id}`, async () => (await payForBooking(await requireScope(), id, { channel: str(fd, "channel", 10) })).authorizationUrl);
  redirect(url);
}

export async function cancelBookingAction(fd) {
  const id = str(fd, "bookingId", 60);
  await act(`/portal/bookings/${id}`, async () => cancelBooking(await requireScope(), id, { reason: str(fd, "reason", 200) }));
  redirect(`/portal/bookings/${id}?ok=${encodeURIComponent("Booking cancelled.")}`);
}

export async function rescheduleAction(fd) {
  const id = str(fd, "bookingId", 60);
  await act(`/portal/bookings/${id}`, async () => rescheduleBooking(await requireScope(), id, new Date(str(fd, "startsAt", 40))));
  redirect(`/portal/bookings/${id}?ok=${encodeURIComponent("Booking moved.")}`);
}

export async function runSheetAction(fd) {
  const id = str(fd, "bookingId", 60);
  await act(`/portal/bookings/${id}`, async () => {
    const up = await file(fd, "file");
    if (!up) { const { badRequest } = await import("@/lib/portal/errors"); throw badRequest("Choose a file to upload"); }
    await attachRunSheet(await requireScope(), id, up);
  });
  redirect(`/portal/bookings/${id}?ok=${encodeURIComponent("Run sheet uploaded.")}`);
}

export async function buyPassAction(fd) {
  const url = await act("/portal/pass", async () => (await purchasePass(await requireScope(), str(fd, "accountId", 60), { channel: str(fd, "channel", 10) })).authorizationUrl);
  redirect(url);
}

export async function payInvoiceAction(fd) {
  const id = str(fd, "invoiceId", 60);
  const url = await act(`/portal/billing/${id}`, async () => (await startPayment(await requireScope(), id, { channel: str(fd, "channel", 10) })).authorizationUrl);
  redirect(url);
}

export async function saveProfile(fd) {
  await act("/portal/profile", async () => updateProfile((await requireScope()).user.id, { name: str(fd, "name", 120), phone: str(fd, "phone", 40), notifyChannel: str(fd, "notifyChannel", 10) }));
  redirect("/portal/profile?ok=" + encodeURIComponent("Profile saved."));
}

export async function consentAction(fd) {
  await act("/portal/profile", async () => setConsent((await requireScope()).user.id, str(fd, "purpose", 30), fd.get("grant") === "yes"));
  redirect("/portal/profile?ok=" + encodeURIComponent("Preference saved."));
}

export async function passwordAction(fd) {
  await act("/portal/profile", async () => setPassword((await requireScope()).user.id, { current: String(fd.get("current") || ""), next: String(fd.get("next") || "") }));
  redirect("/portal/profile?ok=" + encodeURIComponent("Password saved."));
}

export async function verifyStudentAction(fd) {
  await act("/portal/profile", async () => submitVerification(await requireScope(), str(fd, "accountId", 60), { universityEmail: str(fd, "universityEmail", 160), upload: await file(fd, "file") }));
  redirect("/portal/profile?ok=" + encodeURIComponent("Sent for review. We'll email you once it's checked."));
}
