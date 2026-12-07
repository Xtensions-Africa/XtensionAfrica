// Minimal PDF receipt writer (no dependency). Standard Helvetica/Courier fonts have no GH₵ glyph,
// so amounts print as "GHS". Text is limited to Latin-1; other characters become "?".
const W = 595, H = 842;

const esc = (s) => String(s).replace(/[^\x20-\x7e\xa0-\xff]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const money = (p) => "GHS " + (p / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const fdate = (d) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }).format(new Date(d));

function page() {
  const ops = [];
  const api = {
    rect(x, y, w, h, [r, g, b]) { ops.push(`${r} ${g} ${b} rg ${x} ${H - y - h} ${w} ${h} re f`); },
    line(x1, y, x2, [r, g, b] = [0.85, 0.85, 0.85]) { ops.push(`${r} ${g} ${b} RG 0.6 w ${x1} ${H - y} m ${x2} ${H - y} l S`); },
    text(str, x, y, { size = 10, font = "F1", color = [0, 0, 0], right = false } = {}) {
      let px = x;
      // Courier is fixed-width (0.6em), so right-aligning is exact; for Helvetica we only left-align.
      if (right && font === "F3") px = x - String(str).length * 0.6 * size;
      ops.push(`${color[0]} ${color[1]} ${color[2]} rg BT /${font} ${size} Tf ${px.toFixed(2)} ${H - y} Td (${esc(str)}) Tj ET`);
    },
    out: () => ops.join("\n"),
  };
  return api;
}

/** detail: output of getInvoiceDetail. Returns a Buffer. */
export function buildReceiptPdf(detail) {
  const NAVY = [0.043, 0.047, 0.369], RED = [0.816, 0.063, 0.102], GREY = [0.4, 0.4, 0.4];
  const pg = page();
  pg.rect(0, 0, W, 90, NAVY);
  pg.text("Xtensions Africa", 40, 48, { size: 22, font: "F2", color: [1, 1, 1] });
  pg.text("Studio 105.7 · Radio Univers, University of Ghana, Legon", 40, 68, { size: 9, color: [0.85, 0.85, 0.95] });

  const paid = detail.payments.filter((p) => p.status === "succeeded").reduce((s, p) => s + p.amount_p, 0);
  const isReceipt = detail.status === "paid";
  pg.text(isReceipt ? "RECEIPT" : "INVOICE", 40, 130, { size: 20, font: "F2", color: isReceipt ? NAVY : RED });
  pg.text(`No. ${detail.number}`, 40, 150, { size: 11 });
  pg.text(`Issued ${detail.issued_at ? fdate(detail.issued_at) : "-"}`, 40, 166, { size: 10, color: GREY });
  if (detail.due_at) pg.text(`Due ${fdate(detail.due_at)}`, 40, 180, { size: 10, color: GREY });
  pg.text("Billed to", 330, 130, { size: 9, color: GREY });
  pg.text(detail.account.name, 330, 146, { size: 11, font: "F2" });
  if (detail.account.billing_email) pg.text(detail.account.billing_email, 330, 162, { size: 10 });
  pg.text(`Status: ${detail.status.replace("_", " ")}`, 330, 180, { size: 10, color: GREY });

  let y = 225;
  pg.line(40, y - 14, W - 40, [0, 0, 0]);
  pg.text("Description", 40, y, { size: 9, font: "F2" });
  pg.text("Qty", 400, y, { size: 9, font: "F2" });
  pg.text("Unit", 470, y, { size: 9, font: "F2" });
  pg.text("Amount", W - 40, y, { size: 9, font: "F2" });
  y += 8; pg.line(40, y, W - 40, [0, 0, 0]);
  for (const l of detail.lines) {
    y += 20;
    pg.text(String(l.description).slice(0, 62), 40, y, { size: 10 });
    pg.text(String(l.qty), 404, y, { size: 10, font: "F3" });
    pg.text(money(l.unit_p), 520, y, { size: 9, font: "F3", right: true });
    pg.text(money(l.qty * l.unit_p), W - 40, y, { size: 9, font: "F3", right: true });
  }
  y += 14; pg.line(40, y, W - 40);
  y += 22; pg.text("Total", 400, y, { size: 11, font: "F2" }); pg.text(money(detail.total_p), W - 40, y, { size: 10, font: "F3", right: true });
  y += 18; pg.text("Paid", 400, y, { size: 10 }); pg.text(money(paid), W - 40, y, { size: 10, font: "F3", right: true });
  y += 18; pg.text("Balance due", 400, y, { size: 10, font: "F2" });
  pg.text(money(Math.max(0, detail.total_p - paid)), W - 40, y, { size: 10, font: "F3", right: true });

  const done = detail.payments.filter((p) => p.status === "succeeded");
  if (done.length) {
    y += 42; pg.text("Payments", 40, y, { size: 10, font: "F2" });
    for (const p of done) {
      y += 18;
      pg.text(`${p.paid_at ? fdate(p.paid_at) : ""}  ${p.channel === "momo" ? "Mobile money" : "Card"}  Ref ${p.reference}`, 40, y, { size: 9 });
      pg.text(money(p.amount_p), W - 40, y, { size: 9, font: "F3", right: true });
    }
  }
  pg.text("Thank you. Questions? Reply to your confirmation email. xtensions.live", 40, H - 40, { size: 9, color: GREY });
  return assemble(pg.out());
}

function assemble(content) {
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 7 0 R >> >> >>`);
  add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  let out = "%PDF-1.4\n";
  const offsets = [];
  objs.forEach((b, i) => { offsets.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
