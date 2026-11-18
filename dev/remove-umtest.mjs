/* one-off: remove the umt/01 form-verification account and its profile/em/syslog/outbox traces */
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = resolve(root, "lettertrack-data.json");
const raw = JSON.parse(readFileSync(file, "utf8"));
const d = JSON.parse(JSON.stringify(raw));
const T = d.tables;

let users = 0, accs = 0, sys = 0, out = 0, sess = 0, prof = 0, em = 0;
T.users = (T.users || []).filter((r) => { if (r && r.u === "umt/01") { users++; return false; } return true; });
T.sessions = (T.sessions || []).filter((r) => { if (r && r.u === "umt/01") { sess++; return false; } return true; });
const accRow = (T.kv || []).find((r) => r && r.key === "acc");
if (accRow && accRow.doc && accRow.doc["umt/01"]) { delete accRow.doc["umt/01"]; accs++; }
const profRow = (T.kv || []).find((r) => r && r.key === "prof");
if (profRow && profRow.doc && profRow.doc["UM Form Test"]) { delete profRow.doc["UM Form Test"]; prof++; }
const emRow = (T.kv || []).find((r) => r && r.key === "em");
if (emRow && emRow.doc && emRow.doc["UM Form Test"]) { delete emRow.doc["UM Form Test"]; em++; }
T.syslog = (T.syslog || []).filter((r) => { if (r && typeof r.t === "string" && (r.t.indexOf("umt/01") > -1 || r.t.indexOf("UM Form Test") > -1 || r.t.indexOf("UMT/01") > -1)) { sys++; return false; } return true; });
T.outbox = (T.outbox || []).filter((r) => { if (r && r.doc && (r.doc.to === "UM Form Test" || (typeof r.doc.to === "string" && r.doc.to.indexOf("umt/01") > -1))) { out++; return false; } return true; });

writeFileSync(file + ".tmp", JSON.stringify(d));
renameSync(file + ".tmp", file);
console.log(JSON.stringify({ users, sessions: sess, accEntries: accs, profEntries: prof, emEntries: em, syslog: sys, outbox: out, usersLeft: T.users.length }));
