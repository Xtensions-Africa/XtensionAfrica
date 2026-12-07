// Paystack client. Amounts are in pesewas (the lowest GHS unit), same as our _p columns.
import crypto from "node:crypto";

const API = process.env.PAYSTACK_API_URL || "https://api.paystack.co";   // override only for local mocks
const CHANNELS = { momo: ["mobile_money"], card: ["card"] };

const defaultClient = {
  async initialize({ email, amount_p, reference, channel, callbackUrl, metadata }) {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set");
    const r = await fetch(`${API}/transaction/initialize`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, amount: amount_p, currency: "GHS", reference, channels: CHANNELS[channel], callback_url: callbackUrl, metadata }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.status) throw new Error(`Paystack initialize failed: ${j.message || r.status}`);
    return { authorizationUrl: j.data.authorization_url, reference: j.data.reference };
  },
  async verify(reference) {
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set");
    const r = await fetch(`${API}/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${key}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.status) throw new Error(`Paystack verify failed: ${j.message || r.status}`);
    return j.data;   // { status, amount, currency, reference, ... }
  },
};

let client = defaultClient;
export const paystack = () => client;
export const setPaystackClient = (c) => { client = c || defaultClient; };   // tests inject a fake

/** Paystack signs the raw body with HMAC-SHA512 using the secret key (x-paystack-signature). */
export function verifySignature(rawBody, signature, secret = process.env.PAYSTACK_SECRET_KEY) {
  if (!secret || !signature || typeof rawBody !== "string") return false;
  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
