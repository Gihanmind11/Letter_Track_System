// Read-only inspection of the Admin 1 account record. Prints no secret material
// beyond the hash *format* so we can tell why a sign-in is being rejected.
import { readFileSync } from "node:fs";
const p = "C:/Users/User/Documents/Intern Project/apps/Letter Tracking System-Qoder/lettertrack-data.json";
const d = JSON.parse(readFileSync(p, "utf8"));
const t = d.tables || d;
for (const k of Object.keys(t)) console.log("table:", k, Array.isArray(t[k]) ? t[k].length : typeof t[k]);
const users = t.users || [];
const u = users.find((r) => r.u === "admin1");
console.log("admin1 row:", u ? { u: u.u, name: u.name, cols: Object.keys(u), hash_kind: String(u.hash).startsWith("pbkdf2$") ? "pbkdf2$" + u.hash.split("$")[1] : (/^[0-9a-f]{64}$/.test(u.hash) ? "legacy-sha256" : "other"), hash_len: u.hash.length } : "NOT FOUND");
const kv = t.kv || [];
const accRow = kv.find((r) => (r.key === "acc" || r.k === "acc"));
const raw = accRow ? (accRow.doc !== undefined ? accRow.doc : accRow.v) : null;
const acc = typeof raw === "string" ? JSON.parse(raw) : (raw || {});
const a = acc.admin1 || {};
console.log("admin1 acc:", JSON.stringify({ status: a.status, pw_tmp: a.pw_tmp, tfa: !!a.tfa, last: a.last, fails: a.fails, hist: (a.hist || []).slice(-4), perms: a.perms || a.p }, null, 1));
const holders = Object.keys(acc).filter((k) => { const ps = (acc[k] || {}).perms || (acc[k] || {}).p || []; return ps.includes && ps.includes("users"); });
console.log("accounts holding 'users':", holders);
console.log("sessions:", (t.sessions || []).length, (t.sessions || []).map((r) => r.u + " @ " + (r.created_at || r.created || "?")));
const sys = (t.syslog || []);
console.log("recent syslog:", sys.slice(-8).map((r) => (r.t || r.msg || JSON.stringify(r)).toString().slice(0, 90) + " :: " + (r.by || r.user || "")));
