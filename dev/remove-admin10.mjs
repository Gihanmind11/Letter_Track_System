/* one-off: remove the admin10 test account and its test notifications */
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = resolve(root, "lettertrack-data.json");
const raw = JSON.parse(readFileSync(file, "utf8"));
const d = JSON.parse(JSON.stringify(raw));
const T = d.tables;

let users = 0, accs = 0, sys = 0, out = 0, sess = 0;
T.users = (T.users || []).filter((r) => { if (r && r.u === "admin10") { users++; return false; } return true; });
T.sessions = (T.sessions || []).filter((r) => { if (r && r.u === "admin10") { sess++; return false; } return true; });
const accRow = (T.kv || []).find((r) => r && r.key === "acc");
if (accRow && accRow.doc && accRow.doc.admin10) { delete accRow.doc.admin10; accs++; }
T.syslog = (T.syslog || []).filter((r) => { if (r && ((typeof r.t === "string" && r.t.indexOf("admin10") > -1) || r.by === "Test Admin")) { sys++; return false; } return true; });
T.outbox = (T.outbox || []).filter((r) => { if (r && r.doc && r.doc.to === "Test Admin") { out++; return false; } return true; });

writeFileSync(file + ".tmp", JSON.stringify(d));
renameSync(file + ".tmp", file);
console.log(JSON.stringify({ users, sessions: sess, accEntries: accs, syslog: sys, outbox: out, usersLeft: T.users.length }));
