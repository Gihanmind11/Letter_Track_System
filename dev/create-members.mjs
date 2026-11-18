// One-off: provision member accounts SP/PSC/06 .. SP/PSC/45 in the office data.
import { randomInt, createHmac } from "node:crypto";
import { writeFileSync } from "node:fs";

const B = "http://127.0.0.1:5174/functions/v1/app";

function totp(s) {
  const k = Buffer.from(s.replace(/=+$/, ""), "base64");
  const tm = Math.floor(Date.now() / 30000);
  const b = Buffer.alloc(8);
  b.writeUInt32BE(Math.floor(tm / 2 ** 32), 0);
  b.writeUInt32BE(tm % 2 ** 32, 4);
  let hv = createHmac("sha1", k).update(b).digest();
  for (let i = 1; i < 60; i++) hv = createHmac("sha1", k).update(hv).digest();
  const off = hv[19] & 15;
  const code = ((hv[off] & 127) * 16777216 + hv[off + 1] * 65536 + hv[off + 2] * 256 + hv[off + 3]) % 1000000;
  return String(code).padStart(6, "0");
}

const seq = [];
for (let n = 6; n <= 45; n++) seq.push(String(n).padStart(2, "0"));

const AZ = "ABCDEFGHJKLMNPQRSTUVWXYZ", az = "abcdefghijkmnpqrstuvwxyz", dg = "23456789";
const pick = s => s[randomInt(s.length)];
function newPw(seen) {
  for (;;) {
    let p = "Pp";
    for (let i = 0; i < 4; i++) p += pick(dg);
    p += "@" + pick(AZ) + pick(az) + pick(az) + pick(dg);
    if (!seen.has(p)) { seen.add(p); return p; }
  }
}

async function j(url, opts) {
  const r = await fetch(url, opts);
  const t = await r.text();
  let d; try { d = JSON.parse(t); } catch { d = { raw: t.slice(0, 200) }; }
  return { status: r.status, d };
}
const login = (u, pw, code) => j(B + "?action=login", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "login", u, pw, code: code || "", dev: "member-provisioning" }),
});

const ping = await j(B + "?action=ping");
if (ping.status !== 200) { console.error("server not responding", JSON.stringify(ping)); process.exit(1); }

let r = await login("admin1", "Test@1234");
if (r.d.error === "code") {
  const secret = process.env.LT_TOTP || "";
  if (!secret) { console.error("2FA required for admin1; set LT_TOTP"); process.exit(2); }
  r = await login("admin1", "Test@1234", totp(secret));
}
if (!r.d.ok) { console.error("login failed", r.status, JSON.stringify(r.d)); process.exit(1); }
const token = r.d.token;
console.log("logged in as", r.d.name, "| tfa:", !!(r.d.acc && r.d.acc.tfa), "| users:", (r.d.users || []).length);

const seen = new Set();
const rows = [];
let failed = 0;
for (const n of seq) {
  const id = "SP/PSC/" + n;
  const pw = newPw(seen);
  const c = await j(B + "?action=newuser", {
    method: "POST",
    headers: { "content-type": "application/json", "x-app-token": token },
    body: JSON.stringify({ action: "newuser", u: id.toLowerCase(), name: id, pw }),
  });
  if (!c.d.ok) { failed++; console.error("FAILED", id, c.status, JSON.stringify(c.d)); continue; }
  rows.push({ id, pw });
}
console.log("created", rows.length, "| failed", failed);

for (const row of [rows[0], rows[rows.length - 1]].filter(Boolean)) {
  const m = await login(row.id.toLowerCase(), row.pw);
  console.log("verify sign-in", row.id, m.status, m.d.ok ? "OK" : JSON.stringify(m.d));
  if (m.d.ok) console.log("  name:", m.d.name, "| perms:", JSON.stringify((m.d.acc && m.d.acc.perms) || null));
  const bad = await login(row.id.toLowerCase(), row.pw + "x");
  console.log("  wrong password rejected:", bad.status, JSON.stringify(bad.d));
}

const after = await j(B + "?action=snapshot", { headers: { "x-app-token": token } });
console.log("total users now", (after.d.users || []).length);

writeFileSync("dev/members-batch.json", JSON.stringify({ rows, created: new Date().toISOString() }, null, 1));
console.log("wrote dev/members-batch.json");
