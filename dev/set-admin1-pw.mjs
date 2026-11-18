// Sets a known password on the developer account (admin1) directly in the
// datastore file. Needed because admin1 is the only account holding the "users"
// permission, so no other login can reach the server's resetpw action for it.
// MUST be run while office-server.mjs is stopped: the server keeps the tables in
// memory and its next debounced save would overwrite this edit.
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { pbkdf2Sync, randomBytes } from "node:crypto";

const DB = "C:/Users/User/Documents/Intern Project/apps/Letter Tracking System-Qoder/lettertrack-data.json";
const PW = process.argv[2] || "Admin1@2026";
const TARGET = "admin1";

if (PW.length < 8) throw new Error("password too short");
const d = JSON.parse(readFileSync(DB, "utf8"));
const row = d.tables.users.find((r) => r.u === TARGET);
if (!row) throw new Error(TARGET + " not found in users table");

const salt = randomBytes(16);
const derived = pbkdf2Sync(PW, salt, 150000, 32, "sha256");
row.hash = "pbkdf2$150000$" + salt.toString("base64") + "$" + derived.toString("base64");

// Keep the account directly usable: no forced change on first sign-in.
const accRow = d.tables.kv.find((r) => r.key === "acc");
if (accRow) {
  const acc = typeof accRow.doc === "string" ? JSON.parse(accRow.doc) : accRow.doc;
  if (acc && acc[TARGET]) {
    acc[TARGET].pw_tmp = false;
    acc[TARGET].status = "Active";
    // loadAcc() only accepts an object; writing a JSON string here silently empties
    // the whole account table server-side. See dev/set-member-pws.mjs.
    accRow.doc = acc;
  }
}

d.savedAt = new Date().toISOString();
writeFileSync(DB, JSON.stringify(d));
console.log("admin1 hash set ->", row.hash.slice(0, 24) + "..." );
console.log("users:", d.tables.users.length, "| letters:", d.tables.letters.length, "| sessions:", d.tables.sessions.length);
