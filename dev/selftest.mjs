// LetterTrack self-test.
//
// Copies the app and the live data file into a throwaway folder, starts a second
// office server on a sandbox port against that copy, and checks the security and
// integrity rules that are easy to break by accident:
//
//   * a letter whose section / type carries markup is refused, not stored
//   * an attachment needs the session in a header — a token in the query string is
//     refused, and the file is unreachable once no letter points at it
//   * an attachment cannot be deleted through the HTTP surface at all
//   * the health page only answers the machine running the server
//   * a corrected display name moves the profile, the address and the notices with it
//   * alert settings are normalised rather than trusted, and only their owner or an
//     administrator holding the users permission may write them
//   * the office-wide alert defaults can only be rewritten by a settings holder
//   * the delivery trail — delivered, read, repeated — is written by the server and a
//     browser can neither forge it nor roll it back, and an unread notice is repeated to
//     the same officer on the server's own clock until they read it or the office says stop
//   * six failed sign-ins cool an account down instead of staying guessable
//   * notifications are emailed by the server itself, against a throwaway mailbox on this
//     PC: one per notice, to the address the app shows, never to an officer whose address is
//     missing (they are parked, not failed), never a replay of what predates the channel,
//     inside the per-pass and per-day limits, and a browser cannot claim it emailed one
//   * a restore keeps a copy of what it is about to replace
//   * the retention pass moves three-year-old rows into .archive
//   * /admin/shutdown stops the server cleanly, which is how the watchdog avoids
//     killing it mid-save
//
// The production folder is only ever read. Run it with:  node dev/selftest.mjs
//
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer as netServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const PROJ = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
async function unusedPort() {
  const probe = netServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
  const value = String(probe.address().port);
  await new Promise((resolve) => probe.close(resolve));
  return value;
}
// A fixed default port could belong to another LetterTrack process. The readiness check below
// also requires this child's own boot message, so a compatible but unrelated server is never
// mistaken for the disposable instance that is about to receive restore/delete calls.
const PORT = process.argv.find((a) => /^\d{4,5}$/.test(a)) || await unusedPort();
const API = 'http://127.0.0.1:' + PORT;
const TOKEN = '00000000-0000-4000-8000-000000000001';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  — ' + String(extra).slice(0, 200) : '')); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- sandbox --------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'lt-selftest-'));
let child = null, fakeSmtp = null, bootMark = 0;
const serverOut = [];
function childRunning(c) { return !!c && c.exitCode === null && !c.signalCode; }
function childExit(c) {
  if (!childRunning(c)) return Promise.resolve(true);
  return new Promise((resolve) => c.once('exit', () => resolve(true)));
}
async function stopSandbox() {
  const c = child;
  if (!childRunning(c)) { if (child === c) child = null; return true; }
  const gone = childExit(c);
  await fetch(API + '/admin/shutdown', { method: 'POST' }).catch(() => {});
  if (!await Promise.race([gone, sleep(9000).then(() => false)])) {
    try { c.kill(); } catch { /* already gone */ }
    await Promise.race([childExit(c), sleep(3000).then(() => false)]);
  }
  const stopped = !childRunning(c);
  if (stopped && child === c) child = null;
  return stopped;
}
try {
for (const f of ['index.html', 'supabase-config.js', 'office-server.mjs', 'lettertrack-data.json']) cpSync(join(PROJ, f), join(dir, f));
cpSync(join(PROJ, 'functions'), join(dir, 'functions'), { recursive: true });
cpSync(join(PROJ, 'vendor'), join(dir, 'vendor'), { recursive: true });
cpSync(join(PROJ, 'assets'), join(dir, 'assets'), { recursive: true });

const db = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8'));
const T = db.tables;
const now = Date.now(), iso = (x) => new Date(x).toISOString();
T.sessions = (T.sessions || []).filter((r) => r && r.token !== TOKEN);
T.sessions.push({ token: TOKEN, u: 'admin1', dev: 'selftest', created_at: iso(now), expires_at: iso(now + 2 * 3600e3) });
// A three-year-old audit row and notification, so the retention pass has something
// to find. Written before the server starts, because the client would otherwise
// refuse to accept them back.
const OLD = now - 800 * 864e5;
T.audit = T.audit || []; T.outbox = T.outbox || []; T.syslog = T.syslog || [];
T.audit.push({ id: 'selftest-old-audit', at: iso(OLD), by: 'selftest', lid: '', ref: 'OLD-AUDIT', t: 'row older than the retention window' });
T.outbox.push({ id: 'selftest-old-notice', at: iso(OLD), doc: { id: 'selftest-old-notice', at: OLD, to: 'Admin 1', sub: 'OLD NOTICE', body: 'older than the retention window', read: false, sent: false } });
const auditBefore = T.audit.length, outboxBefore = T.outbox.length;
writeFileSync(join(dir, 'lettertrack-data.json'), JSON.stringify({ savedAt: iso(now), tables: T }));

// The child is restartable because the mailer (and the webhook) are read only when the
// process starts — email.json is boot-time configuration, exactly as it is in the office,
// so the email section has to shut the sandbox server down and boot it again.
function bootSandbox() {
  bootMark = serverOut.length;
  child = spawn(process.execPath, [join(PROJ, 'office-server.mjs'), dir, PORT], { cwd: PROJ });
  child.stdout.on('data', (b) => serverOut.push(String(b)));
  child.stderr.on('data', (b) => serverOut.push(String(b)));
  child.on('error', (e) => serverOut.push('sandbox spawn error: ' + String(e && e.message || e)));
}
bootSandbox();

const hdr = (extra) => Object.assign({ 'content-type': 'application/json', 'x-app-token': TOKEN }, extra || {});
const call = async (action, body) => {
  const r = await fetch(API + '/functions/v1/app?action=' + action, { method: 'POST', headers: hdr(), body: JSON.stringify(Object.assign({ action }, body || {})) });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    if (!childRunning(child)) return false;
    const ownBoot = serverOut.slice(bootMark).join('').indexOf('LetterTrack office server is running.') > -1;
    if (ownBoot) {
      try { const r = await fetch(API + '/status?json=1', { signal: AbortSignal.timeout(1500) }); if (r.ok) return true; } catch { /* not up yet */ }
    }
    await sleep(500);
  }
  return false;
}

// The same two-step the office uses for a restart: ask the server to stop itself (so the
// debounced save is flushed), wait for the process to go, boot a new one against the same
// folder. Anything read only at boot — email.json, webhook.json, the history cut-off —
// changes here and nowhere else. Never boot a replacement beside a child that is still alive.
async function restartSandbox() {
  if (!await stopSandbox()) return false;
  bootSandbox();
  return waitForServer();
}

console.log('\nLetterTrack self-test — sandbox ' + dir + ' on port ' + PORT + '\n');
if (!await waitForServer()) throw new Error('The spawned sandbox server never answered /status: ' + serverOut.slice(bootMark).join('').slice(-300));

// ---- 1. markup in a letter is refused ------------------------------------
const XSS = 'xss-' + now;
const badPush = await call('push', { letters: [
  { id: String(now) + '-zz1', ref: 'ACC-IN-2026-9001', subject: 'Ordinary letter', section: 'ගිණුම්', type: 'Incoming', status: 'Created', admin: 'Admin 1', start: now, due: now, files: [] },
  { id: XSS, ref: 'ACC-IN-2026-9002', subject: 'Injected', section: '<img src=x onerror=alert(1)>', type: 'Incoming', status: 'Created', admin: 'Admin 1', start: now, due: now, files: [] },
] });
const refused = (badPush.j.skipped || []).flatMap((s) => s.ids || []);
ok('a letter whose section carries markup is refused', refused.indexOf(XSS) > -1, JSON.stringify(badPush.j));
const stored = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.letters || [];
ok('the refused letter never reaches the store', !stored.some((r) => String(r.id) === XSS));
ok('the valid letter in the same batch was still stored', stored.some((r) => String(r.id) === String(now) + '-zz1'));

// ---- 2. attachments -------------------------------------------------------
const bytes = Buffer.from('%PDF-1.4\n% self-test attachment\n%%EOF\n', 'utf8');
const up = await fetch(API + '/files?name=selftest.pdf', { method: 'POST', headers: { 'x-app-token': TOKEN, 'content-type': 'application/pdf' }, body: bytes });
const upJ = await up.json().catch(() => ({}));
const fid = upJ.fid || '';
ok('an upload with the session header is stored', up.status === 200 && !!fid, JSON.stringify(upJ));
ok('the stored id is not predictable from the clock alone', /^a[0-9a-z]{8,26}\.[a-z0-9]{1,5}$/.test(fid) && /[0-9a-f]{12}/.test(fid), fid);

