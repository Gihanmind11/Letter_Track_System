// Prove a bulk password reset without signing anybody in.
//
// dev/verify-pw-reset.mjs checks the same thing through five live logins, which
// is a strong test but writes audit rows and sessions into the shared office
// data. This version recomputes the server's own PBKDF2 digest for every
// password on the issued list and compares it to the hash on disk, so all 54
// accounts are covered and the running server is never touched.
//
//   node dev/verify-pw-offline.mjs [pre-reset-backup.json]
//
// The plaintext list stays in %TEMP%\lt-pw-reset.json (outside the served
// folder) and is never copied into this file.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pbkdf2Sync } from 'node:crypto';

const root = resolve(import.meta.dirname, '..');
const BAK = resolve(root, process.argv[2] || 'lettertrack-data.backup-20261104-095057-pre-pw-reset.json');
const LIST = resolve(process.env.TEMP || 'C:/Users/User/AppData/Local/Temp', 'lt-pw-reset.json');
const ITER = 150000;

const live = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
const stored = Object.fromEntries(live.tables.users.map((r) => [r.u, String(r.hash)]));
const before = Object.fromEntries(JSON.parse(readFileSync(BAK, 'utf8')).tables.users.map((r) => [r.u, String(r.hash)]));
const list = JSON.parse(readFileSync(LIST, 'utf8')).results;

// Same shape as hashPw() in functions/handler.mjs: pbkdf2$iter$salt$derived, both
// halves base64.
function matches(pw, hash) {
  const m = /^pbkdf2\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/.exec(hash);
  if (!m || Number(m[1]) !== ITER) return false;
  const salt = Buffer.from(m[2], 'base64');
  const want = Buffer.from(m[3], 'base64');
  const got = pbkdf2Sync(Buffer.from(pw, 'utf8'), salt, ITER, want.length, 'sha256');
  return got.length === want.length && got.equals(want);
}

let good = 0;
const bad = [];
for (const r of list) {
  if (!stored[r.u]) { bad.push(r.u + ': no such account on disk'); continue; }
  if (!matches(r.pw, stored[r.u])) { bad.push(r.u + ': issued password does not match the stored hash'); continue; }
  if (stored[r.u] === before[r.u]) { bad.push(r.u + ': hash identical to the pre-reset backup'); continue; }
  good++;
}
console.log('passwords that hash-match the live store:', good, 'of', list.length);
console.log('problems:', bad.length ? bad.join('; ') : 'none');

const untouched = Object.keys(stored).filter((u) => u !== 'admin1' && stored[u] === before[u]);
console.log('non-admin1 accounts still on their old hash (must be none):', untouched.length ? untouched.join(',') : 'none');
console.log('admin1 hash unchanged:', stored.admin1 === before.admin1);
// Admin 1's own password must not have been replaced by any issued value.
console.log('admin1 hash matches Admin1@2026:', matches('Admin1@2026', stored.admin1));

const acc = (live.tables.kv.find((k) => k.key === 'acc') || {}).doc || {};
const flagged = list.filter((r) => acc[r.u] && acc[r.u].pw_tmp === true).map((r) => r.u);
const members = list.filter((r) => r.kind === 'member').map((r) => r.u);
console.log('forced first-login change on:', flagged.length, 'of', members.length, 'member account(s)',
  '| admins flagged (should be none):', flagged.filter((u) => /^admin/.test(u)).join(',') || 'none');
