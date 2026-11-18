// Removes the leftovers of two deleted test letters from the live office data,
// plus the sessions my own provisioning scripts opened. Run with the server stopped:
// office-server.mjs keeps the data in memory and rewrites the file on every change.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', 'lettertrack-data.json');
const TEST_REFS = ['ACC-IN-2026-0001', 'EXM-INT-2026-0001'];
const SCRIPT_DEV = ['member-provisioning', 'first-run check'];

const raw = JSON.parse(readFileSync(file, 'utf8'));
const t = raw.tables;
const isTest = (s) => TEST_REFS.some((r) => String(s || '').indexOf(r) > -1);

const before = { audit: t.audit.length, outbox: t.outbox.length, sessions: t.sessions.length };

const goneAudit = t.audit.filter((a) => isTest(a.ref));
t.audit = t.audit.filter((a) => !isTest(a.ref));

const goneOut = t.outbox.filter((o) => isTest((o.doc || o).sub));
t.outbox = t.outbox.filter((o) => !isTest((o.doc || o).sub));

const goneSess = t.sessions.filter((s) => SCRIPT_DEV.indexOf(String(s.dev)) > -1);
t.sessions = t.sessions.filter((s) => SCRIPT_DEV.indexOf(String(s.dev)) === -1);

console.log('audit rows removed:', goneAudit.length, '| refs:', [...new Set(goneAudit.map((a) => a.ref))].join(', '));
console.log('notifications removed:', goneOut.length, '|', goneOut.map((o) => (o.doc || o).sub).join(' / '));
console.log('sessions closed:', goneSess.length, '|', goneSess.map((s) => s.u).join(', '));
console.log('kept: accounts', t.users.length, '| activity log', t.syslog.length, '| letters', t.letters.length,
  '| notifications', t.outbox.length, '| audit', t.audit.length, '| sessions', t.sessions.length);

if (process.argv[2] !== '--apply') { console.log('\ndry run — nothing written. Re-run with --apply.'); process.exit(0); }

const tmp = file + '.tmp';
writeFileSync(tmp, JSON.stringify(raw));
renameSync(tmp, file);
console.log('written to', file);
