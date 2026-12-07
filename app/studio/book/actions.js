"use server";
import { redirect } from "next/navigation";
import { startGuestCheckout } from "@/lib/portal/checkout";

const str = (fd, k, max = 200) => String(fd.get(k) || "").trim().slice(0, max);

export async function guestCheckout(fd) {
  const back = `/studio/book?service=${str(fd, "serviceId", 60)}&date=${str(fd, "date", 12)}`;
  let url;
  try {
    const out = await startGuestCheckout({
      name: str(fd, "name", 120), email: str(fd, "email", 160), phone: str(fd, "phone", 40), kind: str(fd, "kind", 20),
      accountName: str(fd, "accountName", 120) || undefined, serviceId: str(fd, "serviceId", 60),
      startsAt: new Date(str(fd, "startsAt", 40)), guests: Number(fd.get("guests") || 0), channel: str(fd, "channel", 10),
      consent: fd.get("consent") === "yes",
    });
    url = out.authorizationUrl;
  } catch (e) {
    if (e?.status && e.status < 500) redirect(`${back}&e=${encodeURIComponent(e.message)}`);
    console.error("guest checkout failed", e);
    redirect(`${back}&e=${encodeURIComponent("We couldn't start your payment. Your slot isn't taken. Please try again.")}`);
  }
  redirect(url);
}
