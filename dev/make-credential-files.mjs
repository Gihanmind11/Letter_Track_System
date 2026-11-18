// One-off: turn dev/members-batch.json into a CSV and a print-ready PDF.
import { readFileSync, writeFileSync } from "node:fs";

const batch = JSON.parse(readFileSync("dev/members-batch.json", "utf8"));
const rows = batch.rows;
const ISSUED = "20 October 2026";

// ---------- CSV ----------
const q = s => '"' + String(s).replace(/"/g, '""') + '"';
const head = ["Staff ID", "Username (for sign-in)", "Display name", "Password", "Role", "Login tab", "Issued"];
const csv = [head.map(q).join(",")]
  .concat(rows.map(r => [r.id, r.id.toLowerCase(), r.id, r.pw, "Member", "Member login", ISSUED].map(q).join(",")))
  .join("\r\n") + "\r\n";
writeFileSync("member-accounts.csv", "\uFEFF" + csv);

// ---------- PDF ----------
const W = 595.28, H = 841.89;
const esc = s => String(s).replace(/[\\()]/g, c => "\\" + c);
function Font(name, base) {
  return `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
}
class Page {
  constructor() { this.ops = []; }
  text(x, y, s, f, size, col) {
    this.ops.push(`BT ${col ? col + " rg " : ""}/${f} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${esc(s)}) Tj ET`);
    return this;
  }
  line(x1, y1, x2, y2, w, col) {
    this.ops.push(`${col ? col + " RG " : ""}${w} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
    return this;
  }
  rect(x, y, w, h, strokeW, fill) {
    if (fill) this.ops.push(`${fill} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
    if (strokeW) this.ops.push(`0 0 0 RG ${strokeW} w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
    return this;
  }
  dash(x1, y1, x2, y2) {
    this.ops.push(`[3 3] 0 d 0.7 w 0.45 0.45 0.45 RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S [] 0 d`);
    return this;
  }
  str() { return this.ops.join("\n"); }
}

const NAVY = "0.04 0.11 0.23";
const GREY = "0.35 0.38 0.42";
const GOLD = "0.62 0.45 0.05";

const pages = [];

// -- Page 1: master list --
if (!process.env.SKIP_LIST) {
  const p = new Page();
  p.rect(0, H - 92, W, 92, 0, "0.93 0.95 0.98");
  p.text(40, H - 44, "LetterTrack - Member accounts", "F2", 19, NAVY);
  p.text(40, H - 66, "40 accounts  -  SP/PSC/06 to SP/PSC/45  -  issued " + ISSUED, "F1", 10.5, GREY);
  p.text(40, H - 82, "Keep this page secure. Each password is for one staff member and can be reset from the Members page.", "F1", 8.6, GOLD);

  const top = H - 118, colW = (W - 80) / 2 - 8, per = 20;
  for (let c = 0; c < 2; c++) {
    const x0 = 40 + c * (colW + 16);
    p.rect(x0, top - 22, colW, 22, 0, "0.86 0.90 0.95");
    p.text(x0 + 8, top - 15, "Staff ID", "F2", 9, NAVY);
    p.text(x0 + colW - 88, top - 15, "Password", "F2", 9, NAVY);
    for (let i = 0; i < per; i++) {
      const r = rows[c * per + i];
      if (!r) continue;
      const y = top - 22 - (i + 1) * 30;
      if (i % 2 === 0) p.rect(x0, y, colW, 30, 0, "0.975 0.98 0.99");
      p.text(x0 + 8, y + 10, r.id, "F1", 9.6, NAVY);
      p.text(x0 + colW - 88, y + 10, r.pw, "F2", 9.6, "0 0 0");
    }
    p.rect(x0, top - 22 - per * 30, colW, per * 30 + 22, 0.8);
  }
  p.text(40, 46, "Office copy  -  Letter Tracking System", "F1", 8.2, GREY);
  p.text(W - 78, 46, "Page 1 of " + (1 + Math.ceil(rows.length / 6)), "F1", 8.2, GREY);
  pages.push(p);
}

