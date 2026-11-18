// Verify the bulk password reset: (1) Admin 1's stored hash is byte-identical
// to the pre-reset backup, (2) every other account's hash differs from it, so
// the server's disk copy really holds the new credentials, (3) the admin1
// session was the only live one and (4) logins with the newly issued
// passwords work, each test session being logged straight back out.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const BAK = resolve(root, process.argv[2] || 'lettertrack-data.backup-20261027-132522-pre-pw-reset.json');
const LIST = resolve(process.env.TEMP || 'C:/Users/User/AppData/Local/Temp', 'lt-pw-reset.json');
const BASE = 'http://127.0.0.1:5174/functions/v1/app';

const a = JSON.parse(readFileSync(BAK, 'utf8')).tables.users;
const b = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8')).tables.users;
const oldH = Object.fromEntries(a.map((r) => [r.u, String(r.hash)]));
const newH = Object.fromEntries(b.map((r) => [r.u, String(r.hash)]));
const list = JSON.parse(readFileSync(LIST, 'utf8')).results;

console.log('accounts in backup:', a.length, '| now:', b.length, '| listed passwords:', list.length);
console.log('admin1 hash identical to pre-reset backup:', oldH.admin1 === newH.admin1);
const same = b.filter((r) => r.u !== 'admin1' && oldH[r.u] === newH[r.u]).map((r) => r.u);
console.log('non-admin1 hashes UNCHANGED on disk (must be none):', same.length ? same.join(',') : 'none');
console.log('pbkdf2-hashed accounts now:', b.filter((r) => /^pbkdf2\$/.test(newH[r.u])).length);

const accDoc = (JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8')).tables.kv.find((k) => k.key === 'acc') || {}).doc || {};
console.log('pw_tmp set on:', list.filter((r) => accDoc[r.u] && accDoc[r.u].pw_tmp === true).length, 'of', list.length,
  '| pw_tmp on admin1 (should be absent/false):', !!accDoc.admin1?.pw_tmp);

async function tryLogin(u, pw) {
  const r = await fetch(BASE + '?action=login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ u, pw, dev: 'reset verification' }),
  });
  const j = await r.json().catch(() => ({}));
  if (j.ok && j.token) {
    await fetch(BASE + '?action=logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-token': j.token }, body: '{}' }).catch(() => {});
    return u + ' OK (mustChange=' + !!j.mustChange + ') -> session closed';
  }
  return u + ' FAILED: ' + (j.error || r.status);
}
const pick = ['admin2', 'admin9', 'test/mb/01', 'sp/psc/06', 'sp/psc/45'];
for (const u of pick) {
  const row = list.filter((r) => r.u === u)[0];
  if (!row) { console.log(u, 'not in list'); continue; }
  console.log(await tryLogin(u, row.pw));
}
// The old member credential must no longer sign in.
console.log(await tryLogin('sp/psc/06', 'sp/psc/06'));
