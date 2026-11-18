// Applies the office member password scheme SPpsc@0NN (three-digit, zero-padded
// staff number) to the accounts named on the command line, straight in the
// datastore file, and clears the forced first-login change so the password on
// the card is the permanent one.
//
// The app has no "administrator sets a chosen password" action, so this is the
// offline equivalent of the documented sign-in -> setpw -> logout loop. It writes
// the same salted PBKDF2 digest the server itself produces.
//
// MUST run while office-server.mjs is stopped: the server keeps the tables in
// memory and its next debounced save would overwrite this edit.
//
//   node dev/set-member-pws.mjs 6 40        // SP/PSC/06 .. SP/PSC/40
//   node dev/set-member-pws.mjs 1 5 --flag  // also clears pw_tmp only
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { pbkdf2Sync, randomBytes } from "node:crypto";

const DIR = "C:/Users/User/Documents/Intern Project/apps/Letter Tracking System-Qoder";
const DB = DIR + "/lettertrack-data.json";
const from = Number(process.argv[2]);
const to = Number(process.argv[3]);
const hashless = process.argv.includes("--flag"); // pw_tmp only, no hash rewrite
if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) throw new Error("usage: node dev/set-member-pws.mjs <from> <to> [--flag]");

const pad = (n) => String(n).padStart(3, "0");
const pwFor = (n) => "SPpsc@" + pad(n);

const d = JSON.parse(readFileSync(DB, "utf8"));
const accRow = d.tables.kv.find((r) => r.key === "acc");
const acc = accRow ? (typeof accRow.doc === "string" ? JSON.parse(accRow.doc) : accRow.doc) : null;

const touched = [];
for (let n = from; n <= to; n++) {
  const u = "sp/psc/" + String(n).padStart(2, "0");
  const row = d.tables.users.find((r) => r.u === u);
  if (!row) { console.log("skip (no such account): " + u); continue; }
  if (!hashless) {
    const salt = randomBytes(16);
    const derived = pbkdf2Sync(pwFor(n), salt, 150000, 32, "sha256");
    row.hash = "pbkdf2$150000$" + salt.toString("base64") + "$" + derived.toString("base64");
  }
  if (acc && acc[u]) { acc[u].pw_tmp = false; acc[u].status = acc[u].status || "Active"; }
  touched.push(u);
}
// loadAcc() in the backend only accepts an OBJECT: `d && typeof d === "object" ? d : {}`.
// Writing the doc back as a JSON string silently empties the whole account table for
// the server, and its next save then persists only the caller's own record — every
// permission, status and pw_tmp flag for everyone else is lost. Always write an object,
// even if the file was found in the broken string form, which repairs it.
if (accRow) accRow.doc = acc;
d.savedAt = new Date().toISOString();

const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
copyFileSync(DB, DIR + "/lettertrack-data.backup-" + stamp + "-pre-member-pws.json");
writeFileSync(DB, JSON.stringify(d));
console.log("rewrote " + touched.length + " of " + (to - from + 1) + " accounts" + (hashless ? " (flags only)" : " (password + flag)"));
console.log("users:", d.tables.users.length, "| letters:", d.tables.letters.length, "| sessions:", d.tables.sessions.length);
