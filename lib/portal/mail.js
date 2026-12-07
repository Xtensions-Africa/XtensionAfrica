// Portal email. Uses Resend when RESEND_API_KEY is set (same provider as the Media Network);
// otherwise runs in preview mode and logs. Tests inject a transport.
const FROM = process.env.PORTAL_MAIL_FROM || process.env.MAIL_FROM || "Xtensions Africa <onboarding@resend.dev>";

const resendTransport = async ({ to, subject, text, html }) => {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
};
const previewTransport = async ({ to, subject }) => { console.log(`[mail preview] to=${to} subject=${subject}`); };

let override = null;
export const setMailTransport = (t) => { override = t; };
export const sendMail = (msg) => (override || (process.env.RESEND_API_KEY ? resendTransport : previewTransport))(msg);
export const siteUrl = () => (process.env.SITE_URL || "http://localhost:3000").replace(/\/$/, "");