// -- Slip pages: 6 cut-out cards per A4 --
for (let g = 0; g < rows.length; g += 6) {
  const p = new Page();
  const set = rows.slice(g, g + 6);
  p.text(40, H - 34, "LetterTrack sign-in cards  -  cut along the dotted lines and hand one to each staff member", "F1", 9, GREY);
  const cw = (W - 80 - 20) / 2, chh = 118, gx = 40, gy0 = H - 60;
  for (let i = 0; i < set.length; i++) {
    const c = i % 2, rIdx = Math.floor(i / 2);
    const x = gx + c * (cw + 20), y = gy0 - (rIdx + 1) * (chh + 16);
    p.rect(x, y, cw, chh, 0, "0.985 0.987 0.995");
    p.rect(x, y, cw, chh, 1);
    p.rect(x, y + chh - 26, cw, 26, 0, "0.90 0.93 0.97");
    p.text(x + 10, y + chh - 18, "LetterTrack sign-in", "F2", 9.5, NAVY);
    p.text(x + 10, y + chh - 50, "Staff ID", "F1", 8, GREY);
    p.text(x + 10, y + chh - 68, set[i].id, "F2", 15, NAVY);
    p.text(x + 10, y + 40, "Password", "F1", 8, GREY);
    p.text(x + 10, y + 21, set[i].pw, "F2", 15, "0 0 0");
    p.text(x + cw - 96, y + 21, "Member login tab", "F1", 8, GREY);
  }
  // dotted cut guides: gap midpoints, never through a card
  const step = chh + 16;
  const xL = gx - 8, xM = gx + cw + 10, xR = gx + 2 * cw + 28;
  const yTop = gy0 - 8, yBot = gy0 - Math.ceil(set.length / 2) * step - 8;
  for (const x of [xL, xM, xR]) p.dash(x, yBot, x, yTop);
  for (let r = 0; r <= Math.ceil(set.length / 2); r++) p.dash(xL, yTop - r * step, xR, yTop - r * step);
  p.text(40, 46, "Office copy  -  Letter Tracking System  -  " + ISSUED, "F1", 8.2, GREY);
  pages.push(p);
}

const objs = [];
const add = s => { objs.push(s); return objs.length; };
const pageIds = pages.map(() => 0);
// layout: 1 Catalog, 1 Pages, 3 fonts, then per page: Page obj + content obj
const CAT = 1, PAG = 2, F1 = 3, F2 = 4, F3 = 5;
const firstPageObj = 6;
let body = "";
pages.forEach((p, i) => {
  const pn = firstPageObj + i * 2, cn = pn + 1;
  const stream = p.str();
  objs.push("PLACEHOLDER");
  body += `${pn} 0 obj\n<< /Type /Page /Parent ${PAG} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${F1} 0 R /F2 ${F2} 0 R >> >> /Contents ${cn} 0 R >>\nendobj\n`;
  body += `${cn} 0 obj\n<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream\nendobj\n`;
});
const kids = pages.map((_, i) => `${firstPageObj + i * 2} 0 R`).join(" ");
let out = "%PDF-1.4\n";
out += `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;
out += `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`;
out += `3 0 obj\n${Font("F1", "Helvetica")}\nendobj\n`;
out += `4 0 obj\n${Font("F2", "Helvetica-Bold")}\nendobj\n`;
out += `5 0 obj\n${Font("F3", "Helvetica-Oblique")}\nendobj\n`;
out += body;
const xrefStart = out.length;
let xref = "xref\n0 " + (pages.length * 2 + 6) + "\n";
xref += "0000000000 65535 f \n";
const offsets = [];
for (let n = 1; n <= pages.length * 2 + 5; n++) {
  const idx = out.indexOf("\n" + n + " 0 obj\n");
  offsets.push(idx < 0 ? 0 : idx + 1);
}
for (const o of offsets) xref += String(o).padStart(10, "0") + " 00000 n \n";
out += xref + "trailer\n<< /Size " + (pages.length * 2 + 6) + " /Root 1 0 R >>\nstartxref\n" + xrefStart + "\n%%EOF\n";
writeFileSync(process.env.OUT || "member-accounts.pdf", out, "latin1");
console.log("rows", rows.length, "| pdf pages", pages.length, "| bytes", Buffer.byteLength(out, "latin1"));
