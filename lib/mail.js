import "server-only";

export const emailLive = !!process.env.RESEND_API_KEY;
const FROM = process.env.MAIL_FROM || "Xtensions Africa Media Network <onboarding@resend.dev>";
const REPLY_TO = process.env.MAIL_REPLY_TO || "mkoranteng@xtensions.live";

// messages: [{to, subject, html, text, unsubscribeUrl}]
export async function sendMany(messages) {
  if (!emailLive) return { mode: "preview", sent: 0, failed: 0 };
  let sent = 0, failed = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100).map((m) => ({
      from: FROM, to: [m.to], reply_to: REPLY_TO, subject: m.subject, html: m.html, text: m.text,
      headers: m.unsubscribeUrl ? { "List-Unsubscribe": `<${m.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined,
    }));
    try {
      const r = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      if (r.ok) sent += batch.length;
      else { failed += batch.length; console.error("resend", r.status, await r.text()); }
    } catch (e) {
      failed += batch.length; console.error("resend", e?.message);
    }
  }
  return { mode: "live", sent, failed };
}