const noTok = await fetch(API + '/files/' + encodeURIComponent(fid));
ok('an attachment without any session is refused', noTok.status === 401, noTok.status);
const qTok = await fetch(API + '/files/' + encodeURIComponent(fid) + '?t=' + TOKEN);
ok('the session token is no longer accepted in the URL', qTok.status === 401, qTok.status);
const got = await fetch(API + '/files/' + encodeURIComponent(fid), { headers: { 'x-app-token': TOKEN } });
const gotBuf = Buffer.from(await got.arrayBuffer());
ok('an attachment opens for the signed-in session', got.status === 200 && gotBuf.equals(bytes), got.status);
ok('an attachment response is never cacheable', (got.headers.get('cache-control') || '').indexOf('no-store') > -1, got.headers.get('cache-control'));
const del = await fetch(API + '/files/' + encodeURIComponent(fid), { method: 'DELETE', headers: { 'x-app-token': TOKEN } });
ok('attachments cannot be deleted over HTTP', del.status === 405, del.status);

// Point a letter at it, then drop the reference and see it become unreachable after
// the grace window — the sweep and the reachability rule are the only deletion path.
await call('push', { letters: [{ id: String(now) + '-zz2', ref: 'ACC-IN-2026-9003', subject: 'Holds the file', section: 'ගිණුම්', type: 'Incoming', status: 'Created', admin: 'Admin 1', start: now, due: now, files: [{ name: 'selftest.pdf', fid, size: bytes.length }] }] });
const live = await fetch(API + '/files/' + encodeURIComponent(fid), { headers: { 'x-app-token': TOKEN } });
ok('a referenced attachment stays reachable', live.status === 200, live.status);
const rogue = await fetch(API + '/files?name=rogue.pdf', { method: 'POST', headers: { 'x-app-token': TOKEN, 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4\n% nobody references this\n%%EOF\n') });
const rogueId = (await rogue.json()).fid;
ok('an upload that is still waiting to be saved is reachable', (await fetch(API + '/files/' + encodeURIComponent(rogueId), { headers: { 'x-app-token': TOKEN } })).status === 200);
const ghost = await fetch(API + '/files/a000000000000.pdf', { headers: { 'x-app-token': TOKEN } });
ok('a file that is not on the server is a plain 404', ghost.status === 404, ghost.status);

// ---- 3. sign-in cooldown --------------------------------------------------
let last = null;
for (let i = 0; i < 7; i++) last = await fetch(API + '/functions/v1/app?action=login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'login', u: 'admin1', pw: 'wrong-password-' + i, dev: 'selftest' }) });
const coolBody = await last.json().catch(() => ({}));
ok('repeated wrong passwords end in a cooldown instead of staying guessable', last.status === 429 && coolBody.error === 'slow_down', last.status + ' ' + JSON.stringify(coolBody));
ok('the cooldown tells the browser how long to wait', Number(coolBody.wait) > 0, JSON.stringify(coolBody));
// A login writes the account document, and only pushes flush at once, so this one
// needs the debounce to elapse first.
await sleep(700);
const accRow = (JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.kv || []).find((r) => r.key === 'acc') || {};
ok('the cooldown is stored on the account so it survives a restart', Number(accRow.doc && accRow.doc.admin1 && accRow.doc.admin1.cool) > Date.now(), JSON.stringify(accRow.doc && accRow.doc.admin1 && accRow.doc.admin1.cool));

// ---- 3b. one notice, one row ----------------------------------------------
// appendOutbox used to key the row by its own uuid while the document carried a different
// id, and push() mirrors the outbox back by document id, so every notification the server
// created was stored twice as soon as a browser pushed — and only one of the two copies
// could ever be marked read. The office log reached 466 rows for about 130 notices.
// The sandbox copy still holds the historical twins, so this test looks only at rows the
// run itself creates.
const obBefore = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
const idsBefore = new Set(obBefore.map((r) => r.id));
const nu = await call('newuser', { u: 'selftest/ob/01', name: 'Selftest Notice', pw: 'SelftestPw123' });
await sleep(700);   // newuser writes through saveAcc/appendOutbox, which flush on the debounce
let obRows = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
const fresh = obRows.filter((r) => !idsBefore.has(r.id));
ok('creating an account notified the new user', nu.j && nu.j.ok === true && fresh.length > 0, JSON.stringify(nu.j) + ' fresh rows ' + fresh.length);
ok('a notification the server just created is stored under one key', fresh.every((r) => r.id === r.doc.id),
  fresh.slice(0, 3).map((r) => r.id + ' vs ' + (r.doc && r.doc.id)).join(', '));
const obCount = obRows.length;
const snap = await (await fetch(API + '/functions/v1/app?action=snapshot', { headers: { 'x-app-token': TOKEN } })).json().catch(() => ({}));
await call('push', { outbox: (snap.outbox || []).map((o) => Object.assign({}, o)) });
obRows = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
const stillOne = obRows.filter((r) => !idsBefore.has(r.id));
ok('a browser mirroring the whole outbox back stores no duplicate row', obRows.length === obCount && stillOne.length === fresh.length,
  obCount + ' -> ' + obRows.length + ' rows, fresh ' + fresh.length + ' -> ' + stillOne.length + ', snapshot had ' + (snap.outbox || []).length);

// ---- 3c. correcting a display name ----------------------------------------
// A name typed wrong when the account was made follows that officer through the directory,
// the profile document, the address book and every notice addressed to them. setname is the
// one place that fixes all four without re-creating the account.
const readKv = (key) => {
  const rows = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.kv || [];
  const r = rows.find((x) => x.key === key);
  return r && r.doc && typeof r.doc === 'object' && !Array.isArray(r.doc) ? r.doc : {};
};
const NU = 'selftest/name/01', OLDNM = 'Selftest ,', NEWNM = 'Selftest Renamed';
await call('newuser', { u: NU, name: OLDNM, pw: 'SelftestPw123' });
const profSeed = readKv('prof'); profSeed[OLDNM] = { full: OLDNM, desig: 'Senior Clerk', phone: '0770000000' };
const emSeed = readKv('em'); emSeed[OLDNM] = 'selftest@example.com';
await call('push', {
  docs: { prof: profSeed, em: emSeed },
  outbox: [{ id: 'selftest-rename-notice', at: now, to: OLDNM, sub: 'NOTICE FOR THE ACCOUNT BEING RENAMED', body: 'planted by the self-test', read: false, sent: false }],
});
const rn = await call('setname', { u: NU, name: NEWNM });
await sleep(700);
const after = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables;
const urow = (after.users || []).find((r) => r.u === NU) || {};
ok('the account now carries the corrected name', rn.j && rn.j.ok === true && urow.name === NEWNM, JSON.stringify(rn.j) + ' row ' + JSON.stringify(urow));
const profNow = (after.kv || []).find((r) => r.key === 'prof') || {}, emNow = (after.kv || []).find((r) => r.key === 'em') || {};
ok('the profile entry moved with the name and kept its fields',
  !!profNow.doc && profNow.doc[OLDNM] === undefined && !!profNow.doc[NEWNM] && profNow.doc[NEWNM].desig === 'Senior Clerk', JSON.stringify(profNow.doc && profNow.doc[NEWNM]));
ok('the address book entry moved too', !!emNow.doc && emNow.doc[OLDNM] === undefined && emNow.doc[NEWNM] === 'selftest@example.com', JSON.stringify(emNow.doc && emNow.doc[NEWNM]));
const obNow = after.outbox || [];
ok('a notice already delivered follows the officer',
  obNow.some((r) => r.doc && r.doc.id === 'selftest-rename-notice' && r.doc.to === NEWNM) && !obNow.some((r) => r.doc && r.doc.to === OLDNM),
  obNow.filter((r) => r.doc && /Selftest/.test(String(r.doc.to))).map((r) => r.doc.to).join(','));
ok('the rename is recorded in the activity log', (after.syslog || []).some((r) => /Renamed account/.test(String(r.t))), (after.syslog || []).slice(-2).map((r) => r.t).join(' / '));
const taken = await call('setname', { u: NU, name: 'Admin 1' });
ok('a name another account already uses is refused', taken.j && taken.j.error === 'name_taken', JSON.stringify(taken.j));
const selfRename = await call('setname', { u: 'admin1', name: 'Gihan M' });
ok('Admin 1 cannot rename their own account from this form', selfRename.j && selfRename.j.error === 'self', JSON.stringify(selfRename.j));
const bad = await call('setname', { u: NU, name: '<b>bold</b>' });
ok('markup in a display name is refused', bad.j && bad.j.error === 'invalid_name', JSON.stringify(bad.j));
const lgn = await call('login', { u: NU, pw: 'SelftestPw123', dev: 'selftest' });
ok('the renamed account still signs in with the same username and password', lgn.j && lgn.j.ok === true, JSON.stringify(lgn.j));
const MTOK = (lgn.j && lgn.j.token) || '';
const callAs = async (token, action, body) => {
  const r = await fetch(API + '/functions/v1/app?action=' + action, {
    method: 'POST', headers: hdr({ 'x-app-token': token }), body: JSON.stringify(Object.assign({ action }, body || {})),
  });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};

// ---- 3c2. staff section allocation and account cleanup ---------------------
const cleanupFixtures = [
  { u: 'sp/psc/000000005', name: 'Selftest Keep Institution' },
  { u: 'sp/psc/000000026', name: 'Selftest Keep Accounts' },
  { u: 'sp/psc/000000031', name: 'Selftest Keep Exam' },
  { u: 'sp/psc/000000020', name: 'Selftest Remove Institution Boundary' },
  { u: 'sp/psc/000000028', name: 'Selftest Remove Accounts Boundary' },
  { u: 'sp/psc/999999999', name: 'Selftest Remove Other Member' },
];
const cleanupTarget = cleanupFixtures[cleanupFixtures.length - 1];
let cleanupFixturesReady = true;
for (const fixture of cleanupFixtures) {
  const created = await call('newuser', { u: fixture.u, name: fixture.name, pw: 'SelftestPw123' });
  if (!created.j || !created.j.ok) cleanupFixturesReady = false;
}
const cleanupProf = readKv('prof'), cleanupEm = readKv('em');
cleanupProf[cleanupTarget.name] = { full: cleanupTarget.name, staff: 'SP/PSC/999999999' };
cleanupEm[cleanupTarget.name] = 'remove-member@selftest.local';
await call('push', { docs: { prof: cleanupProf, em: cleanupEm } });
await sleep(700);
const deniedCleanup = await callAs(MTOK, 'cleanupmembers', {});
const adminsBeforeCleanup = new Set((JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.users || [])
  .filter((u) => /^admin[1-9]\d*$/i.test(u.u)).map((u) => u.u));
const cleanupResult = await call('cleanupmembers', {});
await sleep(700);
const cleanupTables = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables;
const cleanupUsers = cleanupTables.users || [];
const cleanupAccRow = (cleanupTables.kv || []).find((r) => r.key === 'acc') || {};
const cleanupAccDoc = cleanupAccRow.doc || {};
const retainedFixtureUsers = cleanupFixtures.slice(0, 3).every((fixture) => cleanupUsers.some((u) => u.u === fixture.u));
const adminsAfterCleanup = new Set(cleanupUsers.filter((u) => /^admin[1-9]\d*$/i.test(u.u)).map((u) => u.u));
const unexpectedMember = cleanupUsers.filter((u) => {
  const m = /^sp\/psc\/(\d+)$/i.exec(u.u);
  if (!m || (cleanupAccDoc[u.u] && cleanupAccDoc[u.u].role === 'admin')) return false;
  const n = Number(m[1]);
  return !((n >= 5 && n <= 20) || (n >= 26 && n <= 28) || (n >= 31 && n <= 34));
});
ok('members cannot run the SP/PSC cleanup', deniedCleanup.j && deniedCleanup.j.error === 'forbidden', JSON.stringify(deniedCleanup.j));
ok('Admin 1 cleanup removes only out-of-range SP/PSC member accounts',
  cleanupFixturesReady && cleanupResult.j && cleanupResult.j.ok
    && cleanupFixtures.slice(3).every((fixture) => cleanupResult.j.removedUsers.some((u) => u.u === fixture.u)
      && !cleanupUsers.some((u) => u.u === fixture.u))
    && unexpectedMember.length === 0,
  JSON.stringify({ result: cleanupResult.j && cleanupResult.j.removed, unexpectedMember: unexpectedMember.map((u) => u.u) }));
ok('members in each requested range and all administrator accounts are retained',
  cleanupFixturesReady && retainedFixtureUsers && adminsBeforeCleanup.size === adminsAfterCleanup.size
    && [...adminsBeforeCleanup].every((u) => adminsAfterCleanup.has(u)));
ok('cleanup removes the deleted member profile, email, sessions and account settings',
  !(cleanupAccDoc[cleanupTarget.u]) && !(readKv('prof')[cleanupTarget.name])
    && !(readKv('em')[cleanupTarget.name])
    && !(cleanupTables.sessions || []).some((s) => s.u === cleanupTarget.u));

// ---- 3d. the alert policy --------------------------------------------------
// Two documents decide when a notification may interrupt somebody: set.alerts holds the
// office-wide defaults (the settings permission owns them) and acc.<user>.prefs.alert holds
// that officer's own override. Both are normalised rather than refused, because the block is
// read back by the server and handed to every browser - a malformed value should fall back to
// a sensible setting, not wedge the account's whole preferences document.
const junk = await callAs(MTOK, 'alertpref', {
  prefs: { mode: 'bogus', sound: 'yes', desktop: 1, pin: null, quiet: '25:99-24:00', snooze: 9999, cats: { assign: false, evil: 'x' }, invented: 'drop me' },
});
// alertpref writes through saveAcc, which flushes on the server's debounce, so the file
// only holds the new block a moment later. Reading it straight away sees the previous one.
await sleep(700);
const accJunk = readKv('acc'), mine = (accJunk[NU] || {}).prefs || {};
ok('an officer can set their own alert settings', junk.j && junk.j.ok === true, JSON.stringify(junk.j));
ok('a made-up mode falls back to inheriting the office default', mine.alert && mine.alert.mode === 'inherit', JSON.stringify(mine.alert));
ok('only true or false counts as a switch, everything else inherits',
  mine.alert && mine.alert.sound === null && mine.alert.desktop === null && mine.alert.pin === null, JSON.stringify(mine.alert));
ok('an impossible quiet-hours window is turned off instead of stored', mine.alert && mine.alert.quiet === '', JSON.stringify(mine.alert && mine.alert.quiet));
ok('a category switch survives and unknown keys are dropped',
  mine.alert && mine.alert.cats && mine.alert.cats.assign === false && mine.alert.evil === undefined && mine.alert.invented === undefined, JSON.stringify(mine.alert));
ok('per-account settings do not carry the office-only keys',
  mine.alert && mine.alert.on === undefined && mine.alert.snooze === undefined, JSON.stringify(mine.alert));
const cross = await callAs(MTOK, 'alertpref', { u: 'admin2', prefs: { mode: 'off' } });
ok('an ordinary member cannot set somebody else’s alerts', cross.j && cross.j.error === 'forbidden', JSON.stringify(cross.j));
const byAdmin = await call('alertpref', { u: NU, prefs: { mode: 'urgent', sound: false, quiet: '21:00-07:00' } });
await sleep(700);
const accAdm = readKv('acc')[NU] || {};
ok('an administrator can set one account’s alerts', byAdmin.j && byAdmin.j.ok === true, JSON.stringify(byAdmin.j));
ok('the block the server answered is the block that was stored',
  byAdmin.j && JSON.stringify(byAdmin.j.alert) === JSON.stringify((accAdm.prefs || {}).alert), JSON.stringify(accAdm.prefs && accAdm.prefs.alert));
ok('an override left unset still inherits', (accAdm.prefs || {}).alert.pin === null, JSON.stringify(accAdm.prefs && accAdm.prefs.alert));
const obAfter = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
ok('the officer is told their alerts were changed',
  obAfter.some((r) => r.doc && r.doc.to === NEWNM && /alert settings were changed/i.test(String(r.doc.sub))),
  obAfter.slice(-3).map((r) => r.doc && r.doc.sub).join(' / '));
const setPush = await call('push', { docs: { set: { late: 3, esc: 2, alerts: { mode: 'quiet', sound: false, snooze: 99999, quiet: 'nope', cats: { overdue: false }, junkkey: '<svg>' } } } });
await sleep(700);
const setDoc = readKv('set');
ok('the office defaults are stored with every key filled',
  setDoc.alerts && setDoc.alerts.mode === 'quiet' && setDoc.alerts.on === true && setDoc.alerts.pin === false, JSON.stringify(setDoc.alerts));
ok('an out-of-range snooze is capped, not trusted', Number(setDoc.alerts.snooze) === 720, setDoc.alerts.snooze);
ok('a bad quiet-hours string in the defaults becomes off', setDoc.alerts.quiet === '', JSON.stringify(setDoc.alerts.quiet));
ok('unmuting is the default and only a listed category can be muted',
  setDoc.alerts.cats && setDoc.alerts.cats.overdue === false && setDoc.alerts.cats.assign === true && setDoc.alerts.junkkey === undefined, JSON.stringify(setDoc.alerts.cats));
ok('the settings document keeps its ordinary fields', Number(setDoc.late) === 3 && Number(setDoc.esc) === 2, JSON.stringify(setDoc));
const memberSet = await callAs(MTOK, 'push', { docs: { set: { late: 9, esc: 9, alerts: { mode: 'all' } } } });
await sleep(700);
ok('an account without the settings permission cannot rewrite them',
  (memberSet.j.skipped || []).some((s) => /settings/.test(String(s.part + s.why))) && readKv('set').alerts.mode === 'quiet',
  JSON.stringify(memberSet.j));

// ---- 3e. the snapshot keeps the NEWEST rows --------------------------------
// snapshot() capped syslog and outbox while reading them in ascending order, so past
// the cap an admin browser received the oldest 500 notifications and the newest ones
// simply never arrived - the notification centre would look frozen even though the
// server file was complete. The office was at 466 rows and a letter generates about
// ten notices, so this was days away from biting.
// The copied office outbox can already exceed the cap, so the bulk rows deliberately stay
// old. One freshly written target must still win the newest-first window: an oldest-first
// query omits it, while the old marker proves the payload really is capped. Keeping the
// other rows old also preserves the delivery and email-cut-off fixtures that follow.
const BASE = now - 40 * 864e5;
const PLANT = 1300;
const NEWEST = 'selftest-cap-newest';
const plant = [];
for (let i = 0; i < PLANT; i++) {
  plant.push({ id: 'selftest-cap-' + String(i).padStart(5, '0'), at: BASE + i * 1000,
    to: 'Selftest Admin', sub: 'CAP NOTICE ' + i, body: 'planted by the self-test', read: false, sent: false });
}
plant.push({ id: NEWEST, at: Date.now(), to: 'Selftest Admin',
  sub: 'CAP NOTICE newest', body: 'planted by the self-test', read: false, sent: false });
await call('push', { outbox: plant });
await sleep(700);
const capSnap = await (await fetch(API + '/functions/v1/app?action=snapshot', { headers: { 'x-app-token': TOKEN } })).json().catch(() => ({}));
const seen = new Set((capSnap.outbox || []).map((o) => o && o.id));
ok('the snapshot still hands an admin the newest notifications past the cap',
  seen.has(NEWEST) && !seen.has('selftest-cap-00000'),
  'got ' + (capSnap.outbox || []).length + ' rows; fresh target seen ' + seen.has(NEWEST));
const sysAt = (capSnap.sys || []).map((r) => Number(r.at));
let sysDesc = true;
for (let i = 1; i < sysAt.length; i++) if (sysAt[i] > sysAt[i - 1]) { sysDesc = false; break; }
ok('the activity log reaches the browser newest first', sysDesc, sysAt.slice(0, 4).join(' , ') + ' ... ' + sysAt.slice(-2).join(' , '));
ok('the notification payload stays bounded', (capSnap.outbox || []).length <= 1200, String((capSnap.outbox || []).length));

// A member's cap must be applied AFTER addressing the query to that member. These rows are
// deliberately old so they do not disturb the delivery/email windows below: 2501 notices for
// somebody else are newer than this member's target, so the old global-limit-then-filter code
// omits the target even though the server has it. Seventy-five own rows share one timestamp to
// exercise the id half of the history cursor as well as the timestamp half.
const FLOOD_BASE = now - 50 * 864e5, OWN_BASE = FLOOD_BASE - 2000;
const flood = [], ownPageRows = [];
for (let i = 0; i < 2501; i++) flood.push({ id: 'selftest-member-flood-' + String(i).padStart(5, '0'),
  at: FLOOD_BASE + i * 1000, to: 'Selftest Admin', sub: 'MEMBER FLOOD ' + i,
  body: 'planted by the self-test', read: false, sent: false });
for (let i = 0; i < 75; i++) ownPageRows.push({ id: 'selftest-member-own-' + String(i).padStart(3, '0'),
  at: OWN_BASE, to: NEWNM, sub: 'OWN PAGE ' + i, body: 'planted by the self-test', read: false, sent: false });
ownPageRows.push({ id: 'selftest-member-target', at: OWN_BASE - 1000, to: NEWNM,
  sub: 'OWN OLDEST TARGET', body: 'planted by the self-test', read: false, sent: false });
await call('push', { outbox: flood.slice(0, 1300) });
await call('push', { outbox: flood.slice(1300) });
await call('push', { outbox: ownPageRows });
await sleep(900);
const memberSnap = await fetch(API + '/functions/v1/app?action=snapshot', { headers: { 'x-app-token': MTOK } })
  .then((r) => r.json()).catch(() => ({}));
const memberIds = new Set((memberSnap.outbox || []).map((o) => o && o.id));
ok('a member snapshot filters to its recipient before applying the 2500-row cap',
  memberIds.has('selftest-member-target') && ![...memberIds].some((id) => String(id).indexOf('selftest-member-flood-') === 0),
  'own rows ' + memberIds.size + '; oldest target seen ' + memberIds.has('selftest-member-target'));
let cursor = null, history = [], historyPages = 0, historyScope = '';
do {
  const q = '&limit=25&scope=all' + (cursor ? '&before=' + encodeURIComponent(cursor.at) + '&beforeId=' + encodeURIComponent(cursor.id) : '');
  const hj = await fetch(API + '/functions/v1/app?action=notifications' + q, { headers: { 'x-app-token': MTOK } })
    .then((r) => r.json()).catch(() => ({}));
  if (!hj.ok) { cursor = null; break; }
  historyScope = hj.scope; history.push(...(hj.outbox || [])); cursor = hj.next || null; historyPages++;
} while (cursor && historyPages < 12);
const historyIds = history.map((o) => o && o.id), historySet = new Set(historyIds);
ok('older history reaches the browser in keyset pages without duplicate rows',
  cursor === null && historyPages >= 4 && historySet.size === historyIds.length,
  historyPages + ' page(s), ' + historyIds.length + ' row(s), cursor ' + JSON.stringify(cursor));
ok('history paging includes every same-timestamp row and the oldest target',
  ownPageRows.every((o) => historySet.has(o.id)), 'found ' + ownPageRows.filter((o) => historySet.has(o.id)).length + ' of ' + ownPageRows.length);
ok('a member asking for scope=all still receives only their own history',
  historyScope === 'mine' && history.every((o) => o && o.to === NEWNM), historyScope);
ok('the history endpoint requires a live session',
  (await fetch(API + '/functions/v1/app?action=notifications')).status === 401);

// Selective deletion is the one exception to the mirror-only outbox contract. It is
// deliberately recipient-scoped: a member can clean up their own notice, never somebody
// else's, while an account administrator can remove office rows by their stored keys.
await call('push', { outbox: [
  { id: 'selftest-delete-own', at: now, to: NEWNM, sub: 'DELETE OWN', body: 'sandbox only', read: false, sent: false },
  { id: 'selftest-delete-other', at: now, to: 'Admin 1', sub: 'DELETE OTHER', body: 'sandbox only', read: false, sent: false },
] });
await sleep(900);
const delOwn = await callAs(MTOK, 'push', { delOutbox: ['selftest-delete-own', 'selftest-delete-other', 'bad id'] });
await sleep(900);
let delRows = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
ok('a member can delete their own notification', !delRows.some((r) => r.id === 'selftest-delete-own'), JSON.stringify(delOwn.j));
ok('a member cannot delete another officer’s notification',
  delRows.some((r) => r.id === 'selftest-delete-other')
    && (delOwn.j.skipped || []).some((x) => x.part === 'delete notifications' && (x.ids || []).includes('selftest-delete-other')),
  JSON.stringify(delOwn.j));
ok('a malformed notification deletion id is refused',
  (delOwn.j.skipped || []).some((x) => x.part === 'delete notifications' && /bad id/.test(x.why)), JSON.stringify(delOwn.j));
await call('push', { delOutbox: ['selftest-delete-other'] });
await sleep(900);
delRows = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
ok('an account administrator can delete the remaining office notification', !delRows.some((r) => r.id === 'selftest-delete-other'));

// ---- 3f. the delivery trail is written by the server ------------------------
// The office asked for delivery that can be guaranteed, and a guarantee is only worth
// what the record of it is worth. So: a notice counts as DELIVERED when the officer's own
// snapshot takes it (the server is the only party that knows a hand-over happened), READ is
// timed by the server when a browser first reports it, and neither of those can be rolled
// back or invented by any browser pushing its copy of the outbox. On top of that the server
// repeats an unread, already-delivered notice to the SAME officer on its own clock — the
// ladder runs without anyone clicking, and stops the moment the office sets it to 0.
const DGV = (id, to, extra) => Object.assign({ id: id, at: Date.now(), to: to,
  sub: 'DELIVERY ' + id, body: 'planted by the self-test', read: false, sent: false }, extra || {});
const readDlv = () => {
  const t = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
  const m = {};
  for (const r of t) if (r.doc && String(r.doc.id).indexOf('selftest-dlv-') === 0) m[r.doc.id] = r.doc;
  return m;
};
const dg = (m, k) => m[k] || {};
// The sandbox server and this script are separate processes, and on Windows their
// Date.now() calls can land on opposite sides of the same ~16 ms clock tick, so a stamp
// the server wrote AFTER this script started can read as a few milliseconds earlier. The
// trail is therefore compared for freshness and for not having moved, not against a
// clock in another process — what has to be true is that the value is the server's own
// and is recent, never the 1970 timestamp or the 5 the browser tried to push.
const stamped = (ms, since) => Number(ms) > 1e6 && Number(ms) >= (since || 0) - 5000 && Math.abs(Number(ms) - Date.now()) < 120000;
const OUTBOX_ROWS = () => (JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || []).length;
// 8 days old: inside the 24-month retention window, outside the 7-day reminder window.
const OLDISH = now - 8 * 864e5;
const FORGED = 10000;   // a 1970 timestamp no real browser would ever send
await call('push', { outbox: [
  DGV('selftest-dlv-plain', 'Admin 1'),
  DGV('selftest-dlv-read', 'Admin 1', { read: true, readAt: FORGED, seenAt: FORGED, reminders: 7, remindAt: FORGED }),
  DGV('selftest-dlv-other', 'Admin 2', { seenAt: FORGED, reminders: 7 }),
  Object.assign(DGV('selftest-dlv-old', 'Admin 1'), { at: OLDISH }),
] });
await sleep(900);
const wroteAt = Date.now();
let dv = readDlv();
ok('a notification is not marked delivered until a PC actually takes it',
  dg(dv, 'selftest-dlv-plain').seenAt === undefined, JSON.stringify(dg(dv, 'selftest-dlv-plain')));
ok('a browser cannot invent when a notice was delivered',
  dg(dv, 'selftest-dlv-read').seenAt === undefined, String(dg(dv, 'selftest-dlv-read').seenAt));
ok('a browser cannot invent how many times a notice was repeated',
  dg(dv, 'selftest-dlv-read').reminders === undefined, String(dg(dv, 'selftest-dlv-read').reminders));
ok('the moment a notice was read is timed by the server, not taken from the payload',
  Math.abs(Number(dg(dv, 'selftest-dlv-read').readAt) - wroteAt) < 5 * 60000, String(dg(dv, 'selftest-dlv-read').readAt));
const handOver = Date.now();
await fetch(API + '/functions/v1/app?action=snapshot', { headers: { 'x-app-token': TOKEN } }).then((r) => r.json()).catch(() => ({}));
await sleep(900);
dv = readDlv();
const seenPlain = Number(dg(dv, 'selftest-dlv-plain').seenAt);
ok('the snapshot that hands a notice to its officer marks it delivered',
  stamped(seenPlain, wroteAt), String(seenPlain) + ' handed over at ' + handOver);
ok("another officer's notice is not marked delivered by my PC",
  dg(dv, 'selftest-dlv-other').seenAt === undefined, JSON.stringify(dg(dv, 'selftest-dlv-other')));
// A browser that has been offline for a week pushes its stale copies back afterwards. It
// must not be able to un-read a notice or erase the trail the server built.
await call('push', { outbox: [Object.assign(DGV('selftest-dlv-read', 'Admin 1'),
  { read: false, readAt: 5, seenAt: 5, reminders: 0 })] });
await sleep(900);
dv = readDlv();
const rdv = dg(dv, 'selftest-dlv-read');
ok('a stale browser copy cannot make a read notice unread again', rdv.read === true, JSON.stringify(rdv));
ok('nor overwrite the time the server recorded for the read', Number(rdv.readAt) > FORGED, String(rdv.readAt));
ok('nor wipe the delivery stamp the server took', Number(rdv.seenAt) === seenPlain, String(rdv.seenAt) + ' vs ' + seenPlain);
// Mark unread is a NEW work state, not permission to rewrite the delivery trail. The
// browser keeps read=true and adds unreadAgain; Done/Pin/Snooze/Archive are likewise
// ordinary triage fields and must not move the server-owned read timestamp.
const honestReadAt = Number(rdv.readAt);
await call('push', { outbox: [Object.assign(DGV('selftest-dlv-read', 'Admin 1'),
  { read: true, unreadAgain: Date.now(), doneAt: Date.now(), pinnedAt: Date.now(), snoozeUntil: Date.now() + 36e5, archivedAt: Date.now(), readAt: 5 })] });
await sleep(900);
dv = readDlv();
const triaged = dg(dv, 'selftest-dlv-read');
ok('Mark unread and triage fields survive without rolling back the server read evidence',
  triaged.read === true && Number(triaged.readAt) === honestReadAt && Number(triaged.unreadAgain) > 0
  && Number(triaged.doneAt) > 0 && Number(triaged.pinnedAt) > 0 && Number(triaged.snoozeUntil) > 0 && Number(triaged.archivedAt) > 0,
  JSON.stringify(triaged));
// The reminder ladder, on a one-minute interval so the test does not wait an hour.
const setCur = readKv('set');
const sendRemind = async (mins) => {
  await call('push', { docs: { set: { late: Number(setCur.late) || 3, esc: Number(setCur.esc) || 2,
    alerts: Object.assign({}, setCur.alerts, { mode: 'all', remind: mins }) } } });
  await sleep(900);
};
await sendRemind(1);
const rowsBeforeLadder = OUTBOX_ROWS();
let lad = null;
const ladderDeadline = Date.now() + 105000;
while (Date.now() < ladderDeadline) {
  dv = readDlv();
  if (Number(dg(dv, 'selftest-dlv-plain').reminders) >= 1) { lad = dv; break; }
  await sleep(3000);
}
ok('an unread notice that reached a PC is repeated by the server itself', !!lad,
  'nothing repeated in 105s — ' + JSON.stringify(dg(dv, 'selftest-dlv-plain')));
if (lad) {
  ok('a repeat adds nothing to the trail it did not already have',
    Number(dg(lad, 'selftest-dlv-plain').seenAt) === seenPlain && dg(lad, 'selftest-dlv-plain').read === false &&
    Number(dg(lad, 'selftest-dlv-plain').remindAt) > 0, JSON.stringify(dg(lad, 'selftest-dlv-plain')));
  ok('the repeat stays with the officer it was addressed to — nobody is escalated',
    dg(lad, 'selftest-dlv-plain').to === 'Admin 1' && OUTBOX_ROWS() === rowsBeforeLadder,
    'to ' + dg(lad, 'selftest-dlv-plain').to + ', rows ' + rowsBeforeLadder + ' -> ' + OUTBOX_ROWS());
  ok('a read notice is never repeated', dg(lad, 'selftest-dlv-read').reminders === undefined,
    JSON.stringify(dg(lad, 'selftest-dlv-read')));
  ok('a notice that never reached any PC is not repeated either',
    dg(lad, 'selftest-dlv-other').reminders === undefined, JSON.stringify(dg(lad, 'selftest-dlv-other')));
  ok('a notice outside the week-long reminder window is left alone',
    stamped(dg(lad, 'selftest-dlv-old').seenAt, wroteAt) && dg(lad, 'selftest-dlv-old').reminders === undefined,
    JSON.stringify(dg(lad, 'selftest-dlv-old')));
  const stDel = await fetch(API + '/status?json=1').then((r) => r.json()).catch(() => ({}));
  const dl0 = stDel.delivery || {};
  ok('the operations page counts what never landed, what is unread and what is repeating',
    dl0.undelivered >= 1 && dl0.waiting >= 1 && dl0.repeating >= 1 && dl0.remindMinutes === 1,
    JSON.stringify(dl0));
}
// Turn the ladder off and watch it stop, including for a notice that is due again inside
// the polling window.
await sendRemind(0);
dv = readDlv();
const frozenCount = Number(dg(dv, 'selftest-dlv-plain').reminders) || 0;
let stopped = true;
const offDeadline = Date.now() + 80000;
while (Date.now() < offDeadline) {
  if (Number(dg(readDlv(), 'selftest-dlv-plain').reminders) > frozenCount) { stopped = false; break; }
  await sleep(4000);
}
ok('with repeating set to 0 the server stops chasing the officer', stopped,
  'went from ' + frozenCount + ' to ' + Number(dg(readDlv(), 'selftest-dlv-plain').reminders));
const stOff = await fetch(API + '/status?json=1').then((r) => r.json()).catch(() => ({}));
ok('and the operations page says repeating is off', (stOff.delivery || {}).remindMinutes === 0,
  JSON.stringify(stOff.delivery));
const PAGE = readFileSync(join(PROJ, 'index.html'), 'utf8');
ok('the page ships the delivery trail and its control',
  PAGE.indexOf('not delivered') > -1 && PAGE.indexOf('data-nd') > -1 && PAGE.indexOf('Repeat an unread notice') > -1,
  'looked for the trail, the filter chips and the office setting');

// ---- 3g. automatic email --------------------------------------------------
// The office asked for notifications to arrive in people's mailboxes by themselves, with
// nobody clicking anything in the app. Six things have to be true before that can be
// switched on over real officers' addresses, and all six are checked here against a
// throwaway SMTP server running inside this test process. Nothing leaves this PC.
//
//   * the server hands a notice to the mailbox on its own clock, once and only once
//   * the address it uses is the one the app shows: the officer's own profile first, then
//     Admin 1's book — reading only one of them reported "no address saved" for five
//     officers who had one
//   * an officer with no address is parked, not failed, and mails by themselves the moment
//     Admin 1 types it in
//   * switching the channel on does not email the register's whole history
//   * the rate limits hold (per pass, per day), and a refused address spends neither
//   * a browser cannot write "already emailed" on a notice this server never mailed
const BOUNCE = 'bounce@selftest.local';
const MSENT = [], MREJ = [], MAUTH = [];
const smtpAngle = (l) => { const m = /<([^>]*)>/i.exec(l); return m ? m[1] : ''; };
fakeSmtp = netServer((sock) => {
  // Bytes, not strings: the body carries Sinhala, and a multi-byte character split across
  // two TCP packets would arrive here as mojibake if each chunk were decoded on its own.
  let acc = Buffer.alloc(0), from = '', to = '', collecting = false, data = '';
  const w = (s) => { try { sock.write(s + '\r\n'); } catch { /* the mailer gave up already */ } };
  try { sock.setNoDelay(); } catch { /* best effort */ }
  w('220 selftest.fake ESMTP ready');
  sock.on('data', (d) => {
    acc = Buffer.concat([acc, d]);
    let i;
    while ((i = acc.indexOf('\r\n')) > -1) {
      const line = acc.subarray(0, i).toString('utf8'); acc = acc.subarray(i + 2);
      if (collecting) {
        if (line === '.') {
          collecting = false;
          const sub = /^Subject: =\?UTF-8\?B\?(.+?)\?=/im.exec(data);
          MSENT.push({ from: from, to: to, subject: sub ? Buffer.from(sub[1], 'base64').toString('utf8') : '', body: data, at: Date.now() });
          w('250 OK: queued');
        } else data += (data ? '\n' : '') + line;
        continue;
      }
      const up = line.toUpperCase();
      if (up.indexOf('EHLO') === 0 || up.indexOf('HELO') === 0) {
        // No STARTTLS in the capability list, on purpose: this section is about the queue,
        // and if the mailer tried to upgrade a plain socket it would wait forever for a TLS
        // handshake this stub cannot give it.
        try { sock.write('250-selftest.fake\r\n250-AUTH PLAIN LOGIN\r\n250 HELP\r\n'); } catch { /* closed */ }
      } else if (up.indexOf('AUTH PLAIN') === 0) {
        const p = Buffer.from(line.slice(11).trim(), 'base64').toString('utf8').split('\0');
        MAUTH.push(p[1] + '/' + p[2]);
        w('235 2.7.0 Authentication successful');
      } else if (up.indexOf('MAIL FROM') === 0) { from = smtpAngle(line); w('250 OK'); }
      else if (up.indexOf('RCPT TO') === 0) {
        to = smtpAngle(line);
        // One address on this PC is set up to bounce, so the failure path can be proved
        // without a real mailbox refusing a real officer.
        if (to === BOUNCE) { MREJ.push({ to: to, at: Date.now() }); w('550 5.1.1 User unknown'); }
        else w('250 OK');
      } else if (up === 'DATA') { collecting = true; data = ''; w('354 End data with <CR><LF>.<CR><LF>'); }
      else if (up === 'QUIT') { w('221 Bye'); try { sock.end(); } catch { /* closed */ } }
      else w('250 OK');
    }
  });
  sock.on('error', () => { /* the mailer drops the socket when a command fails */ });
});
await new Promise((r) => fakeSmtp.listen(0, '127.0.0.1', r));
const FPORT = fakeSmtp.address().port;
const MBOX = 'lettertrack@selftest.local', MBEXPASS = 'selftest-app-password';
const mailDocs = () => {
  const t = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.outbox || [];
  const m = {};
  for (const r of t) if (r.doc) m[r.doc.id] = r.doc;
  return m;
};
const statusMail = async () => ((await fetch(API + '/status?json=1').then((r) => r.json()).catch(() => ({}))) || {}).mail || {};

// Four officers, each testing a different way an address can be recorded. Created before
// the channel is switched on, so their welcome notices fall inside the history cut-off.
const MK = ['prof', 'book', 'none', 'bounce'];
const MNAME = { prof: 'Selftest Prof Only', book: 'Selftest Book Only', none: 'Selftest No Address', bounce: 'Selftest Bounce' };
const MADR = { prof: 'prof.only@selftest.local', book: 'book.only@selftest.local', none: 'now.address@selftest.local', bounce: BOUNCE, renamed: 'renamed@selftest.local' };
for (const k of MK) await call('newuser', { u: 'selftest/mail/0' + (MK.indexOf(k) + 1), name: MNAME[k], pw: 'SelftestPw123' });
await sleep(700);
// 'Selftest Prof Only' has an address in the profile document ONLY, which is exactly the
// case the old mailer got wrong. 'Selftest No Address' has none anywhere.
const profSeed2 = readKv('prof'), emSeed2 = readKv('em');
profSeed2[MNAME.prof] = Object.assign({}, profSeed2[MNAME.prof], { full: MNAME.prof, mail: MADR.prof });
delete emSeed2[MNAME.prof];
emSeed2[MNAME.book] = MADR.book;
emSeed2[MNAME.bounce] = MADR.bounce;
emSeed2['Selftest Renamed'] = MADR.renamed;
delete emSeed2[MNAME.none];
await call('push', { docs: { prof: profSeed2, em: emSeed2 } });
const preDocs = mailDocs();
const PRE = Object.keys(preDocs).filter((id) => !preDocs[id].sent && !preDocs[id].mailSkip);

const mailJson = (over) => JSON.stringify(Object.assign({
  host: '127.0.0.1', port: FPORT, secure: false,
  user: MBOX, pass: MBEXPASS, from: 'LetterTrack Office <' + MBOX + '>',
  dayMax: 5, _test: 'local fake mailbox — nothing here leaves this PC',
}, over || {}));
writeFileSync(join(dir, 'email.json'), mailJson());
const BOOT_A = Date.now();
ok('the sandbox server comes back up with the mailbox configured', await restartSandbox(), serverOut.join('').slice(-240));
ok('the boot log says email is on and how many officers it can reach',
  /Email sending is ON via 127\.0\.0\.1/.test(serverOut.join('')), serverOut.join('').split('\n').filter((l) => /Email sending/.test(l)).join(' / ').slice(-200));
const stA = await statusMail();
ok('the operations page reports the live channel, its mailbox and its limits',
  stA.on === true && stA.host === '127.0.0.1' && String(stA.from).indexOf(MBOX) > -1 && Number(stA.batch) === 4 && Number(stA.dayMax) === 5, JSON.stringify(stA));
ok('the history cut-off is stamped at boot, before any notice is judged',
  Number(stA.cutoff) >= BOOT_A - 3000 && Number(stA.cutoff) <= Date.now(), String(stA.cutoff) + ' boot was at ' + BOOT_A);

// The whole point of the cut-off: an office that has been keeping a register for two years
// must not have all of it emailed the first morning email is switched on.
let swept = false;
const sweepDeadline = Date.now() + 30000;
while (Date.now() < sweepDeadline && !swept) {
  const docs = mailDocs();
  swept = PRE.every((id) => !docs[id] || docs[id].mailSkip || docs[id].sent);
  if (!swept) await sleep(1000);
}
ok('nothing written before email was switched on is replayed into anybody inbox',
  swept && MSENT.length === 0, PRE.length + ' older notice(s), ' + MSENT.length + ' message(s) sent: ' + MSENT.map((m) => m.subject.slice(0, 24)).join(' | '));
const sweptDocs = mailDocs();
ok('each of those rows says why it was not mailed, so the report is honest',
  PRE.filter((id) => sweptDocs[id]).every((id) => /written before automatic email/.test(String(sweptDocs[id].mailSkip))),
  PRE.slice(0, 3).map((id) => JSON.stringify(sweptDocs[id] && sweptDocs[id].mailSkip)).join(' '));

// Now the notices written AFTER the channel existed. The daily allowance is deliberately
// one short of the queueable rows, so the last one proves the limit bit, and the forged row
// is planted in the middle of the queue by age: if the browser's own "sent" flag were
// believed, the newest notice would be mailed instead of it and the counts would swap.
const MID = (tag) => 'selftest-mail-' + tag;
const mailRow = (tag, to, at, extra) => Object.assign({ id: MID(tag), at: at, to: to,
  sub: 'AUTOMATIC MAIL ' + tag + ' for ' + to, body: 'planted by the self-test, section 3g', read: false, sent: false }, extra || {});
const t0 = Date.now();
await call('push', { outbox: [
  mailRow('p1', MNAME.prof, t0 + 1000),
  mailRow('p2', MNAME.prof, t0 + 1100),
  mailRow('b1', MNAME.book, t0 + 1200),
  mailRow('f1', MNAME.prof, t0 + 1300, { sent: true, sentAt: FORGED, attempts: 0 }),
  mailRow('n1', MNAME.none, t0 + 1400),
  mailRow('z1', MNAME.bounce, t0 + 1500),
  mailRow('b2', MNAME.book, t0 + 1600),
  mailRow('b3', MNAME.book, t0 + 1700),
] });
const mailsFor = (tag) => MSENT.filter((m) => m.subject.indexOf('AUTOMATIC MAIL ' + tag + ' ') === 0);
// A row the push refused would read as an empty document rather than crash the run, so a
// missing notice shows up as a failed check with the store beside it, not a stack trace.
const mRow = (docs, tag) => docs[MID(tag)] || {};
let drained = false;
const drainDeadline = Date.now() + 40000;
while (Date.now() < drainDeadline && !drained) {
  drained = MSENT.length >= 5;
  if (!drained) await sleep(1000);
}
ok('a notification reaches an officer mailbox with nobody clicking anything in the app',
  drained && mailsFor('p1').length === 1 && mailsFor('b1').length === 1,
  MSENT.length + ' message(s): ' + MSENT.map((m) => m.subject.slice(0, 22)).join(' | '));
ok('the address the app shows is the address the mailer uses — profile first',
  mailsFor('p1').length === 1 && mailsFor('p1')[0].to === MADR.prof, JSON.stringify(mailsFor('p1')[0] || {}));
ok('an address held only in Admin 1 book works just as well',
  mailsFor('b1').length === 1 && mailsFor('b1')[0].to === MADR.book, JSON.stringify(mailsFor('b1')[0] || {}));
ok('the mailer signs in to the mailbox it was given, and to nobody else',
  MAUTH.length > 0 && MAUTH.every((a) => a === MBOX + '/' + MBEXPASS), MAUTH.slice(0, 2).join(', '));
const firstMail = mailsFor('p1')[0] || {};
ok('what arrives is the notification itself, plus where the register is',
  /planted by the self-test/.test(String(firstMail.body)) && /LetterTrack/.test(String(firstMail.body)) && /Reading it in the app/.test(String(firstMail.body)),
  String(firstMail.body || '').slice(0, 160));
ok('the message is addressed from the office mailbox, not from a browser',
  String(firstMail.from).indexOf(MBOX) > -1 && /^Subject: =\?UTF-8\?B\?/im.test(String(firstMail.body)), String(firstMail.from));
// Two more passes after the allowance ran out, so a repeat cannot hide inside the timing.
await sleep(11000);
const md1 = mailDocs();
ok('one notice is one email, however many delivery passes run afterwards',
  MSENT.length === 5 && mailsFor('p1').length === 1 && mailsFor('p2').length === 1,
  MSENT.length + ' message(s) for 8 planted notice(s)');
ok('the daily allowance stops the queue at the limit instead of firing everything off',
  md1[MID('b3')].sent !== true && !md1[MID('b3')].mailSkip && !md1[MID('b3')].noMail && mailsFor('b3').length === 0,
  JSON.stringify(md1[MID('b3')] || {}));
ok('a notice with no address is parked, with no attempts burned against it',
  md1[MID('n1')].sent !== true && /no email address saved/.test(String(md1[MID('n1')].noMail)) && Number(md1[MID('n1')].attempts || 0) < 5,
  JSON.stringify(md1[MID('n1')] || {}));
ok('a mailbox that refuses the message leaves the reason, and waits before trying again',
  md1[MID('z1')].sent !== true && /550/.test(String(md1[MID('z1')].sentErr)) && Number(md1[MID('z1')].attempts) >= 1 && Number(md1[MID('z1')].nextTry) > 0,
  JSON.stringify(md1[MID('z1')] || {}));
const stB1 = await statusMail();
ok('a refused address does not spend the day allowance, so real mail is not crowded out',
  MREJ.length >= 1 && Number(stB1.sentToday) === 5, JSON.stringify(stB1));
ok('a browser cannot claim a notice was emailed that this server never mailed',
  mailsFor('f1').length === 1 && md1[MID('f1')].sent === true && Number(md1[MID('f1')].sentAt) > FORGED && stamped(md1[MID('f1')].sentAt, t0),
  JSON.stringify(md1[MID('f1')] || {}) + ' messages ' + mailsFor('f1').length);
ok('the operations page counts every state an office notice can be in',
  Number(stB1.emailed) >= 5 && Number(stB1.parked) >= 1 && Number(stB1.waiting) >= 1 &&
  Number(stB1.skipped) >= PRE.length && Number(stB1.addressed) >= 4 && Number(stB1.missing) === Number(stB1.accounts) - Number(stB1.addressed),
  JSON.stringify(stB1));

// Admin 1 fills the missing address in. The notice must leave the parked pile by itself and
// mail without anything being re-saved or the officer being told twice.
emSeed2[MNAME.none] = MADR.none;
await call('push', { docs: { em: emSeed2 } });
// The push starts the delivery pass a second later and the pass flushes on its own
// debounce, so the un-parking is polled rather than guessed at.
let unparked = null;
const unparkDeadline = Date.now() + 20000;
while (Date.now() < unparkDeadline) {
  const d = mailDocs()[MID('n1')] || {};
  if (d.noMail === undefined) { unparked = d; break; }
  await sleep(1000);
}
const md2 = mailDocs();
ok('saving an address un-parks the notice that was waiting for it, with nothing re-saved',
  !!unparked && mailsFor('n1').length === 0 && (await statusMail()).waiting >= 2,
  JSON.stringify(md2[MID('n1')] || {}) + ' messages ' + MSENT.length);
// A restart with a bigger allowance. This is also the second half of the cut-off test: if
// boot moved the cut-off forward, both of the rows that were waiting would be branded
// "before the channel existed" here and would never mail at all.
writeFileSync(join(dir, 'email.json'), mailJson({ dayMax: 40 }));
const stBeforeRestart = await statusMail();
ok('the sandbox server restarts again with the wider allowance', await restartSandbox(), serverOut.join('').slice(-200));
const stC = await statusMail();
ok('a reboot does not move the cut-off and strand what was already waiting',
  Number(stC.cutoff) === Number(stBeforeRestart.cutoff) && stC.cutoff > 0, String(stBeforeRestart.cutoff) + ' -> ' + String(stC.cutoff));
let finished = false;
const finishDeadline = Date.now() + 40000;
while (Date.now() < finishDeadline && !finished) {
  finished = mailsFor('n1').length === 1 && mailsFor('b3').length === 1;
  if (!finished) await sleep(1000);
}
const md3 = mailDocs();
const stD = await statusMail();
// The final SMTP write can land during the polling loop's last one-second sleep. Re-read the
// exact-once condition beside the final store snapshot instead of asserting that stale loop flag.
const finishedNow = mailsFor('n1').length === 1 && mailsFor('b3').length === 1;
ok('the notices that waited go out as soon as the allowance allows it, once each',
  finishedNow && mailsFor('n1')[0].to === MADR.none && md3[MID('n1')].sent === true,
  MSENT.length + ' message(s): ' + MSENT.map((m) => m.subject.slice(0, 22)).join(' | '));
ok('the day counter survives a restart, so a reboot cannot buy a second allowance',
  (String(stD.day) !== String(stBeforeRestart.day) ? Number(stD.sentToday) >= 2 : Number(stD.sentToday) === Number(stBeforeRestart.sentToday) + 2)
  && Number(stD.sentToday) <= Number(stD.dayMax),
  'sent ' + stBeforeRestart.sentToday + ' of ' + stBeforeRestart.dayMax + ' -> ' + stD.sentToday + ' of ' + stD.dayMax);
ok('every message this run sent is one the test itself created — no history was replayed',
  MSENT.every((m) => /^AUTOMATIC MAIL /.test(m.subject)), MSENT.map((m) => m.subject.slice(0, 20)).join(' | '));

// The test button an officer presses on the Email addresses screen. It can only ever address
// the person who asked, it cannot be spammed, and it needs a saved session.
const testCall = (token) => fetch(API + '/mailtest', { method: 'POST', headers: { 'x-app-token': token } });
const noSession = await testCall('');
ok('a test message needs a signed-in session', noSession.status === 401, noSession.status);
const mt = await testCall(MTOK);
const mtJ = await mt.json().catch(() => ({}));
const testMsg = MSENT.filter((m) => /test: email delivery works/.test(m.subject));
ok('an officer can prove their own mailbox works, and only their own',
  mt.status === 200 && mtJ.ok === true && testMsg.length === 1 && testMsg[0].to === MADR.renamed,
  mt.status + ' ' + JSON.stringify(mtJ) + ' messages ' + JSON.stringify(testMsg.map((m) => m.to)));
const mt2 = await testCall(MTOK);
ok('the test button cannot be used to flood a mailbox', mt2.status === 429, mt2.status);
const noAddr = await call('login', { u: 'selftest/ob/01', pw: 'SelftestPw123', dev: 'selftest' });
const mt3 = await testCall((noAddr.j && noAddr.j.token) || '');
const mt3J = await mt3.json().catch(() => ({}));
ok('an officer with no address is told that, instead of a message silently not going',
  mt3.status === 502 && /No email address is saved/.test(String(mt3J.error)), mt3.status + ' ' + JSON.stringify(mt3J));
const pageMail = await fetch(API + '/status').then((r) => r.text()).catch(() => '');
ok('the health page shows the postmaster the mailbox, the coverage and the states',
  /Emailed from/.test(pageMail) && /Notices by email state/.test(pageMail) && /Officers with an email address/.test(pageMail), pageMail.slice(0, 120));

// ---- 4. retention ---------------------------------------------------------
// This runs before the restore test on purpose: a restore replaces the audit and
// outbox tables wholesale, so it would sweep the planted old rows away before the
// boot retention pass ever looked at them.
let pruned = null, lastStatus = null;
for (let i = 0; i < 40; i++) {
  await sleep(1000);
  const st = await fetch(API + '/status?json=1').then((r) => r.json()).catch(() => null);
  if (st) lastStatus = st;
  if (st && st.retention && st.retention.prunedTotal > 0) { pruned = st; break; }
}
// A silent retention pass is the worst possible failure: it means old rows simply
// accumulate forever. Show what the server said and what it counted.
ok('rows older than 24 months are archived out of the live store', !!pruned,
  'no retention pass seen — status ' + JSON.stringify(lastStatus && lastStatus.retention) +
  ' counts ' + JSON.stringify(lastStatus && lastStatus.counts) + ' | server said: ' +
  serverOut.join('').split('\n').filter((l) => /retention|Retention|WARNING|Error/i.test(l)).join(' / ').slice(-400));
if (pruned) {
  ok('the archive is a readable file', pruned.retention.archive.files > 0 && existsSync(join(dir, '.archive')), JSON.stringify(pruned.retention));
  const freshDb = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables;
  ok('the planted old audit row left the live table', !(freshDb.audit || []).some((r) => r.id === 'selftest-old-audit'));
  ok('the planted old notification left the live table', !(freshDb.outbox || []).some((r) => r.id === 'selftest-old-notice'));
  // An office browser pushing the same old rows back must not undo the pass.
  await call('push', { audit: [{ aid: 'selftest-old-audit', at: OLD, by: 'selftest', id: '', ref: 'OLD-AUDIT', t: 'pushed back from a browser' }], outbox: [{ id: 'selftest-old-notice', at: OLD, to: 'Admin 1', sub: 'OLD NOTICE', body: 'pushed back', read: false, sent: false }] });
  const again = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables;
  ok('an archived row pushed back from a browser is not re-accepted', !(again.audit || []).some((r) => r.id === 'selftest-old-audit') && !(again.outbox || []).some((r) => r.id === 'selftest-old-notice'));
}

// ---- 5. restore keeps a copy ---------------------------------------------
const beforeLetters = (JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.letters || []).length;
const rst = await call('restore', { data: [], audit: [], outbox: [], sys: [] });
ok('a restore of an empty register is accepted by an admin', rst.j && rst.j.ok === true, JSON.stringify(rst.j));
ok('the state before the restore was copied aside', readdirSync(join(dir, '.backups', 'auto')).some((f) => /^pre-restore-/.test(f)), readdirSync(join(dir, '.backups', 'auto')).join(','));
const afterLetters = (JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.letters || []).length;
ok('the restore replaced ' + beforeLetters + ' letter(s) with none', afterLetters === 0, 'letters now ' + afterLetters);

// ---- 6. push is on disk immediately --------------------------------------
await call('push', { letters: [{ id: String(now) + '-zz3', ref: 'ACC-IN-2026-9004', subject: 'Flushed at once', section: 'ගිණුම්', type: 'Incoming', status: 'Created', admin: 'Admin 1', start: now, due: now, files: [] }] });
const rightAway = JSON.parse(readFileSync(join(dir, 'lettertrack-data.json'), 'utf8')).tables.letters || [];
ok('a letter is on disk the moment the push answers', rightAway.some((r) => String(r.id) === String(now) + '-zz3'));

// ---- 7. vendor bundle ----------------------------------------------------
const v = await fetch(API + '/vendor/xlsx.full.min.js');
ok('the Excel library is served by the office server itself', v.status === 200 && (v.headers.get('content-type') || '').indexOf('javascript') > -1, v.status);
const cloudConfig = await fetch(API + '/supabase-config.js');
ok('the optional Supabase browser config is served without exposing server secrets',
  cloudConfig.status === 200 && (await cloudConfig.text()).indexOf('SUPABASE_SERVICE_ROLE_KEY') === -1, cloudConfig.status);
const vt = await fetch(API + '/vendor/../lettertrack-data.json');
ok('vendor/ cannot be walked out to the data file', vt.status !== 200, vt.status);

// ---- 8. clean shutdown ---------------------------------------------------
let exited = false;
child.on('exit', () => { exited = true; });
const sd = await fetch(API + '/admin/shutdown', { method: 'POST' }).then((r) => r.status).catch(() => 0);
ok('the local shutdown endpoint answers', sd === 200, sd);
for (let i = 0; i < 30 && !exited; i++) await sleep(200);
ok('the server exited on its own, so the watchdog never has to kill it', exited);
if (!exited) { try { child.kill(); } catch {} }

const logText = serverOut.join('');
ok('the server logged no crash while all of this ran', !/TypeError|ReferenceError|SyntaxError/.test(logText), logText.slice(-400));

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exitCode = fail ? 1 : 0;
} catch (error) {
  console.error('FATAL: the sandbox test run aborted: ' + String(error && error.message || error));
  process.exitCode = 1;
} finally {
  const stopped = await stopSandbox();
  if (fakeSmtp) {
    try { if (fakeSmtp.closeAllConnections) fakeSmtp.closeAllConnections(); } catch { /* older Node */ }
    if (fakeSmtp.listening) await new Promise((resolve) => fakeSmtp.close(resolve));
  }
  // Removing the directory while a child is still writing it would be another data-loss path.
  if (stopped) rmSync(dir, { recursive: true, force: true });
  else {
    process.exitCode = 1;
    console.error('FATAL: the sandbox child did not exit; its temporary folder was left in place: ' + dir);
  }
}
