"use server";
import { redirect } from "next/navigation";
import { requireScope } from "@/lib/portal/session";
import { staffCreateBooking, checkIn, markNoShow, completeBooking, cancelBooking, rescheduleBooking } from "@/lib/portal/bookings";
import * as admin from "@/lib/portal/admin";
import { reviewVerification } from "@/lib/portal/verification";
import { cedisToPesewas } from "@/lib/portal/money";
import { badRequest } from "@/lib/portal/errors";

const str = (fd, k, max = 200) => String(fd.get(k) || "").trim().slice(0, max);
const isRedirect = (e) => String(e?.digest || "").startsWith("NEXT_REDIRECT");
const go = (path, key, msg) => redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(msg)}`);
async function act(back, okMsg, fn) {
  let result;
  try { result = await fn(); }
  catch (e) {
    if (isRedirect(e)) throw e;
    if (e?.status && e.status < 500) go(back, "e", e.message);
    console.error("admin action failed", e);
    go(back, "e", "Something went wrong. Please try again.");
  }
  go(back, "ok", typeof okMsg === "function" ? okMsg(result) : okMsg);
}
// <input type="datetime-local"> gives "YYYY-MM-DDTHH:mm" with no zone; Accra is UTC+0.
const accraDate = (v) => new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00Z` : v);
const back = (fd, fallback) => str(fd, "back", 200).startsWith("/admin/") ? str(fd, "back", 200) : fallback;

export async function createBookingAction(fd) {
  const to = back(fd, "/admin/bookings");
  await act(to, "Booking created.", async () => staffCreateBooking(await requireScope(), str(fd, "accountId", 60), {
    serviceId: str(fd, "serviceId", 60), startsAt: new Date(str(fd, "startsAt", 40)), guests: Number(fd.get("guests") || 0),
    confirmed: fd.get("paid") === "yes", notes: str(fd, "notes", 500) || null }));
}
export async function checkInAction(fd) { await act(back(fd, "/admin/calendar"), "Checked in.", async () => checkIn(await requireScope(), str(fd, "id", 60))); }
export async function noShowAction(fd) { await act(back(fd, "/admin/bookings"), "Marked as a no-show.", async () => markNoShow(await requireScope(), str(fd, "id", 60))); }
export async function completeAction(fd) { await act(back(fd, "/admin/calendar"), "Session completed. Episode created.", async () => completeBooking(await requireScope(), str(fd, "id", 60))); }
export async function cancelAction(fd) { await act(back(fd, "/admin/bookings"), "Booking cancelled.", async () => cancelBooking(await requireScope(), str(fd, "id", 60), { reason: str(fd, "reason", 200) || "cancelled by staff" })); }
export async function moveAction(fd) { await act(back(fd, "/admin/bookings"), "Booking moved.", async () => rescheduleBooking(await requireScope(), str(fd, "id", 60), accraDate(str(fd, "startsAt", 40)))); }

export async function addBlackoutAction(fd) {
  await act(back(fd, "/admin/calendar"), (r) => r.clashingBookingIds.length
    ? `Blackout added, but ${r.clashingBookingIds.length} existing booking(s) fall inside it. Please move or cancel them.` : "Blackout added.",
  async () => {
    const date = str(fd, "date", 12);
    return admin.addBlackout(await requireScope(), { startsAt: new Date(`${date}T${str(fd, "from", 5) || "00:00"}:00Z`), endsAt: new Date(`${date}T${str(fd, "to", 5) || "23:59"}:00Z`), reason: str(fd, "reason", 200) });
  });
}
export async function removeBlackoutAction(fd) { await act(back(fd, "/admin/calendar"), "Blackout removed.", async () => admin.removeBlackout(await requireScope(), str(fd, "id", 60))); }

export async function reviewAction(fd) {
  await act("/admin/verification", fd.get("approve") === "yes" ? "Approved. The student price now applies." : "Rejected. The student has been told why.",
    async () => reviewVerification(await requireScope(), str(fd, "id", 60), { approve: fd.get("approve") === "yes", note: str(fd, "note", 300) }));
}

export async function saveSettingsAction(fd) {
  await act("/admin/settings", "Settings saved.", async () => {
    const v = {};
    for (const k of ["slot_length_min", "hold_minutes", "no_show_grace_min", "org_deposit_pct", "pass_credits", "pass_valid_days"]) v[k] = Number(str(fd, k, 6));
    const price = cedisToPesewas(str(fd, "pass_price", 12));
    if (price == null) throw badRequest("Enter the pass price in cedis, e.g. 1500 or 1500.00");
    v.pass_price_p = price;
    await admin.updateSettings(await requireScope(), v);
  });
}
export async function saveServiceAction(fd) {
  await act("/admin/settings", "Service saved.", async () => {
    const price = cedisToPesewas(str(fd, "price", 12)), sp = str(fd, "studentPrice", 12);
    const student = sp ? cedisToPesewas(sp) : null;
    if (price == null || (sp && student == null)) throw badRequest("Enter prices in cedis, e.g. 450 or 450.00");
    await admin.upsertService(await requireScope(), { id: str(fd, "id", 60) || undefined, name: str(fd, "name", 120), format: str(fd, "format", 10),
      durationMin: Number(str(fd, "duration", 4)), pricePesewas: price, studentPricePesewas: student, active: fd.get("active") === "yes" });
  });
}
export async function saveHoursAction(fd) {
  await act("/admin/settings", "Opening hours saved.", async () => {
    const rows = [];
    for (let d = 0; d < 7; d++) { if (fd.get(`open${d}`) === "yes") rows.push({ weekday: d, opens: str(fd, `opens${d}`, 5), closes: str(fd, `closes${d}`, 5) }); }
    await admin.setOpeningHours(await requireScope(), rows);
  });
}
export async function remindAction(fd) {
  const scope = await requireScope();
  try { const r = await admin.sendInvoiceReminder(scope, str(fd, "id", 60)); go("/admin/invoices", "ok", r.sent ? "Reminder sent." : "A reminder was already sent today."); }
  catch (e) { if (isRedirect(e)) throw e; go("/admin/invoices", "e", e?.status ? e.message : "Could not send the reminder."); }
}
