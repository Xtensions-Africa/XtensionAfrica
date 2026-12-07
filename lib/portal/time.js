// All instants are stored in UTC and shown in Africa/Accra. Accra is UTC+0 all year
// (no daylight saving), so local wall-clock time equals UTC today. Keep every
// conversion here so a change would touch one file.
export const TIMEZONE = "Africa/Accra";
const OFFSET_MIN = 0;

const pad = (n) => String(n).padStart(2, "0");

/** "2027-01-14" + "09:30" (Accra) -> Date (UTC instant). */
export function fromLocal(dateStr, hhmm) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, mi) - OFFSET_MIN * 60000);
}

/** Date -> { date: "YYYY-MM-DD", hhmm: "HH:MM", weekday: 0-6 } in Accra time. */
export function toLocal(date) {
  const d = new Date(date.getTime() + OFFSET_MIN * 60000);
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    hhmm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    weekday: d.getUTCDay(),
  };
}

export const addMinutes = (date, min) => new Date(date.getTime() + min * 60000);
export const minutesOf = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

export function formatAccra(date, opts = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) {
  return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: TIMEZONE }).format(date);
}
