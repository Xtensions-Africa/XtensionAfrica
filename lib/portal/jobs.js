// Scheduled portal work: expire stale holds, mark overdue invoices, send reminders.
// Safe to run as often as you like: every send is deduped by notification_log.
import { query } from "./db.js";
import { expireHolds } from "./bookings.js";
import { markOverdue } from "./invoices.js";
import { notifyOnce, gh } from "./notify.js";
import { siteUrl } from "./mail.js";
import { formatAccra } from "./time.js";

// A daily run reminds 12-36 hours ahead; run hourly and it lands ~36h ahead, so keep the window modest.
export const REMINDER_WINDOW_H = 36;

async function ownerOf(accountId) {
  return (await query(
    "SELECT u.id,u.name,u.email FROM account_members m JOIN users u ON u.id=m.user_id WHERE m.account_id=$1 AND m.role='owner' LIMIT 1", [accountId])).rows[0];
}

/** Confirmed sessions starting within the window get one reminder. */
export async function sendBookingReminders({ now = new Date(), windowHours = REMINDER_WINDOW_H } = {}) {
  const until = new Date(now.getTime() + windowHours * 3600000);
  const { rows } = await query(
    `SELECT b.id,b.account_id,b.starts_at,b.guests_count,s.name AS service FROM bookings b JOIN services s ON s.id=b.service_id
     WHERE b.status='confirmed' AND b.starts_at > $1 AND b.starts_at <= $2`, [now, until]);
  let sent = 0;
  for (const b of rows) {
    const o = await ownerOf(b.account_id);
    if (!o) continue;
    const ok = await notifyOnce({
      userId: o.id, to: o.email, kind: "reminder_24h", refId: b.id,
      subject: `Reminder: your Studio 105.7 session ${formatAccra(b.starts_at, { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })}`,
      text: `Hi ${o.name},\n\nA reminder of your session at Studio 105.7, Radio Univers, University of Ghana, Legon:\n\n${b.service}\n${formatAccra(b.starts_at)} (Accra time)\n\nPlease arrive 10 minutes early${b.guests_count ? ` and bring your ${b.guests_count} guest${b.guests_count > 1 ? "s" : ""}` : ""}. You can upload a run sheet or reschedule here: ${siteUrl()}/portal/bookings/${b.id}\n\nSee you soon,\nXtensions Africa`,
    });
    if (ok) sent++;
  }
  return sent;
}

/** Tell the owner once when an invoice goes overdue. */
export async function sendOverdueNotices(overdueRows) {
  let sent = 0;
  for (const r of overdueRows) {
    const inv = (await query("SELECT id,number,total_p,account_id FROM invoices WHERE id=$1", [r.id])).rows[0];
    const o = inv && await ownerOf(inv.account_id);
    if (!o) continue;
    if (await notifyOnce({
      userId: o.id, to: o.email, kind: "invoice_overdue", refId: inv.id,
      subject: `Invoice ${inv.number} is overdue`,
      text: `Hi ${o.name},\n\nInvoice ${inv.number} (${gh(inv.total_p)}) is now overdue. Please pay by mobile money or card: ${siteUrl()}/portal/billing/${inv.id}\n\nIf you've already paid, thank you, and please ignore this.\n\nXtensions Africa`,
    })) sent++;
  }
  return sent;
}

export async function runPortalJobs({ now = new Date() } = {}) {
  const holdsExpired = await expireHolds();
  const overdue = await markOverdue();
  const overdueNotices = await sendOverdueNotices(overdue);
  const reminders = await sendBookingReminders({ now });
  return { holdsExpired, overdueMarked: overdue.length, overdueNotices, reminders };
}


