// Clear the forced-password-change flag on the given accounts, so the passwords
// already issued stay valid as-is instead of being replaced at first sign-in.
// Default targets are admin2-admin9; pass usernames as arguments for others
// (e.g. `node dev/clear-admin-pwtmp.mjs sp/psc/15`). Admin 1 is never included.
// Done as Admin 1 through the normal push path (snapshot -> edit -> push), so
// the server keeps its own copy of everything else.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const BASE = 'http://127.0.0.1:5174/functions/v1/app';
const TARGETS = process.argv.slice(2).filter((a) => !a.startsWith('-')).map((a) => a.toLowerCase())
  .filter((a) => a !== 'admin1');
if (!TARGETS.length) for (let n = 2; n <= 9; n++) TARGETS.push('admin' + n);

const store = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8'));
const now = Date.now();
const token = (store.tables.sessions || []).filter((s) => s.u === 'admin1' && new Date(s.expires_at).getTime() > now)[0]?.token;
if (!token) { console.log('no live admin1 session - sign in as Admin 1 first'); process.exit(1); }

async function post(act, body) {
  const r = await fetch(BASE + '?action=' + act, { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-token': token }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(act + ' -> ' + (j.error || 'http_' + r.status));
  return j;
}
async function get(act) {
  const r = await fetch(BASE + '?action=' + act, { headers: { 'x-app-token': token } });
  const j = await r.json();
  if (j.error) throw new Error(act + ' -> ' + j.error);
  return j;
}

const before = await get('snapshot');
const acc = before.acc || {};
const seen = TARGETS.map((u) => u + '=' + (acc[u] && acc[u].pw_tmp ? 'flagged' : 'clear'));
console.log('before:', seen.join(', '));
let touched = 0;
for (const u of TARGETS) {
  if (!acc[u] || typeof acc[u] !== 'object') { console.log('missing account record for', u); continue; }
  if (acc[u].pw_tmp !== true) continue;
  acc[u] = Object.assign({}, acc[u], { pw_tmp: false });
  touched++;
}
if (touched) await post('push', { docs: { acc } });
console.log('flag cleared on', touched, 'administrator account(s)');

// Read the persisted state back rather than trusting the response.
await new Promise((r) => setTimeout(r, 1500));
const after = ((JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8')).tables.kv.find((k) => k.key === 'acc') || {}).doc) || {};
console.log('after:', TARGETS.map((u) => u + '=' + (after[u] && after[u].pw_tmp ? 'STILL FLAGGED' : 'clear')).join(', '));
console.log('admin1 flag (untouched):', !!(after.admin1 && after.admin1.pw_tmp));
const still = Object.keys(after).filter((u) => /^sp\/psc\/\d+$/.test(u) && after[u] && after[u].pw_tmp);
console.log('members left needing a new password:', still.join(',') || 'none');
console.log('live sessions:', (JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8')).tables.sessions || []).map((s) => s.u).join(',') || 'none');
