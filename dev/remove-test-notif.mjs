// Scrubs a throwaway verification letter out of the live datastore: its
// notifications, audit rows and syslog lines. Pass the marker as an argument
// (default keeps the original TEST-NOTIF run). Run while the server is stopped:
// it keeps the tables in memory and would re-save what this removed.
import { readFileSync, writeFileSync } from "node:fs";
const DB = "C:/Users/User/Documents/Intern Project/apps/Letter Tracking System-Qoder/lettertrack-data.json";
const RE = new RegExp(process.argv[2] || "TEST-NOTIF|ACC-IN-2026-0004");
const d = JSON.parse(readFileSync(DB, "utf8"));
const t = d.tables;
const before = {};
const keep = (arr) => arr.filter((r) => !RE.test(JSON.stringify(r)));
before.outbox = t.outbox.length; t.outbox = keep(t.outbox);
before.audit = t.audit.length; t.audit = keep(t.audit);
before.syslog = t.syslog.length; t.syslog = keep(t.syslog);
before.letters = t.letters.length; t.letters = t.letters.filter((r) => !RE.test(JSON.stringify(r.doc)));
d.savedAt = new Date().toISOString();
writeFileSync(DB, JSON.stringify(d));
console.log("removed:", Object.keys(before).map((k) => k + " " + before[k] + " -> " + t[k].length).join(", "));
const left = JSON.stringify(t).match(/TEST-NOTIF|ACC-IN-2026-0004/g);
console.log("references left in file:", left ? left.length : 0);
