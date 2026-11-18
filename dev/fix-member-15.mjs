// SP/PSC/15 was created but never signed in, then deactivated, and its display
// name ended up as "Member 15". The user asked for it to join the staff-ID
// password scheme, so this rebuilds it through the server's own "replace an
// unused account" path: same staff ID, proper SP/PSC/15 name, password
// SPpsc15@2027, status Active. The forced-change flag is then cleared because
// this password is meant to stay in use, like the other members.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const BASE = 'http://127.0.0.1:5174/functions/v1/app';
const U = 'sp/psc/15', NAME = 'SP/PSC/15', PW = 'SPpsc15@2027';

const store = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
const now = Date.now();
const token = (store.tables.sessions || []).filter((s) => s.u === 'admin1' && new Date(s.expires_at).getTime() > now)[0]?.token;
if (!token) { console.log('no live admin1 session - sign in as Admin 1 first'); process.exit(1); }
const accDoc = (store.tables.kv.find((k) => k.key === 'acc') || {}).doc || {};
const a15 = accDoc[U] || {};
console.log('before -> last sign-in:', a15.last ? new Date(a15.last).toISOString() : 'never', '| status:', a15.status || 'Active');
if (a15.last) { console.log('ABORT: the account has signed in before, so replacing it is refused by the server. Set the password another way.'); process.exit(2); }

async function post(act, body, tok) {
  const headers = { 'content-type': 'application/json' };
  if (tok) headers['x-app-token'] = tok;
  const r = await fetch(BASE + '?action=' + act, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error, j, status: r.status };
}
async function get(act) {
  const r = await fetch(BASE + '?action=' + act, { headers: { 'x-app-token': token } });
  return r.json();
}

const n = await post('newuser', { u: U, name: NAME, pw: PW, replace: true }, token);
console.log('replace account:', n.ok ? ('OK' + (n.j.replaced ? ' (replaced unused account)' : '')) : 'FAILED ' + (n.j.error || n.status));
if (!n.ok) process.exit(3);

// Lift pw_tmp so first sign-in does not demand a new password.
const snap = await get('snapshot');
const acc = snap.acc || {};
if (acc[U]) {
  acc[U] = Object.assign({}, acc[U], { pw_tmp: false });
  const p = await post('push', { docs: { acc } }, token);
  console.log('clear forced-change flag:', p.ok ? 'OK' : 'FAILED ' + (p.j.error || p.status));
} else console.log('account not visible in snapshot yet');

const l = await post('login', { u: U, pw: PW, dev: 'password check' });
console.log('sign in as SP/PSC/15 with the new password:', l.ok ? 'OK' : 'FAILED ' + (l.j.error || l.status),
  '| forced change on next login:', l.ok ? !!l.j.mustChange : 'n/a');
if (l.ok) await post('logout', {}, l.j.token);

const after = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
const row = (after.tables.users || []).filter((r) => r.u === U)[0];
console.log('stored name now:', row && row.name, '| status:', (after.tables.kv.find((k) => k.key === 'acc') || {}).doc[U].status,
  '| live sessions:', (after.tables.sessions || []).map((s) => s.u).join(',') || 'none');
