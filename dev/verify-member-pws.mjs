// Offline check that the member password scheme really landed: recomputes the
// PBKDF2 digest for SPpsc@0NN against the hash stored for sp/psc/NN and reports
// match / mismatch / missing. Reads the datastore file only — no sign-in attempts,
// no network calls, nothing is written.
//
//   node dev/verify-member-pws.mjs 1 40
import { readFileSync } from "node:fs";
import { pbkdf2Sync, timingSafeEqual } from "node:crypto";

const DB = "C:/Users/User/Documents/Intern Project/apps/Letter Tracking System-Qoder/lettertrack-data.json";
const from = Number(process.argv[2] || 1);
const to = Number(process.argv[3] || 40);

const d = JSON.parse(readFileSync(DB, "utf8"));
const accRow = d.tables.kv.find((r) => r.key === "acc");
const acc = accRow ? (typeof accRow.doc === "string" ? JSON.parse(accRow.doc) : accRow.doc) : {};
const users = new Map(d.tables.users.map((r) => [r.u, r]));

const pad = (n) => String(n).padStart(3, "0");
let ok = 0; const bad = [];
for (let n = from; n <= to; n++) {
  const u = "sp/psc/" + String(n).padStart(2, "0");
  const row = users.get(u);
  if (!row) { bad.push(u + " MISSING"); continue; }
  const [tag, iters, saltB64, keyB64] = String(row.hash).split("$");
  if (tag !== "pbkdf2") { bad.push(u + " LEGACY-HASH"); continue; }
  const want = pbkdf2Sync("SPpsc@" + pad(n), Buffer.from(saltB64, "base64"), Number(iters), Buffer.from(keyB64, "base64").length, "sha256");
  const a = users.get(u);
  const match = timingSafeEqual(want, Buffer.from(keyB64, "base64"));
  const st = (acc[u] || {}).status || "Active";
  const tmp = !!(acc[u] || {}).pw_tmp;
  if (match && st === "Active" && !tmp) ok++;
  else bad.push(u + " pw=" + match + " status=" + st + " pw_tmp=" + tmp);
}
const inactive = Object.keys(acc).filter((u) => acc[u].status === "Inactive").sort();
console.log(from + ".." + to + ": " + ok + " accounts sign in with SPpsc@0NN, " + bad.length + " do not");
if (bad.length) console.log("  " + bad.join("\n  "));
console.log("deactivated: " + (inactive.join(" ") || "(none)"));
console.log("total users in file: " + d.tables.users.length);
