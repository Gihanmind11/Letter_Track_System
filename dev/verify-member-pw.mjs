// Offline credential check: derive PBKDF2-SHA256 the same way the server does
// (pbkdf2$150000$salt$derived, salt base64) and compare against the stored
// hash. This proves which password is valid for each account without signing
// in, so no logins, sessions or syslog rows are added to the live office data.
import { readFileSync } from 'node:fs';
import { pbkdf2Sync } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const store = JSON.parse(readFileSync(process.argv[2] || resolve(root, 'lettertrack-data.json'), 'utf8'));
const users = Object.fromEntries(store.tables.users.map((r) => [r.u, String(r.hash)]));
const acc = (store.tables.kv.find((k) => k.key === 'acc') || {}).doc || {};

function matches(hash, pw) {
  const m = /^pbkdf2\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/.exec(hash);
  if (!m) return false;
  const got = pbkdf2Sync(pw, Buffer.from(m[2], 'base64'), Number(m[1]), 32, 'sha256').toString('base64');
  return got === m[3];
}

let ok = 0, bad = [];
for (let n = 6; n <= 45; n++) {
  const u = 'sp/psc/' + String(n).padStart(2, '0');
  const pw = 'SPpsc' + n + '@2027';
  if (!users[u]) { bad.push(u + ' missing'); continue; }
  if (!matches(users[u], pw)) { bad.push(u + ' password mismatch'); continue; }
  ok++;
}
console.log('members SP/PSC/06-45 signing in with SPpsc<N>@2027:', ok, '/ 40', bad.length ? '| problems: ' + bad.join(', ') : '| all match');
console.log('forced-change flag still set among them:', Object.keys(acc).filter((u) => /^sp\/psc\/\d+$/.test(u) && acc[u] && acc[u].pw_tmp).join(',') || 'none');
console.log('status of SP/PSC/15:', (acc['sp/psc/15'] || {}).status, '| name:', (store.tables.users.filter((r) => r.u === 'sp/psc/15')[0] || {}).name);

for (const n of [2, 3, 4, 5, 6, 7, 8, 9]) console.log('admin' + n + ' = Admin' + n + '@2026:', matches(users['admin' + n], 'Admin' + n + '@2026') ? 'OK' : 'NO');
console.log('test/mb/01 still on its one-time password (SPpsc rule must NOT match):', !matches(users['test/mb/01'], 'SPpsc1@2027'));
