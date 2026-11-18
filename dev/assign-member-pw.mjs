// Assign the fixed staff-ID passwords the administrator chose for members
// SP/PSC/06 ... SP/PSC/35:  SPpsc<N>@2027  (N has no leading zero).
//
// The server has no "admin sets a chosen member password" action, so this uses
// the real user path: sign in with the member's current one-time password,
// call setpw, sign out again. That also lifts pw_tmp, because these passwords
// are meant to stay in use rather than be changed at first login.
// Accounts outside 06-35 are not touched.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const LIST = resolve(process.env.TEMP || 'C:/Users/User/AppData/Local/Temp', 'lt-pw-reset.json');
const BASE = 'http://127.0.0.1:5174/functions/v1/app';
const FROM = Number(process.argv[2] || 6), TO = Number(process.argv[3] || 35);

const known = Object.fromEntries(JSON.parse(readFileSync(LIST, 'utf8')).results.map((r) => [r.u, r.pw]));
const ids = [];
for (let n = FROM; n <= TO; n++) ids.push('sp/psc/' + String(n).padStart(2, '0'));

async function post(act, body, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers['x-app-token'] = token;
  const r = await fetch(BASE + '?action=' + act, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error, j, status: r.status };
}

let done = 0; const problems = [];
for (const u of ids) {
  const cur = known[u];
  const nw = 'SPpsc' + Number(u.split('/')[2]) + '@2027';
  if (!cur) { problems.push(u + ': no current password recorded'); continue; }
  const l = await post('login', { u, pw: cur, dev: 'staff-id password setup' });
  if (!l.ok) { problems.push(u + ': login with current one-time password failed (' + (l.j.error || l.status) + ')'); continue; }
  const tok = l.j.token;
  const c = await post('setpw', { o: cur, n: nw }, tok);
  if (!c.ok) problems.push(u + ': setpw failed (' + (c.j.error || c.status) + ')');
  await post('logout', {}, tok);
  if (c.ok) { done++; console.log('  set', u, '->', nw, '(signed out again)'); }
}
console.log('passwords assigned:', done, '| accounts asked for:', ids.length);
if (problems.length) console.log('problems:', problems.join('; '));

// Prove the new credentials work and the old one-time ones are dead.
for (const u of [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]]) {
  const nw = 'SPpsc' + Number(u.split('/')[2]) + '@2027';
  const a = await post('login', { u, pw: nw, dev: 'password check' });
  if (a.ok) await post('logout', {}, a.j.token);
  console.log('login check', u, 'with new password:', a.ok ? 'OK' : 'FAILED ' + (a.j.error || a.status),
    '| forced-change flag still on:', a.ok ? !!a.j.mustChange : 'n/a');
  const b = await post('login', { u, pw: known[u], dev: 'old credential check' });
  if (b.ok) await post('logout', {}, b.j.token);
  console.log('login check', u, 'with the old one-time password:', b.ok ? 'STILL WORKS (bad)' : 'rejected (correct)');
}
const store = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
console.log('live sessions after cleanup:', (store.tables.sessions || []).map((s) => s.u).join(',') || 'none');
console.log('names on record:', ids.map((u) => { const r = (store.tables.users || []).filter((x) => x.u === u)[0]; return r && r.name; }).join(','));
