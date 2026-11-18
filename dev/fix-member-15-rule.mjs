// Put SP/PSC/15 back on the staff-ID password rule.
//
// Its password had been changed again in the browser (the Reset password button
// on the Members & Admins Registration page issues a fresh one-time password
// that only appears in that dialog), so the SPpsc15@2027 rule no longer matched
// and the forced-change flag was back on. There is no "admin sets a chosen
// member password" action, so this goes through the real user path:
// resetpw -> sign in with the one-time password -> setpw(SPpsc15@2027) ->
// sign out -> clear pw_tmp as Admin 1.
import { readFileSync } from 'node:fs';
import { pbkdf2Sync } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const BASE = 'http://127.0.0.1:5174/functions/v1/app';
const U = 'sp/psc/15', PW = 'SPpsc15@2027';

const store = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
const now = Date.now();
const adminTok = (store.tables.sessions || []).filter((s) => s.u === 'admin1' && new Date(s.expires_at).getTime() > now)[0]?.token;
if (!adminTok) { console.log('no live admin1 session - sign in as Admin 1 first'); process.exit(1); }

async function post(act, body, tok) {
  const headers = { 'content-type': 'application/json' };
  if (tok) headers['x-app-token'] = tok;
  const r = await fetch(BASE + '?action=' + act, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j.error, j, status: r.status };
}

const rs = await post('resetpw', { u: U }, adminTok);
if (!rs.ok || !rs.j.pw) { console.log('resetpw failed:', rs.j.error || rs.status); process.exit(2); }
console.log('issued a one-time password so the account can be signed into');

const li = await post('login', { u: U, pw: rs.j.pw, dev: 'staff-id password setup' });
if (!li.ok) { console.log('login failed:', li.j.error || li.status); process.exit(3); }
const sp = await post('setpw', { o: rs.j.pw, n: PW }, li.j.token);
console.log('password set to the staff-ID rule:', sp.ok ? 'OK' : 'FAILED ' + (sp.j.error || sp.status));
await post('logout', {}, li.j.token);

// Clear the forced-change flag that resetpw put back on.
const snap = await (await fetch(BASE + '?action=snapshot', { headers: { 'x-app-token': adminTok } })).json();
const acc = snap.acc || {};
if (acc[U] && acc[U].pw_tmp) {
  acc[U] = Object.assign({}, acc[U], { pw_tmp: false });
  const p = await post('push', { docs: { acc } }, adminTok);
  console.log('forced-change flag cleared:', p.ok ? 'OK' : 'FAILED ' + (p.j.error || p.status));
}

await new Promise((r) => setTimeout(r, 1500));
const after = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
const h = String((after.tables.users.filter((r) => r.u === U)[0] || {}).hash || '');
const m = /^pbkdf2\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/.exec(h);
const got = m && pbkdf2Sync(PW, Buffer.from(m[2], 'base64'), Number(m[1]), 32, 'sha256').toString('base64') === m[3];
const a = ((after.tables.kv.find((k) => k.key === 'acc') || {}).doc || {})[U] || {};
console.log('offline check -> SPpsc15@2027 valid:', !!got, '| pw_tmp:', !!a.pw_tmp, '| status:', a.status,
  '| sessions:', (after.tables.sessions || []).map((s) => s.u).join(',') || 'none');
