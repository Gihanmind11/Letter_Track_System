// One-off maintenance script: reset every account password EXCEPT Admin 1
// (the developer / super account). It uses the live office server's own
// `resetpw` action, so each user also receives the normal in-app
// "your password was reset by Admin 1" notice plus a syslog line, instead of
// a silent hash swap behind the running server's back.
//
//   admins  admin2-admin9 -> Admin{N}@2026  (the documented convention)
//   members sp/psc/.. , test/mb/01 -> fresh unique one-time password
//   every reset account gets pw_tmp so it must be changed at first sign-in
//
// The plaintext result list is written OUTSIDE the served project folder
// (%TEMP%\lt-pw-reset.json) on purpose: no credential files in the repo.
// It is re-written after EVERY single reset, so an early failure can never
// lose passwords that were already changed.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const DBFILE = resolve(root, 'lettertrack-data.json');
const OUT = resolve(process.env.TEMP || 'C:/Users/User/AppData/Local/Temp', 'lt-pw-reset.json');
const BASE = 'http://127.0.0.1:5174/functions/v1/app';
const SKIP = 'admin1'; // the developer account is never touched

const store = JSON.parse(readFileSync(DBFILE, 'utf8'));
const users = store.tables.users || [];
const byU = Object.fromEntries(users.map((r) => [r.u, r]));
const hashBefore = Object.fromEntries(users.map((r) => [r.u, String(r.hash)]));
const now = Date.now();

const sessRow = (store.tables.sessions || [])
  .filter((s) => s.u === SKIP && new Date(s.expires_at).getTime() > now)[0];
if (!sessRow) { console.log('NO_' + SKIP.toUpperCase() + '_SESSION  (sign in as ' + SKIP + ' in the browser first)'); process.exit(1); }
const TOKEN = sessRow.token;

const admins = users.filter((r) => /^admin[2-9][0-9]*$/.test(r.u)).map((r) => r.u).sort();
const members = users.filter((r) => !/^admin[0-9]+$/.test(r.u) && r.u !== SKIP).map((r) => r.u).sort();
const targets = [...admins, ...members];

const results = [];
function dump(extra) {
  writeFileSync(OUT, JSON.stringify(Object.assign({
    at: new Date().toISOString(), skipped: SKIP, note: 'Admin 1 password unchanged. Members must change their password at first sign-in.',
    counts: { admins: admins.length, members: members.length, done: results.length }, results,
  }, extra || {}), null, 2), { mode: 0o600 });
}
dump();
console.log('admins:', admins.length, '| members:', members.length, '| total to reset:', targets.length, '| skipped:', SKIP);

async function post(act, body) {
  const r = await fetch(BASE + '?action=' + act, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-app-token': TOKEN },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(act + ' -> ' + (j.error || 'http_' + r.status));
  return j;
}
async function get(act) {
  const r = await fetch(BASE + '?action=' + act, { method: 'GET', headers: { 'x-app-token': TOKEN } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(act + ' -> ' + (j.error || 'http_' + r.status));
  return j;
}

let failed = [];
for (const u of targets) {
  try {
    const j = await post('resetpw', { u });
    const pw = j.pw || ('Admin' + u.replace(/^admin/, '') + '@2026');
    results.push({ u, name: (byU[u] && byU[u].name) || u, kind: admins.includes(u) ? 'admin' : 'member', pw });
    dump();
    console.log('  reset', u, '->', admins.includes(u) ? 'convention' : 'one-time');
  } catch (e) {
    failed.push(u + ': ' + e.message);
    console.log('  FAILED', u, e.message);
  }
}

// pw_tmp: resetpw sets it for members; admins and any member that was missed
// get it through one acc-document push. Snapshot is a GET action.
let flagged = 0;
try {
  const snap = await get('snapshot');
  const acc = snap.acc && typeof snap.acc === 'object' ? snap.acc : {};
  let dirty = false;
  for (const u of results.map((r) => r.u)) {
    if (!acc[u] || typeof acc[u] !== 'object') continue;
    if (acc[u].pw_tmp === true) { flagged++; continue; }
    acc[u] = Object.assign({}, acc[u], { pw_tmp: true });
    flagged++; dirty = true;
  }
  if (dirty) await post('push', { docs: { acc } });
  console.log('pw_tmp active on', flagged, 'of', results.length, 'reset account(s)');
} catch (e) { console.log('pw_tmp step failed:', e.message); failed.push('pw_tmp: ' + e.message); }

// resetpw is not a push, so the server answers before its debounced flush writes
// the new hashes to disk. Reading the file immediately made this report say
// "hashes changed: 0" on a run that had in fact changed all 54 — a false alarm
// that looks like a failed reset. Wait for the write to land instead.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let after = JSON.parse(readFileSync(DBFILE, 'utf8')).tables.users;
for (let i = 0; i < 20; i++) {
  after = JSON.parse(readFileSync(DBFILE, 'utf8')).tables.users;
  if (after.filter((r) => r.u !== SKIP && String(r.hash) !== hashBefore[r.u]).length >= results.length) break;
  await sleep(500);
}
const hashAfter = Object.fromEntries(after.map((r) => [r.u, String(r.hash)]));
const changed = after.filter((r) => r.u !== SKIP && hashAfter[r.u] !== hashBefore[r.u]).map((r) => r.u);
const admin1Moved = after.filter((r) => r.u === SKIP && hashAfter[r.u] !== hashBefore[r.u]).map((r) => r.u);
const salted = after.filter((r) => /^pbkdf2\$/.test(String(r.hash))).length;
const live = JSON.parse(readFileSync(DBFILE, 'utf8')).tables.sessions || [];
console.log('hashes changed:', changed.length, '| admin1 moved (must be 0):', admin1Moved.length,
  '| salted pbkdf2 now:', salted, '| sessions:', live.map((s) => s.u).join(',') || 'none');
dump({ verify: { changed: changed.length, admin1Moved: admin1Moved.length, salted, failed } });
console.log('list written to', OUT, failed.length ? ('| issues: ' + failed.join('; ')) : '| no issues');
