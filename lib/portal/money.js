// Money is integer pesewas everywhere. Parse "350", "350.5", "1,200.00" into pesewas without floats.
export function cedisToPesewas(input) {
  const s = String(input ?? "").trim().replace(/[,\s]|GH[₵S]/gi, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number(f.padEnd(2, "0"));
}
export const pesewasToCedis = (p) => (p == null ? "" : (p / 100).toFixed(2));
