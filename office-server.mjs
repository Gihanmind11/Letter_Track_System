// LetterTrack office server: one PC runs this; every admin opens
// http://<this-pc-ip>:5174 in their browser. Accounts, passwords and letters
// are stored centrally in lettertrack-data.json next to this file.
import { createServer } from 'node:http';
import { readFile, writeFile, rename, copyFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, createReadStream } from 'node:fs';
import * as fsAll from 'node:fs';
// statfsSync only exists on Node 18.15+, and a missing named import would stop the
// whole server from starting, so it is reached through the namespace instead.
const statfsSync = typeof fsAll.statfsSync === 'function' ? fsAll.statfsSync : null;
import { resolve, extname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';

const here = fileURLToPath(new URL('.', import.meta.url));
const rootArg = process.argv.slice(2).find((a) => !/^\d+$/.test(a));
const root = resolve(rootArg ?? here);
const port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 5174);
const { handleApp } = await import(pathToFileURL(resolve(root, 'functions/handler.mjs')).href);

const PK = { users: 'u', sessions: 'token', letters: 'id', audit: 'id', syslog: 'id', outbox: 'id', kv: 'key' };
const DBFILE = resolve(root, 'lettertrack-data.json');
const MAILFILE = resolve(root, 'email.json');
// Attachments (PDFs, Word documents) are far too big for lettertrack-data.json,
// which the server re-serialises on every write. They live as loose files in
// uploads/ next to this script and are reached through /files/<id>, so every PC
// in the office opens the same document instead of only the PC that scanned it.
const UPDIR = resolve(root, 'uploads');
const MAX_UPLOAD = 25 * 1024 * 1024;
const FID_RE = /^\/files\/(a[0-9a-z]{8,26}\.[a-z0-9]{1,5})$/;
const EXT_MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', txt: 'text/plain; charset=utf-8', zip: 'application/zip' };
try { mkdirSync(UPDIR, { recursive: true }); } catch (e) { console.log('WARNING: cannot create the uploads folder: ' + e.message); }

// Baseline security headers for every response. The app uses no frames, no
// cross-origin subresources and no cookies, so these cannot break it. Keeping
// them in one place means a new route inherits them by using H().
const SEC = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
const H = (extra) => Object.assign({}, SEC, extra || {});

// Optional messenger channel: one webhook URL that receives every notification
// as JSON (Telegram bot, MS Teams connector, Slack incoming webhook, a WhatsApp
// gateway, or your own relay). Copy webhook.sample.json to webhook.json to use it.
const HOOKFILE = resolve(root, 'webhook.json');
const GEMINIFILE = resolve(root, 'gemini.json');
let MAILCFG = null;
try { const m = JSON.parse(readFileSync(MAILFILE, 'utf8')); if (m && m.host && m.user) MAILCFG = m; } catch {}
let HOOKCFG = null;
try { const h = JSON.parse(readFileSync(HOOKFILE, 'utf8')); if (h && /^https?:\/\/\S+$/i.test(String(h.url || ''))) HOOKCFG = h; } catch {}
let GEMINI_KEY = '', geminiMtime = -1;
function loadGeminiKey() {
  let key = '';
  if (existsSync(GEMINIFILE)) {
    try {
      const st = statSync(GEMINIFILE);
      geminiMtime = st.mtimeMs;
      const g = JSON.parse(readFileSync(GEMINIFILE, 'utf8'));
      if (g && typeof g.apiKey === 'string') {
        const t = g.apiKey.trim();
        if (!t) key = '';
        else if (t.length <= 1024 && !/\s/.test(t)) key = t;
        else console.log('WARNING: gemini.json apiKey must be 1024 characters or fewer with no spaces. Gemini chat is unavailable.');
      } else {
        console.log('WARNING: gemini.json must contain an apiKey string. Gemini chat is unavailable.');
      }
    } catch (e) { console.log('WARNING: could not read gemini.json: ' + e.message); }
  } else {
    geminiMtime = -1;
  }
  if (!key && typeof process.env.GEMINI_API_KEY === 'string') {
    const envKey = process.env.GEMINI_API_KEY.trim();
    if (envKey && envKey.length <= 1024 && !/\s/.test(envKey)) key = envKey;
  }
  GEMINI_KEY = key;
  return GEMINI_KEY;
}
function refreshGeminiKey() {
  try {
    const mtime = existsSync(GEMINIFILE) ? statSync(GEMINIFILE).mtimeMs : -1;
    if (mtime !== geminiMtime) return loadGeminiKey();
  } catch {}
  return GEMINI_KEY;
}
function saveGeminiKey(rawKey) {
  if (typeof rawKey !== 'string') throw new Error('invalid_api_key');
  const k = rawKey.trim();
  if (k.length > 1024 || (k && /\s/.test(k))) throw new Error('invalid_api_key');
  const tmp = GEMINIFILE + '.tmp';
  writeFileSync(tmp, JSON.stringify({ apiKey: k }, null, 2) + '\n');
  renameSync(tmp, GEMINIFILE);
  try { geminiMtime = statSync(GEMINIFILE).mtimeMs; } catch { geminiMtime = -1; }
  GEMINI_KEY = k || (typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '');
  return GEMINI_KEY;
}
function canManageAi(identity) {
  return !!(identity && (identity.u === 'admin1' || identity.maySeeAll));
}
loadGeminiKey();

// Facts the server has to remember across a restart, kept apart from the
// operator's credential files. Only non-secret bookkeeping goes here: when
// messenger was first switched on, and the last retention pass.
const STATEFILE = resolve(root, 'server-state.json');
let SSTATE = {};
try { const s = JSON.parse(readFileSync(STATEFILE, 'utf8')); if (s && typeof s === 'object' && !Array.isArray(s)) SSTATE = s; } catch {}
function saveState() {
  try { writeFileSync(STATEFILE + '.tmp', JSON.stringify(SSTATE, null, 1)); renameSync(STATEFILE + '.tmp', STATEFILE); } catch (e) { console.log('WARNING: could not save server state: ' + e.message); }
}

// Optional second copy of every automatic backup, for the case where the whole
// drive or the project folder goes. Copy backup.sample.json to backup.json and
// point copyTo at a second drive or a network share; nothing else changes.
const BKCFGFILE = resolve(root, 'backup.json');
let BKDEST = null;
try { const b = JSON.parse(readFileSync(BKCFGFILE, 'utf8')); if (b && b.copyTo) BKDEST = resolve(String(b.copyTo)); } catch {}
let BKMirrorErr = '';

const store = load();

function load() {
  if (!existsSync(DBFILE)) return {};
  try {
    const o = JSON.parse(readFileSync(DBFILE, 'utf8'));
    return o && typeof o == 'object' && o.tables ? o.tables : {};
  } catch (e) {
    const bak = DBFILE + '.corrupt-' + Date.now();
    try { renameSync(DBFILE, bak); } catch {}
    console.log('WARNING: data file was unreadable; moved it to ' + bak + '. Starting empty.');
    return {};
  }
}
let saveT = null;
function saveSoon() {
  clearTimeout(saveT);
  // Coalesce a burst of writes into one flush; the caller never needs the result.
  saveT = setTimeout(() => { saveT = null; void saveNow(); }, 400);
}
// Rotating safety copies. The office lost a datastore once to a bad write, and a
// hand-made backup only exists when someone remembered to make one, so the server
// copies the previous good file into .backups/auto every 15 minutes of activity and
// keeps the newest 48 (or anything from the last 30 days).
const BKDIR = resolve(root, '.backups', 'auto');
const BK_EVERY = 15 * 60 * 1000, BK_KEEP = 48, BK_DAYS = 30;
let lastBk = 0;
async function rotateBackup() {
  const now = Date.now();
  if (now - lastBk < BK_EVERY) return;
  lastBk = now;
  if (!existsSync(DBFILE)) return;
  try {
    mkdirSync(BKDIR, { recursive: true });
    const d = new Date(now);
    const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
      + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
    const name = 'lettertrack-' + stamp + '.json';
    const dest = join(BKDIR, name);
    await copyFile(DBFILE, dest);
    // Second copy on another drive, when backup.json asks for one. A mirror that
    // cannot be written (network share asleep, USB stick unplugged) is reported on
    // the status page instead of failing silently, which is how offsite copies
    // normally rot.
    if (BKDEST) {
      try {
        mkdirSync(BKDEST, { recursive: true });
        await copyFile(dest, join(BKDEST, name));
        BKMirrorErr = '';
      } catch (e) { BKMirrorErr = e.message; console.log('WARNING: backup mirror failed: ' + e.message); }
    }
    const all = readdirSync(BKDIR).filter((f) => /^lettertrack-.*\.json$/.test(f));
    const listed = [];
    for (const f of all) {
      let at = 0;
      try { at = statSync(join(BKDIR, f)).mtimeMs; } catch { /* vanished mid-listing */ }
      listed.push({ f, at });
    }
    listed.sort((a, b) => b.at - a.at);
    listed.forEach((e, i) => {
      if (i < BK_KEEP && now - e.at < BK_DAYS * 864e5) return;
      try { unlinkSync(join(BKDIR, e.f)); } catch { /* leave it */ }
    });
  } catch (e) { console.log('WARNING: automatic backup failed: ' + e.message); }
}
let lastSaved = null;
// Serialise concurrent flushes so two writers never share the same tmp file or
// race the rename; each caller still gets its own result.
let saving = Promise.resolve();
// The full payload, and a comparable form without the volatile timestamp.
function tablesDoc() {
  const doc = JSON.stringify({ savedAt: new Date().toISOString(), tables: store });
  const compare = doc.replace(/"savedAt":"[^"]*",/, '');
  return { doc, compare };
}
// Returns a promise resolving true when the store is safe on disk (or provably
// unchanged), false on a write failure. The push route awaits this so it never
// answers "saved" after a full disk or a locked file has swallowed the write.
// The disk write itself is async, so the event loop is not blocked.
function saveNow() {
  clearTimeout(saveT); saveT = null;
  const tmp = DBFILE + '.tmp';
  const prev = saving;
  saving = prev.catch(() => {}).then(async () => {
    // Pushes often resend the same large profile/outbox documents unchanged.
    // Serialising is cheap; rewriting half a megabyte and rotating backups is
    // not. Compare the payload without the timestamp and skip no-op writes.
    const { doc, compare } = tablesDoc();
    if (compare === lastSaved) return true;
    try {
      await rotateBackup();
      await writeFile(tmp, doc);
      await rename(tmp, DBFILE);
      lastSaved = compare;
      return true;
    } catch (e) {
      console.log('WARNING: could not save data: ' + e.message);
      return false;
    }
  });
  return saving;
}
// Last-resort synchronous flush for process signal / exit handlers, where an
// async write cannot be awaited before Node terminates.
function saveNowSync() {
  clearTimeout(saveT); saveT = null;
  const tmp = DBFILE + '.tmp';
  const { doc, compare } = tablesDoc();
  if (compare === lastSaved) return true;
  try {
    writeFileSync(tmp, doc);
    renameSync(tmp, DBFILE);
    lastSaved = compare;
    return true;
  } catch (e) {
    console.log('WARNING: could not save data: ' + e.message);
    return false;
  }
}
for (const sig of ['SIGINT', 'SIGBREAK', 'SIGHUP']) process.on(sig, () => { if (saveT) saveNowSync(); process.exit(0); });
process.on('exit', () => { if (saveT) { try { clearTimeout(saveT); writeFileSync(DBFILE, JSON.stringify({ savedAt: new Date().toISOString(), tables: store })); } catch {} } });

// ---- realtime hub (Server-Sent Events) ------------------------------------
// Every signed-in browser keeps one open GET /events connection. When any
// client writes, or the server delivers mail, the hub raises REV and tells
// every connection "something changed". The frame carries a revision number
// and a bare reason word only — never message content. Each browser then
// refetches its own snapshot, which the backend already filters per account,
// so a stream can never show an admin someone else's notifications.
const streams = new Set();
const MAX_STREAMS = 64;
let REV = 0;
function sseWrite(res, ev, data) {
  try { res.write('event: ' + ev + '\ndata: ' + JSON.stringify(data) + '\n\n'); } catch { /* socket gone */ }
}
let bumpT = null, bumpWhy = '';
function broadcast() {
  bumpT = null;
  REV++;
  const why = bumpWhy; bumpWhy = '';
  for (const c of streams) sseWrite(c.res, 'update', { rev: REV, t: Date.now(), reason: why });
}
// Writes arrive in bursts (one letter produces several POSTs). Coalescing them
// into one frame per 400 ms keeps nine office PCs from fetching on every click.
function bump(reason) {
  bumpWhy = bumpWhy ? bumpWhy + ',' + reason : reason;
  if (bumpT) return;
  bumpT = setTimeout(broadcast, 400);
}
// The page sends its session token in a header, and EventSource cannot set
// headers, so the stream is opened with fetch() instead. Token checks run
// against the same session table the API uses.
function streamIdentity(token) {
  if (!/^[0-9a-fA-F-]{36}$/.test(token || '')) return null;
  const s = (store.sessions || []).find((r) => r && r.token === token);
  if (!s || !s.u) return null;
  const exp = Date.parse(s.expires_at || '');
  if (!Number.isFinite(exp) || exp <= Date.now()) return null;
  const urow = (store.users || []).find((r) => r && r.u === s.u);
  const accRow = (store.kv || []).find((r) => r.key === 'acc');
  const a = accRow && accRow.doc ? accRow.doc[s.u] : null;
  return {
    u: s.u,
    name: (urow && urow.name) || s.u,
    maySeeAll: s.u === 'admin1' || !!(a && a.perms && a.perms.users),
  };
}
const aiRequests = new Map();
function allowAiRequest(u) {
  const now = Date.now(), windowMs = 60000, maxRequests = 10;
  for (const [key, state] of aiRequests) if (now - state.startedAt >= windowMs) aiRequests.delete(key);
  let state = aiRequests.get(u);
  if (!state || now - state.startedAt >= windowMs) {
    state = { startedAt: now, count: 0 };
    aiRequests.set(u, state);
  }
  if (state.count >= maxRequests) return false;
  state.count++;
  return true;
}
function openStream(incoming, outgoing, id) {
  outgoing.writeHead(200, H({
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  }));
  const c = { res: outgoing, u: id.u };
  streams.add(c);
  try { incoming.socket?.setTimeout(0); outgoing.setTimeout?.(0); } catch {}
  outgoing.write(': open\n\n');
  sseWrite(outgoing, 'hello', {
    rev: REV, t: Date.now(), name: id.name, mode: 'sse',
    email: !!MAILCFG, hook: !!HOOKCFG, mailHost: MAILCFG ? String(MAILCFG.host) : '',
    hookHost: HOOKCFG ? safeHost(HOOKCFG.url) : '',
  });
  const hb = setInterval(() => { try { outgoing.write(': ping\n\n'); } catch { /* closed */ } }, 15000);
  let closed = false;
  const bye = () => { if (closed) return; closed = true; clearInterval(hb); streams.delete(c); };
  incoming.on('close', bye);
  outgoing.on('close', bye);
  outgoing.on('error', bye);
}
function safeHost(url) { try { return new URL(url).host; } catch { return ''; } }
function lanAddress() {
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) for (const n of nets[name] || [])
    if (n.family === 'IPv4' && !n.internal) return n.address;
  return '';
}

function smtpReply(sock) {
  return new Promise((res, rej) => {
    let buf = ''; const lines = [];
    const cleanup = () => {
      sock.removeListener('data', onData);
      sock.removeListener('error', onError);
      sock.removeListener('close', onClose);
    };
    const onData = (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) > -1) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^\d{3}-/.test(line)) { lines.push(line); continue; }
        if (/^\d{3} /.test(line)) { cleanup(); res({ code: +line.slice(0, 3), text: line.slice(4), caps: lines.join('\n') }); return; }
      }
    };
    const onError = (e) => { cleanup(); rej(e); };
    const onClose = () => { cleanup(); rej(new Error('SMTP connection closed unexpectedly')); };
    sock.on('data', onData);
    sock.once('error', onError);
    sock.once('close', onClose);
  });
}
function smtpReady(sock, event) {
  return new Promise((res, rej) => {
    const cleanup = () => {
      sock.removeListener(event, onReady);
      sock.removeListener('error', onError);
      sock.removeListener('close', onClose);
    };
    const onReady = () => { cleanup(); res(); };
    const onError = (e) => { cleanup(); rej(e); };
    const onClose = () => { cleanup(); rej(new Error('SMTP connection closed unexpectedly')); };
    sock.once(event, onReady);
    sock.once('error', onError);
    sock.once('close', onClose);
  });
}
const b64u = (s) => Buffer.from(s, 'utf8').toString('base64');
const mailAddr = (m) => { const q = String(m || '').match(/<([^>]+)>/); return q ? q[1] : String(m || ''); };

async function smtpSend(cfg, to, subject, body) {
  const host = cfg.host, port = cfg.port || (cfg.secure ? 465 : 587);
  let sock = cfg.secure
    ? tls.connect({ host, port, servername: host, rejectUnauthorized: !cfg.insecure })
    : net.connect({ host, port });
  const timer = setTimeout(() => { try { sock.destroy(new Error('SMTP timeout')); } catch {} }, 25000);
  const done = (p) => { clearTimeout(timer); try { sock.end(); } catch {} return p; };
  try {
    await smtpReady(sock, cfg.secure ? 'secureConnect' : 'connect');
    let r = await smtpReply(sock);
    if (r.code !== 220) throw new Error('server refused: ' + r.code);
    const cmd = async (line, expect) => {
      sock.write(line + '\r\n');
      const rr = await smtpReply(sock);
      if (rr.code !== expect) throw new Error(rr.code + ' ' + rr.text);
      return rr;
    };
    r = await cmd('EHLO localhost', 250);
    if (!cfg.secure && /STARTTLS/i.test(r.caps + ' ' + r.text)) {
      await cmd('STARTTLS', 220);
      sock = tls.connect({ socket: sock, servername: host, rejectUnauthorized: !cfg.insecure });
      await smtpReady(sock, 'secureConnect');
      r = await cmd('EHLO localhost', 250);
    }
    if (cfg.user) {
      if (/AUTH[^\n]*\bPLAIN\b/i.test(r.caps)) await cmd('AUTH PLAIN ' + b64u('\0' + cfg.user + '\0' + cfg.pass), 235);
      else {
        await cmd('AUTH LOGIN', 334);
        await cmd(b64u(cfg.user), 334);
        await cmd(b64u(cfg.pass), 235);
      }
    }
    await cmd('MAIL FROM:<' + mailAddr(cfg.from || cfg.user) + '>', 250);
    await cmd('RCPT TO:<' + mailAddr(to) + '>', 250);
    await cmd('DATA', 354);
    const head = [
      'From: ' + (cfg.from || cfg.user),
      'To: ' + to,
      'Subject: =?UTF-8?B?' + b64u(subject) + '?=',
      'Date: ' + new Date().toUTCString(),
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 8bit',
    ].join('\r\n');
    const text = head + '\r\n\r\n' + String(body || '').replace(/\r?\n/g, '\r\n').split('\r\n').map((l) => l.startsWith('.') ? '.' + l : l).join('\r\n');
    sock.write(text + '\r\n.\r\n');
    r = await smtpReply(sock);
    if (r.code !== 250) throw new Error(r.code + ' ' + r.text);
    try { sock.write('QUIT\r\n'); } catch {}
    return done(true);
  } catch (e) { try { sock.destroy(); } catch {} clearTimeout(timer); throw e; }
}

let mailBusy = false;
// ---- automatic email ------------------------------------------------------
// Three rules this mailer has to keep, and every one of them is here because of
// something that would otherwise go wrong in this office:
//
//  · An address is resolved the way the app resolves it — the officer's own
//    profile first, then Admin 1's address book. Reading only the book reported
//    "no email address saved" for Admin 1, 3, 4, 5 and SP/PSC/07, all of whom do
//    have one; the book held two entries and the profiles held five.
//  · A notice addressed to somebody with no address yet is PARKED, never failed.
//    402 of the 474 stored notices are addressed to the 48 accounts still missing
//    an address. The old code gave up on each after five attempts, so switching
//    email on would have marked every one permanently failed before Admin 1 had a
//    chance to type the address — and a notice marked failed is never mailed even
//    after the address arrives. Parking costs nothing: it is one field, re-checked
//    on the next pass.
//  · Nothing written before the channel existed is replayed. This is the same rule
//    `hookStart()` enforces for messenger, for the same reason: the first officer
//    to be given an address would otherwise receive every unread notice of the last
//    two years at once, and Gmail cuts a free mailbox off at a few hundred
//    recipients a day. The cut-off is stored in server-state.json rather than taken
//    from the boot clock, so a crash or a reboot cannot move it forward and strand
//    the notices written in the minute before it.
//
// One email per notice is deliberate (the office's own decision): the reminder
// ladder raises the notice again inside the app, and a repeat does not re-open the
// SMTP queue — an unread letter must not arrive in an inbox four times a day.
const MAIL_BATCH = 4;                     // at most four messages per delivery pass
const MAIL_DAY_DEFAULT = 400;             // and a daily ceiling under Gmail's own limit
function mailDayKey() { return new Date().toISOString().slice(0, 10); }
function mailCut() {
  if (!MAILCFG) return 0;
  // The cut-off is taken at boot, not at the first delivery pass. Laziness here was
  // a real trap: the first pass is often triggered by the very push that created a
  // notice, so the notice would be stamped "written before email was switched on" in
  // the same second it was written and never mailed. Boot is also the honest moment —
  // it is when email.json stopped being a sample file.
  if (!Number(SSTATE.mailStart)) { SSTATE.mailStart = Date.now(); saveState(); }
  return Number(SSTATE.mailStart);
}
function mailDayMax() {
  const n = Number(MAILCFG && MAILCFG.dayMax);
  return Number.isFinite(n) && n > 0 ? Math.min(2000, Math.round(n)) : MAIL_DAY_DEFAULT;
}
// The address book is two documents, because the office writes an address in either
// of two places: an officer typing it into their own profile, or Admin 1 filling it
// in on their behalf. The app has always preferred the profile; the mailer must
// agree with it or the same notice would show an address in the page and "no
// address" in the delivery report.
function mailBook() {
  const kv = store.kv || [];
  const find = (k) => { const r = kv.find((x) => x.key === k); return r && r.doc && typeof r.doc === 'object' ? r.doc : {}; };
  return { em: find('em'), prof: find('prof') };
}
function mailAddrOf(book, name) {
  const p = book.prof[name];
  const own = p && typeof p === 'object' ? String(p.mail || '').trim() : '';
  if (own && own.indexOf('@') > 0) return own;
  const bk = String(book.em[name] || '').trim();
  return bk && bk.indexOf('@') > 0 ? bk : '';
}
function mailFooter() {
  const host = lanAddress() || 'localhost';
  return '\n\n—\nLetterTrack · the register is at http://' + host + ':' + port + '/\n'
    + 'This notice was emailed automatically when a letter needed you. Reading it in the app, '
    + 'not replying to this mail, is what marks it dealt with.';
}
// Returns the number of outbox rows whose delivery state changed, so the
// caller can tell the open browsers to refresh their notification list.
async function emailScan() {
  if (!MAILCFG || mailBusy) return 0;
  const book = mailBook();
  const cut = mailCut();
  const now = Date.now();
  const day = mailDayKey();
  if (String(SSTATE.mailDay) !== day) { SSTATE.mailDay = day; SSTATE.mailSent = 0; }
  let sent = Number(SSTATE.mailSent) || 0;
  const cap = mailDayMax();
  let changed = 0;
  const queue = [];
  // Sorting the book and parking the unreachable is free, so it is done for every row
  // in one sweep and does not consume the send budget. With a batch limit inside the
  // same loop, a store holding 400 notices older than the channel trickled them
  // through four at a time for a quarter of an hour before a letter written today went
  // out at all — the backlog is metadata, not postage.
  for (const r of store.outbox || []) {
    const d = r && r.doc;
    if (!d || d.sent || d.mailSkip) continue;
    if (!(Number(d.at) > cut)) {
      d.mailSkip = 'written before automatic email was switched on'; d.mailSkipAt = now;
      delete d.noMail; delete d.sentErr; delete d.nextTry; d.attempts = 0;
      changed++; continue;
    }
    if (!mailAddrOf(book, d.to)) {
      if (!d.noMail) { d.noMail = 'no email address saved for ' + d.to; changed++; }
      continue;
    }
    if (d.noMail) { delete d.noMail; delete d.attempts; delete d.nextTry; delete d.sentErr; changed++; }
    if (Number(d.attempts || 0) >= 5) continue;
    if (Number(d.nextTry) > now) continue;
    queue.push(r);
  }
  if (!queue.length) return changed;
  // Oldest first: a notice that has been waiting longest is the one somebody has been
  // chasing, and a rate limit that fed the newest first would starve it.
  queue.sort((a, b) => (Number(a.doc.at) || 0) - (Number(b.doc.at) || 0));
  mailBusy = true;
  let mailed = 0;
  try {
    for (const r of queue) {
      if (mailed >= MAIL_BATCH || sent >= cap) break;
      const d = r.doc;
      const to = mailAddrOf(book, d.to);
      mailed++;
      try {
        await smtpSend(MAILCFG, to, d.sub || 'LetterTrack notification', String(d.body || '') + mailFooter());
        d.sent = true; d.sentAt = Date.now(); delete d.sentErr; delete d.nextTry; delete d.noMail; delete d.mailSkip;
        sent++; SSTATE.mailSent = sent; saveState();
      } catch (e) {
        d.sentErr = String((e && e.message) || e);
        d.attempts = Number(d.attempts || 0) + 1;
        d.nextTry = Date.now() + Math.min(3e5, 5e3 * d.attempts);
      }
      changed++;
    }
  } finally { mailBusy = false; }
  return changed;
}
// The delivery picture Admin 1 sees, over the notices still inside retention.
function mailStats() {
  const book = mailBook();
  const rows = (store.outbox || []).filter((r) => r.doc);
  let emailed = 0, waiting = 0, parked = 0, failed = 0, skipped = 0;
  for (const r of rows) {
    const d = r.doc;
    if (d.sent) { emailed++; continue; }
    if (d.mailSkip) { skipped++; continue; }
    if (Number(d.attempts || 0) >= 5) { failed++; continue; }
    if (d.noMail || !mailAddrOf(book, d.to)) { parked++; continue; }
    waiting++;
  }
  const accounts = (store.users || []).length;
  const addressed = (store.users || []).filter((u) => mailAddrOf(book, u.name)).length;
  return {
    on: !!MAILCFG, from: MAILCFG ? String(MAILCFG.from || MAILCFG.user || '') : '',
    host: MAILCFG ? String(MAILCFG.host || '') : '',
    batch: MAIL_BATCH, dayMax: mailDayMax(), sentToday: Number(SSTATE.mailSent) || 0,
    day: String(SSTATE.mailDay || ''), cutoff: Number(SSTATE.mailStart) || 0,
    emailed, waiting, parked, failed, skipped, accounts, addressed, missing: accounts - addressed,
  };
}
// A test message is addressed to whoever asked for it, never to a third party, so a
// loopback route plus the session check is the whole authorization: an officer can
// only ever prove their own mailbox works.
const mailTestAt = new Map();           // per-account throttle for /mailtest
async function mailTestTo(id) {
  if (!MAILCFG) return { ok: false, error: 'Email is switched off: copy email.sample.json to email.json on this PC, fill in the mailbox, then restart the server.' };
  const book = mailBook();
  const to = mailAddrOf(book, id.name);
  if (!to) return { ok: false, error: 'No email address is saved for ' + id.name + '. Add one on the Email addresses screen first.' };
  try {
    await smtpSend(MAILCFG, to, 'LetterTrack test: email delivery works',
      'This is a test from the LetterTrack office server.\n\nIf you can read it, every notice addressed to you '
      + 'will arrive here automatically, once per letter.\n\nSent by ' + id.name + ' (' + id.u + ') at '
      + new Date().toLocaleString('en-GB', { hour12: false }) + '.' + mailFooter());
    return { ok: true, to };
  } catch (e) { return { ok: false, error: String((e && e.message) || e), to }; }
}


let hookBusy = false;
// Messenger fan-out: the same notification text is POSTed to the configured
// webhook, retried with backoff, and given up on after 5 failed attempts.
// Anything already in the list the first time messenger is switched on is left
// alone: turning a channel on must not replay months of old notifications into it.
// That cut-off is remembered in server-state.json rather than taken from the clock
// at boot, because every restart used to move it forward — and a notification
// written in the minute before a crash or a reboot was then marked "before messenger
// was enabled" and silently never sent, even though the channel had been live for
// months.
function hookStart() {
  if (!HOOKCFG) return 0;
  if (!Number(SSTATE.hookStart)) { SSTATE.hookStart = Date.now(); saveState(); }
  return Number(SSTATE.hookStart);
}
let HOOK_START = 0;
async function hookScan() {
  if (!HOOKCFG || hookBusy) return 0;
  HOOK_START = hookStart();
  const now = Date.now();
  const rows = (store.outbox || []).filter((r) => r.doc && !r.doc.pushed && (r.doc.pAttempts || 0) < 5 && (!r.doc.pNextTry || r.doc.pNextTry <= now));
  if (!rows.length) return 0;
  hookBusy = true;
  let changed = 0;
  try {
    for (const r of rows) {
      const d = r.doc;
      if (!(Number(d.at) > HOOK_START)) {
        d.pushed = true; d.pushedAt = now; d.pushSkip = 'before messenger was enabled';
        changed++;
        continue;
      }
      const text = (d.sub || 'LetterTrack') + '\n' + (d.body || '') + '\n\nTo: ' + (d.to || 'team');
      const payload = { to: d.to, subject: d.sub || '', body: d.body || '', text, at: d.at || now, source: 'LetterTrack', letter: d.lid || null };
      try {
        const res = await fetch(HOOKCFG.url, {
          method: 'POST',
          headers: Object.assign({ 'content-type': 'application/json' }, HOOKCFG.secret ? { authorization: 'Bearer ' + HOOKCFG.secret } : {}),
          body: JSON.stringify(HOOKCFG.events ? Object.assign({ event: 'notification' }, payload) : payload),
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) throw new Error('http ' + res.status);
        d.pushed = true; d.pushedAt = Date.now(); delete d.pushErr; delete d.pNextTry;
      } catch (e) { d.pushErr = String(e && e.message || e); d.pAttempts = (d.pAttempts || 0) + 1; d.pNextTry = Date.now() + Math.min(3e5, 5e3 * d.pAttempts); }
      changed++;
    }
  } finally { hookBusy = false; }
  return changed;
}

// ---- the reminder ladder ---------------------------------------------------
// An officer who is out to lunch, or who closed the tab, is the whole reason a
// letter sits unread; the alert only ever fired once, on the moment it was
// created, and after that the notice was silent forever no matter how urgent it
// was. Reminding is the server's job rather than a browser's because the server
// is the only thing that is still running at 3 p.m.: it knows a notice reached
// the officer's PC (seenAt) and was never read, so it puts it in front of the
// SAME officer again — never anyone else, which is how the office decided this
// should work — until they read it or the count runs out.
const REMIND_CAP = 4;                    // at most four repeats per notice
const REMIND_WINDOW = 7 * 864e5;         // and none at all older than a week
function remindMinutes() {
  const row = (store.kv || []).find((r) => r.key === 'set');
  const a = row && row.doc && typeof row.doc === 'object' ? row.doc.alerts : null;
  const m = a && typeof a === 'object' ? Number(a.remind) : NaN;
  return Number.isFinite(m) ? Math.max(0, Math.min(1440, Math.round(m))) : 45;
}
function remindScan() {
  const mins = remindMinutes();
  if (!mins) return 0;
  const now = Date.now(), cut = now - mins * 60000, fresh = now - REMIND_WINDOW;
  let changed = 0;
  for (const r of store.outbox || []) {
    const d = r && r.doc;
    if (!d || d.read === true) continue;
    // Nothing to remind about until the notice has actually reached a PC. When the
    // officer signs in, the snapshot delivers it and the alert layer announces it.
    if (!d.seenAt || Number(d.at) < fresh || Number(d.reminders || 0) >= REMIND_CAP) continue;
    const last = Number(d.remindAt || d.seenAt) || 0;
    if (last > cut) continue;
    d.reminders = Number(d.reminders || 0) + 1;
    d.remindAt = now;
    changed++;
  }
  return changed;
}

// Pending-letter reminders, raised on the server clock.
// The page already reminds while it is open; this scan makes sure a pending letter
// still produces a reminder notice (and therefore an email) when no PC is open at
// all. It never duplicates a reminder the page already wrote for the same officer,
// letter and kind, nor repeats one it has itself already raised; repetition of an
// unread notice is handled separately by remindScan().
const LETTER_DUEIN_MS = 2 * 864e5;          // remind inside this window before the deadline (matches client DUEIN=2 days)
let remindSweepT = null;
function letterOpen(l) { return l && l.status !== 'Closed'; }
function reminderSweep() {
  const letters = store.letters || [];
  if (!letters.length) return 0;
  const now = Date.now();
  const ob = store.outbox || (store.outbox = []);
  const have = new Set();
  for (const r of ob) {
    const d = r && r.doc; if (!d) continue;
    const s = String(d.sub || '');
    const kind = /^Overdue/.test(s) ? 'overdue' : (/^Letter due soon/.test(s) ? 'due' : null);
    if (kind) have.add(String(d.to || '') + '|' + String(d.lid || '') + '|' + kind);
  }
  let changed = 0;
  for (const r of letters) {
    const l = r && r.doc;
    if (!letterOpen(l)) continue;
    const to = String(l.admin || '').trim(); if (!to) continue;
    const due = Number(l.due) || 0; if (!due) continue;
    const overdue = now > due;
    const kind = overdue ? 'overdue' : (due - now <= LETTER_DUEIN_MS ? 'due' : null);
    if (!kind) continue;
    const key = to + '|' + String(l.id || '') + '|' + kind;
    if (have.has(key)) continue;
    // Server's own marker too, so a reminder it raised is not raised again after the
    // notice leaves retention or is read; the page clears its own flags independently.
    if (kind === 'overdue' ? l.nOver : l.nDue) continue;
    const id = 'srvrem-' + now + '-' + changed;
    const ref = String(l.ref || l.id || '');
    const subject = String(l.subject || '');
    const sub = (overdue ? 'Overdue: ' : 'Letter due soon: ') + ref;
    let body;
    if (overdue) {
      body = subject + ' passed its due date (' + new Date(due).toISOString().slice(0, 10) + ').';
    } else {
      const dd = Math.max(1, Math.ceil((due - now) / 864e5));
      body = subject + ' is due ' + new Date(due).toISOString().slice(0, 10) + ' - ' + dd + (dd === 1 ? ' day left.' : ' days left.');
    }
    ob.push({ id, at: new Date(now).toISOString(), doc: { id, at: now, to, sub, body, read: false, sent: false, lid: String(l.id || '') } });
    have.add(key);
    if (kind === 'overdue') l.nOver = 1; else l.nDue = 1;
    changed++;
  }
  if (changed) { saveSoon(); deliverSoon(); }
  return changed;
}
let deliverT = null, delivering = false;
// Delivery is driven by the server clock, not by someone clicking in the page:
// a notification queued while every PC is asleep still goes out after reboot.
async function deliver() {
  if (delivering) return;
  delivering = true;
  let changed = 0, reminded = 0;
  try {
    // The reminder pass runs whether or not a channel is configured — in-app
    // delivery is the channel that actually matters in this office.
    reminded = remindScan();
    if (MAILCFG || HOOKCFG) { changed += await emailScan(); changed += await hookScan(); }
  } finally { delivering = false; }
  if (reminded) { saveSoon(); bump('remind'); }
  if (changed) { saveSoon(); bump('delivery'); }
}
function deliverSoon() {
  clearTimeout(deliverT);
  deliverT = setTimeout(deliver, 1200);
}
setInterval(() => { deliver().catch(() => {}); }, 8000);
// Scan pending letters for due-soon / overdue reminders on the server clock, so
// reminders are raised even when no browser has the app open. Shortly after boot,
// then every five minutes.
setTimeout(() => { try { reminderSweep(); } catch {} }, 15000);
remindSweepT = setInterval(() => { try { reminderSweep(); } catch {} }, 5 * 60 * 1000);
if (remindSweepT && typeof remindSweepT.unref === 'function') remindSweepT.unref();
// Retention sweeps once shortly after boot and then every hour, so a server that is
// only switched on in the morning still archives before the office notices. The
// first pass is only eight seconds in, because that is also how long a test has to
// wait to see it, and an office PC that rebooted overnight should not serve a day of
// unpruned rows first.
const runPrune = () => { void pruneOld().catch((e) => console.log('WARNING: retention pass failed: ' + e.message)); };
setTimeout(runPrune, 8000);
setInterval(runPrune, 3600000);

// Expired session rows are retired here — at boot and then every 15 minutes —
// instead of on every sign-in. The sign-in path is now leaner, and everything
// that reads the table (sessionOf(), streamIdentity(), statusData) already
// treats an expired row as invalid, so deleting slightly late changes nothing
// for anyone.
function purgeSessions() {
  const now = Date.now();
  const before = (store.sessions || []).length;
  store.sessions = (store.sessions || []).filter((r) => {
    const exp = Date.parse(r && r.expires_at || '');
    return !Number.isFinite(exp) || exp > now;
  });
  const gone = before - store.sessions.length;
  if (gone) { saveSoon(); bump('session purge'); }
  return gone;
}
purgeSessions();
setInterval(purgeSessions, 15 * 60 * 1000);


class Builder {
  constructor(rows, pk, tname) { this.rows = rows; this.pk = pk; this.tname = tname; this.ops = []; this.orders = []; this.cols = []; }
  select(cols) { this.cols = String(cols || "").split(",").map((s) => s.trim()).filter(Boolean); return this; }
  // Honour the column list the handler asks for. Without this, .select("u,name")
  // would hand the client every stored field, including password hashes.
  _proj(rows) {
    if (!this.cols.length || this.cols.indexOf("*") > -1) return rows;
    return rows.map((r) => { const o = {}; for (const c of this.cols) if (r && c in r) o[c] = r[c]; return o; });
  }
  eq(c, v) { this.ops.push((r) => String(r[c]) === String(v)); return this; }
  neq(c, v) { this.ops.push((r) => String(r[c]) !== String(v)); return this; }
  lt(c, v) { this.ops.push((r) => String(r[c]) < String(v)); return this; }
  in(c, vs) { this.ops.push((r) => vs.map(String).includes(String(r[c]))); return this; }
  // JSONB containment, matching Supabase's .contains() for the document subsets the
  // shared handler uses. Notification history asks for {doc: {to: displayName}}; doing
  // that before .limit() is what keeps the rest of the office's traffic from pushing a
  // member's own undelivered notices out of their snapshot.
  contains(c, v) {
    const part = (a, b) => {
      if (b && typeof b === 'object') {
        if (!a || typeof a !== 'object') return false;
        if (Array.isArray(b)) return Array.isArray(a) && b.every((x) => a.some((y) => part(y, x)));
        return Object.keys(b).every((k) => part(a[k], b[k]));
      }
      return a === b;
    };
    this.ops.push((r) => part(r && r[c], v)); return this;
  }
  order(c, opts) { this.orders.push({ col: c, desc: !!(opts && opts.ascending === false) }); return this; }
  limit(n) { this.limitN = n; return this; }
  maybeSingle() { this.single = true; return this._run(); }
  update(patch) { this._patch = patch; return this; }
  delete() { this._del = true; return this; }
  upsert(rows) { this._upsert = Array.isArray(rows) ? rows : [rows]; return this; }
  insert(rows) { this._insert = Array.isArray(rows) ? rows : [rows]; return this; }
  then(res, rej) { return this._run().then(res, rej); }
  async _run() {
    try {
      if (this._upsert) {
        for (const row of this._upsert) {
          const i = this.rows.findIndex((r) => String(r[this.pk]) === String(row[this.pk]));
          if (i > -1) {
            if (this.tname === 'outbox' && row.doc && this.rows[i].doc) {
              const old = this.rows[i].doc;
              // Delivery stamps belong to the server. A browser pushing its copy
              // of the same notification must never roll back "Emailed" or
              // "Sent to messenger".
              if (old.sent === true && !row.doc.sent) { row.doc.sent = true; row.doc.sentAt = old.sentAt; delete row.doc.sentErr; }
              if (old.pushed === true && !row.doc.pushed) { row.doc.pushed = true; row.doc.pushedAt = old.pushedAt; delete row.doc.pushErr; }
              // And once the mailer itself is running, the reverse direction matters
              // too: a PC must not be able to mark a notice "Emailed" that this
              // server never mailed. The manual mailto button used to set sent=true
              // locally and push it up, which both invented delivery evidence and took
              // the row out of the mail queue forever. While the channel is off the
              // browser's own flag is still the only record there is, so it is left
              // alone; while it is on, only emailScan() writes these fields.
              if (MAILCFG) {
                for (const k of ['sent', 'sentAt', 'sentErr', 'attempts', 'nextTry', 'noMail', 'mailSkip', 'mailSkipAt']) {
                  if (old[k] === undefined) delete row.doc[k]; else row.doc[k] = old[k];
                }
              }
              // Read state is server-owned for the same reason as the channel stamps:
              // a notice is held by several browsers at once (the officer's, and any
              // administrator's whole-office list), so one stale copy must not be able
              // to make it unread again or wipe when it was first delivered.
              if (old.read === true) { row.doc.read = true; if (old.readAt) row.doc.readAt = old.readAt; }
              for (const k of ['seenAt', 'readAt', 'reminders', 'remindAt']) {
                if (row.doc[k] === undefined && old[k] !== undefined) row.doc[k] = old[k];
              }
              // Keep the retry counters too, otherwise a browser re-sending its
              // whole list every few minutes would restart failed deliveries
              // from attempt zero and mail would never settle.
              for (const k of ['attempts', 'nextTry', 'sentErr', 'pAttempts', 'pNextTry', 'pushErr', 'pushSkip']) {
                if (row.doc[k] === undefined && old[k] !== undefined) row.doc[k] = old[k];
              }
            }
            this.rows[i] = row;
          } else {
            // A notice the server has never seen can carry the same lie, and that is the
            // more common direction: an officer's PC holds a notification locally (it was
            // offline, or it mailed the notice through the old mailto button) and pushes it
            // up for the first time with sent=true already on it. There is no stored copy to
            // compare against here, so without this the forged flag would become the record
            // and the notice would never enter the mail queue. The browser keeps its own
            // flag for display; the server's copy starts clean and the mailer decides.
            if (this.tname === 'outbox' && MAILCFG && row && row.doc) {
              for (const k of ['sent', 'sentAt', 'sentErr', 'attempts', 'nextTry', 'noMail', 'mailSkip', 'mailSkipAt']) delete row.doc[k];
            }
            this.rows.push(row);
          }
        }
        saveSoon();
        return { data: this._upsert, error: null };
      }
      if (this._insert) { this.rows.push(...this._insert); saveSoon(); return { data: this._insert, error: null }; }
      let out = this.rows.filter((r) => this.ops.every((f) => f(r)));
      if (this._patch) { out.forEach((r) => Object.assign(r, this._patch)); saveSoon(); return { data: this._proj(out), error: null }; }
      if (this._del) { this.rows.splice(0, this.rows.length, ...this.rows.filter((r) => !this.ops.every((f) => f(r)))); saveSoon(); return { data: null, error: null }; }
      // One chained comparator, so a second .order() is a tie-break and not a
      // replacement. Sorting each column in a separate pass leaves the LAST column
      // in charge, which is why .order("at").order("id") handed the browser rows in
      // id order and the cap then cut off an arbitrary 700 of them.
      if (this.orders.length) out = out.slice().sort((a, b) => {
        for (const o of this.orders) {
          const x = String(a[o.col]), y = String(b[o.col]);
          if (x !== y) return (x < y ? -1 : 1) * (o.desc ? -1 : 1);
        }
        return 0;
      });
      if (this.limitN !== undefined) out = out.slice(0, this.limitN);
      out = this._proj(out);
      return { data: this.single ? (out[0] ?? null) : out, error: null };
    } catch (e) { return { data: null, error: { message: String(e) } }; }
  }
}

const supabase = {
  from(name) {
    if (!PK[name]) throw new Error('unknown table ' + name);
    store[name] = store[name] || [];
    return new Builder(store[name], PK[name], name);
  },
};

// Static files are cached in memory by path + mtime + size. index.html is still
// picked up on refresh when someone edits it, without restarting the server;
// vendor scripts and images are immutable for the life of the process.
const fileCache = new Map();
async function cachedFile(rel) {
  const fp = resolve(root, rel);
  let st;
  try { st = statSync(fp); } catch { return null; }
  const key = st.mtimeMs + '|' + st.size;
  const hit = fileCache.get(rel);
  if (hit && hit.key === key) return hit;
  const buf = await readFile(fp);
  // Weak validator from mtime+size; good enough to answer If-None-Match → 304.
  const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
  const entry = { key, buf, gz: null, etag };
  if (fileCache.size > 24) fileCache.clear();
  fileCache.set(rel, entry);
  return entry;
}

// Gzip text responses when the browser accepts it. The page used to ship ~995 KB
// of HTML (before the artwork was moved to its own files); this makes the first
// load much cheaper on a busy office LAN. Binary attachments are never compressed.
// A cached `src` ({buf,gz,etag}) reuses a precomputed gz buffer and supports
// conditional revalidation (If-None-Match → 304) so unchanged files aren't resent.
function sendStatic(incoming, outgoing, code, src, type, extra) {
  const buf = Buffer.isBuffer(src) ? src : (src && src.buf) || Buffer.alloc(0);
  const gzCached = (src && src.gz) || null;
  const etag = (src && src.etag) || ('W/"' + buf.length.toString(16) + '-' + crypto.createHash('md5').update(buf).digest('hex').slice(0, 12) + '"');
  const cacheHdr = (extra && extra['cache-control']) || undefined;
  const inm = incoming.headers['if-none-match'];
  if (inm && inm.split(',').map((x) => x.trim()).some((x) => x === etag || x === '*' || x === 'W/' + etag.replace(/^W\//, ''))) {
    const h304 = H(Object.assign({ etag: etag }, extra || {}));
    if (cacheHdr) h304['cache-control'] = cacheHdr;
    outgoing.writeHead(304, h304);
    return outgoing.end();
  }
  const h = H(Object.assign({ 'content-type': type, etag: etag }, extra || {}));
  const head = incoming.method === 'HEAD';
  const textish = /^(text\/|application\/(javascript|json|xml))/i.test(type);
  if (textish && buf.length > 1024 && /\bgzip\b/i.test(incoming.headers['accept-encoding'] || '')) {
    let gz = gzCached;
    if (!gz) { gz = gzipSync(buf); if (src && typeof src === 'object' && !Buffer.isBuffer(src)) src.gz = gz; }
    h['content-encoding'] = 'gzip';
    h['vary'] = 'Accept-Encoding';
    h['content-length'] = String(gz.length);
    outgoing.writeHead(code, h);
    return outgoing.end(head ? undefined : gz);
  }
  h['content-length'] = String(buf.length);
  outgoing.writeHead(code, h);
  return outgoing.end(head ? undefined : buf);
}

// ---- attachments and the operations page ---------------------------------
const BOOT = Date.now();
// Transport-level compression for JSON/text. Binary is never compressed. The
// browser's Accept-Encoding decides; we advertise Vary and recompute Content-
// Length. Cached callers may reuse a precomputed gz buffer.
function acceptsGzip(incoming) { return /\bgzip\b/i.test((incoming && incoming.headers && incoming.headers['accept-encoding']) || ''); }
function isCompressibleType(t) { return /^(text\/|application\/(json|javascript|xml))/i.test(String(t || '')); }
function sendOutgoing(incoming, outgoing, code, headers, buf) {
  const h = Object.assign({}, headers || {});
  delete h['content-length']; delete h['Content-Length'];
  const head = incoming.method === 'HEAD';
  const body = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
  if (body.length > 1024 && isCompressibleType(h['content-type']) && acceptsGzip(incoming)) {
    const gz = gzipSync(body);
    h['content-encoding'] = 'gzip';
    h['vary'] = h['vary'] ? h['vary'] + ', Accept-Encoding' : 'Accept-Encoding';
    h['content-length'] = String(gz.length);
    outgoing.writeHead(code, h);
    return outgoing.end(head ? undefined : gz);
  }
  h['content-length'] = String(body.length);
  outgoing.writeHead(code, h);
  return outgoing.end(head ? undefined : body);
}
function sendJson(outgoing, code, obj, incoming) {
  const b = Buffer.from(JSON.stringify(obj));
  sendOutgoing(incoming || { headers: {}, method: 'GET' }, outgoing, code,
    H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }), b);
}
// An <a href> download cannot set a header, so /files accepts the session token
// in ?t= as well. Either way it must belong to a live signed-in session.
// The session token travels in the x-app-token header and nowhere else. It used to
// be accepted as ?t=…, which put a full bearer credential into every attachment
// link — and therefore into browser history and screenshots.
function headerToken(incoming) {
  return (incoming.headers['x-app-token'] || '').trim();
}
function isLoopback(incoming) {
  const a = String((incoming.socket && incoming.socket.remoteAddress) || '');
  return a === '::1' || a === '::ffff:127.0.0.1' || /^127\./.test(a.replace(/^::ffff:/, ''));
}
// An attachment is openable while some letter points at it, or for half an hour
// after being uploaded, which is the window in which an officer is still filling
// in the New letter dialog. Anything else is treated as not there.
function fileReachable(fid) {
  if (referencedFids().has(fid)) return true;
  try { return Date.now() - statSync(join(UPDIR, fid)).mtimeMs < 30 * 60 * 1000; } catch { return false; }
}
async function readCapped(incoming, cap) {
  const chunks = []; let n = 0;
  const iterator = incoming[Symbol.asyncIterator]();
  while (true) {
    const { value: c, done } = await iterator.next();
    if (done) break;
    n += c.length;
    // Leaving a for-await loop early destroys an IncomingMessage. Drain it instead,
    // without buffering more bytes, so the route can send its 413 response.
    if (n > cap) { incoming.resume(); return null; }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function uploadStats() {
  const o = { files: 0, bytes: 0 };
  try { for (const f of readdirSync(UPDIR)) { try { o.files++; o.bytes += statSync(join(UPDIR, f)).size; } catch { /* mid-delete */ } } } catch { /* no folder */ }
  return o;
}
function diskFreeMB() {
  try {
    const f = statfsSync ? statfsSync(root) : null;
    return f ? Math.round(f.bavail * f.bsize / 1048576) : -1;
  } catch { return -1; }
}
// Uploads are referenced only by the letter records, so a file no letter mentions
// any more is dead weight. The sweep runs after a push, comparing the references
// from before the write with the ones after it. Anything uploaded in the last
// 30 minutes is left alone: a PDF staged in the New letter dialog has no letter
// pointing at it until the officer presses Save, and deleting it then would lose
// the attachment they are working on.
function referencedFids() {
  const set = new Set();
  for (const r of store.letters || []) {
    const f = r && r.doc && Array.isArray(r.doc.files) ? r.doc.files : [];
    for (const x of f) if (x && typeof x.fid === 'string') set.add(x.fid);
  }
  return set;
}
function sweepUploads(before) {
  const now = Date.now();
  const live = referencedFids();
  for (const fid of before) {
    if (live.has(fid)) continue;
    try {
      const fp = join(UPDIR, fid);
      if (now - statSync(fp).mtimeMs < 30 * 60 * 1000) continue;
      unlinkSync(fp);
    } catch { /* already gone */ }
  }
}
// ---- retention -------------------------------------------------------------
// Audit rows, system-log lines and notifications are kept live for two years and
// then moved into a dated file under .archive. Nothing is thrown away: an officer
// asking about a 2024 letter can still be answered from the archive. The reason is
// the shape of the store — the whole data file is re-serialised on every save, so
// an audit table that only ever grows eventually makes the server hesitate on
// every keystroke and pushes the per-document size caps into refusing real work.
// The 300-row outbox cap already caused one office-wide freeze; this is the same
// trap at a longer fuse. Undelivered rows past two years go too — the mailer gives
// up after 5 attempts anyway, so they were never going to arrive.
const RETAIN_MS = 730 * 864e5;
const ARCDIR = resolve(root, '.archive');
let lastPrune = Number(SSTATE.lastPrune) || 0, prunedTotal = Number(SSTATE.prunedTotal) || 0, pruneBusy = false;
function rowAt(r) {
  const a = Date.parse(r && r.at || '');
  if (Number.isFinite(a) && a > 0) return a;
  const d = r && r.doc ? Number(r.doc.at) : 0;
  return Number.isFinite(d) ? d : 0;
}
async function pruneOld() {
  if (pruneBusy) return 0;
  pruneBusy = true;
  const now = Date.now(), cutoff = now - RETAIN_MS;
  try {
    const moved = {};
    let n = 0;
    for (const t of ['audit', 'syslog', 'outbox']) {
      const rows = store[t] || [];
      moved[t] = rows.filter((r) => rowAt(r) > 0 && rowAt(r) < cutoff);
      n += moved[t].length;
    }
    lastPrune = now; SSTATE.lastPrune = now;
    if (!n) { saveState(); return 0; }
    const d = new Date(now);
    const name = 'retention-' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
      + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '.json';
    try {
      mkdirSync(ARCDIR, { recursive: true });
      // Written before anything leaves the store, so a failed write cannot lose rows.
      writeFileSync(join(ARCDIR, name), JSON.stringify({
        archivedAt: d.toISOString(), olderThan: new Date(cutoff).toISOString(),
        counts: { audit: moved.audit.length, syslog: moved.syslog.length, outbox: moved.outbox.length }, rows: moved,
      }));
    } catch (e) {
      console.log('WARNING: retention archive ' + name + ' could not be written, nothing was pruned: ' + e.message);
      return 0;
    }
    for (const t of ['audit', 'syslog', 'outbox']) {
      const dead = new Set(moved[t]);
      store[t] = (store[t] || []).filter((r) => !dead.has(r));
    }
    // Flush the pruned store to disk before reporting the count, so a reader of
    // the status page that then reads the data file sees a consistent picture.
    await saveNow();
    prunedTotal += n; SSTATE.prunedTotal = prunedTotal;
    saveState();
    try {
      (store.syslog = store.syslog || []).push({ id: 'srv-prune-' + now, at: new Date(now).toISOString(), by: 'server', t: 'Retention: ' + n + ' row(s) older than 24 months archived to .archive/' + name });
      saveSoon();
    } catch { /* the archive file is the record */ }
    console.log('Retention: archived ' + n + ' old row(s) into .archive/' + name);
    return n;
  } finally { pruneBusy = false; }
}
function archiveStats() {
  const o = { files: 0, bytes: 0 };
  try { for (const f of readdirSync(ARCDIR)) { if (!/^retention-.*\.json$/.test(f)) continue; o.files++; try { o.bytes += statSync(join(ARCDIR, f)).size; } catch { /* mid-delete */ } } } catch { /* none yet */ }
  return o;
}

function statusData() {
  const live = (store.sessions || []).filter((r) => Date.parse(r.expires_at || '') > Date.now());
  const lastWrite = (() => { try { return statSync(DBFILE).mtimeMs; } catch { return 0; } })();
  return {
    ok: true, product: 'LetterTrack office server', since: BOOT, uptimeMs: Date.now() - BOOT,
    lastWriteAt: lastWrite, dataFile: DBFILE,
    counts: { accounts: (store.users || []).length, letters: (store.letters || []).length,
      audit: (store.audit || []).length, notifications: (store.outbox || []).length,
      syslog: (store.syslog || []).length, liveSessions: live.length, openStreams: streams.size },
    // The delivery picture for the last month of notices, in the order an officer
    // actually experiences them: written -> reached a PC -> read. Anything still in
    // the first two columns is work the office has not finished, so it belongs on the
    // operations page next to the backups and the disk.
    delivery: (() => {
      const win = Date.now() - 30 * 864e5;
      let undelivered = 0, waiting = 0, repeating = 0, read = 0;
      for (const r of store.outbox || []) {
        const d = r && r.doc;
        if (!d || Number(d.at) < win) continue;
        if (d.read === true) { read++; continue; }
        if (!d.seenAt) { undelivered++; continue; }
        waiting++;
        if (Number(d.reminders || 0) > 0) repeating++;
      }
      return { windowDays: 30, undelivered, waiting, repeating, read, remindMinutes: remindMinutes() };
    })(),
    attachments: uploadStats(), diskFreeMB: diskFreeMB(),
    retention: { keepDays: Math.round(RETAIN_MS / 864e5), lastPruneAt: lastPrune, prunedTotal, archive: archiveStats() },
    backup: { every: '15 min', kept: BK_KEEP, days: BK_DAYS, mirror: BKDEST || '', mirrorErr: BKMirrorErr },
    email: !!MAILCFG, mail: mailStats(), messenger: !!HOOKCFG, realtime: true, port,
  };
}
function statusHtml(d) {
  // Nothing here is user-entered today, but a backup path comes from backup.json
  // and error strings come from the OS, so the page escapes whatever it prints.
  const hEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const up = Math.floor(d.uptimeMs / 60000), when = (ms) => (ms ? new Date(ms).toLocaleString('en-GB', { hour12: false }) : 'never');
  const cell = (n, l, sub) => '<div class="c"><b>' + n + '</b><span>' + l + '</span>' + (sub ? '<i>' + sub + '</i>' : '') + '</div>';
  const yes = (v) => (v ? '<em class="y">on</em>' : '<em class="n">off</em>');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="refresh" content="20"><title>LetterTrack server status</title><style>' +
    'body{font:15px/1.5 system-ui,Segoe UI,Roboto,sans-serif;margin:0;background:#f5f7fb;color:#1d2433}' +
    '.w{max-width:920px;margin:0 auto;padding:28px 18px}h1{font-size:20px;margin:0 0 4px}' +
    '.s{color:#5a6478;margin:0 0 20px}.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}' +
    '.c{background:#fff;border:1px solid #e2e7f0;border-radius:14px;padding:14px 16px;box-shadow:0 1px 2px rgba(20,30,60,.05)}' +
    '.c b{display:block;font-size:24px}.c span{color:#5a6478;font-size:12px;text-transform:uppercase;letter-spacing:.06em}' +
    '.c i{display:block;font-style:normal;font-size:12px;color:#8a93a6;margin-top:4px}' +
    '.row{background:#fff;border:1px solid #e2e7f0;border-radius:14px;padding:14px 16px;margin-top:14px}' +
    '.row div{display:flex;justify-content:space-between;gap:12px;padding:4px 0}em{font-style:normal}' +
    '.y{color:#0d9488}.n{color:#b45309}.t{font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#5a6478;word-break:break-all}' +
    'a{color:#2f5bea}</style></head><body><div class="w">' +
    '<h1>LetterTrack office server</h1><p class="s">Running for ' + (up < 60 ? up + ' min' : Math.floor(up / 60) + ' h ' + up % 60 + ' min') +
    ' &middot; refreshed every 20 seconds</p><div class="g">' +
    cell(d.counts.accounts, 'accounts') + cell(d.counts.letters, 'letters') + cell(d.counts.notifications, 'notifications') +
    cell(d.counts.audit, 'audit rows') + cell(d.counts.syslog, 'system log') +
    cell(d.counts.liveSessions, 'live sessions', d.counts.openStreams + ' streaming') +
    cell(d.attachments.files, 'attachments', (d.attachments.bytes / 1048576).toFixed(1) + ' MB') +
    cell(d.delivery.undelivered, 'not delivered', 'last ' + d.delivery.windowDays + ' days') +
    cell(d.delivery.waiting, 'unread by them', d.delivery.repeating + ' repeating') +
    cell(d.diskFreeMB < 0 ? '?' : d.diskFreeMB + ' MB', 'disk free') +
    '</div><div class="row">' +
    '<div><span>Data file last written</span><b>' + when(d.lastWriteAt) + '</b></div>' +
    '<div><span>Email delivery</span>' + yes(d.email) + '</div>' +
    '<div><span>Emailed from</span><b class="t">' + hEsc(d.mail.from || 'no mailbox configured') + '</b></div>' +
    '<div><span>Officers with an email address</span><b>' + d.mail.addressed + ' of ' + d.mail.accounts + (d.mail.missing ? ' <em class="n">(' + d.mail.missing + ' missing)</em>' : ' <em class="y">(all of them)</em>') + '</b></div>' +
    '<div><span>Notices by email state</span><b>' + d.mail.emailed + ' emailed · ' + d.mail.waiting + ' waiting · ' + d.mail.parked + ' parked for an address · ' + d.mail.failed + ' failed · ' + d.mail.skipped + ' before the channel existed</b></div>' +
    '<div><span>Send limits</span><b>' + (d.mail.on ? d.mail.batch + ' per pass, ' + d.mail.sentToday + ' of ' + d.mail.dayMax + ' today' + (d.mail.cutoff ? ', nothing older than ' + new Date(d.mail.cutoff).toLocaleString('en-GB', { hour12: false }) : '') : 'n/a') + '</b></div>' +
    '<div><span>Messenger webhook</span>' + yes(d.messenger) + '</div>' +
    '<div><span>Realtime stream</span>' + yes(d.realtime) + '</div>' +
    '<div><span>Repeating an unread notice</span><b>' + (d.delivery.remindMinutes ? 'every ' + d.delivery.remindMinutes + ' min, up to 4 times' : 'off') + '</b></div>' +
    '<div><span>Address for other PCs</span><b class="t">http://' + (lanAddress() || 'localhost') + ':' + d.port + '/</b></div>' +
    '</div><div class="row"><div><span>Backup copies</span><b class="t">' + hEsc(resolve(root, '.backups', 'auto')) + '</b></div>' +
    '<div><span>Backup mirror</span>' + (d.backup.mirror ? (d.backup.mirrorErr ? '<em class="n">not writable: ' + hEsc(d.backup.mirrorErr) + '</em>' : '<em class="y">' + hEsc(d.backup.mirror) + '</em>') : '<em class="n">none (same disk only)</em>') + '</div>' +
    '<div><span>Retention</span><b>' + d.retention.keepDays + ' days, ' + d.retention.prunedTotal + ' row(s) archived' + (d.retention.archive.files ? ' in ' + d.retention.archive.files + ' file(s)' : '') + '</b></div>' +
    '<div><span>Last retention pass</span><b>' + when(d.retention.lastPruneAt) + '</b></div>' +
    '<div><span>Attachments live in</span><b class="t">' + hEsc(UPDIR) + '</b></div></div>' +
    '<p class="s">Copy the backups, .archive and uploads folders when you move this server to another PC. <a href="/">Open the app</a> &middot; ' +
    '<a href="/status?json=1">JSON</a></p></div></body></html>';
}

// The three libraries the page needs for Excel export, PDF export and the 3D
// header are served from the office server itself. They used to come from a
// public CDN, which meant the export buttons died the moment the server PC lost
// its internet connection — and that any compromise of that CDN could put code
// into every admin's browser, where the session token lives.
const VENDOR = { 'xlsx.full.min.js': 'text/javascript; charset=utf-8', 'jspdf.umd.min.js': 'text/javascript; charset=utf-8', 'three.min.js': 'text/javascript; charset=utf-8' };

// handleApp() also accepts the action from the JSON body. Housekeeping (sync
// flush, attachment sweep, delivery trigger) must key off the same action or a
// body-only request would be executed without being saved or broadcast.
function requestAction(url, body) {
  const q = url.searchParams.get('action');
  if (q) return q;
  try { const j = JSON.parse(body.toString('utf8')); return j && typeof j.action === 'string' ? j.action : ''; } catch { return ''; }
}

const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, 'http://localhost');
    if (url.pathname === '/events') {
      if (incoming.method !== 'GET') { outgoing.writeHead(405, H({ allow: 'GET' })); return outgoing.end(); }
      const id = streamIdentity((incoming.headers['x-app-token'] || '').trim());
      if (!id) { outgoing.writeHead(401, H({ 'content-type': 'text/plain' })); return outgoing.end('unauthorized'); }
      if (streams.size >= MAX_STREAMS) { outgoing.writeHead(429, H({ 'content-type': 'text/plain' })); return outgoing.end('too many streams'); }
      openStream(incoming, outgoing, id);
      return;
    }
    if (url.pathname === '/status') {
      // Health detail (paths, row counts, whether delivery is configured) is only
      // for the machine running the server. Any other PC on the network could use it
      // as a map, while the office staff who need it sit at the server itself.
      if (!isLoopback(incoming)) {
        outgoing.writeHead(403, H({ 'content-type': 'text/plain; charset=utf-8' }));
        return outgoing.end('The health page is only available on the PC running the server. Open http://localhost:' + port + '/status there.');
      }
      const d = statusData();
      if (url.searchParams.get('json') === '1' || /application\/json/i.test(incoming.headers.accept || '')) return sendJson(outgoing, 200, d, incoming);
      const b = Buffer.from(statusHtml(d));
      outgoing.writeHead(200, H({ 'content-type': 'text/html; charset=utf-8', 'content-length': String(b.length), 'cache-control': 'no-store' }));
      return outgoing.end(b);
    }
    if (url.pathname === '/ai/status') {
      if (incoming.method !== 'GET') { outgoing.writeHead(405, H({ allow: 'GET' })); return outgoing.end(); }
      const identity = streamIdentity(headerToken(incoming));
      if (!identity) return sendJson(outgoing, 401, { error: 'unauthorized' });
      const key = refreshGeminiKey();
      return sendJson(outgoing, 200, { ok: true, configured: !!key, model: 'gemini-3.5-flash-lite', canManage: canManageAi(identity) });
    }
    if (url.pathname === '/ai/config') {
      if (incoming.method !== 'POST') { outgoing.writeHead(405, H({ allow: 'POST' })); return outgoing.end(); }
      const identity = streamIdentity(headerToken(incoming));
      if (!identity) return sendJson(outgoing, 401, { error: 'unauthorized' });
      if (!canManageAi(identity)) return sendJson(outgoing, 403, { error: 'forbidden' });
      if (Number(incoming.headers['content-length'] || 0) > 4096) return sendJson(outgoing, 413, { error: 'too_large' });
      const body = await readCapped(incoming, 4096);
      if (body === null) return sendJson(outgoing, 413, { error: 'too_large' });
      let payload;
      try { payload = JSON.parse(body.toString('utf8')); }
      catch { return sendJson(outgoing, 400, { error: 'invalid_json' }); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.apiKey !== 'string') {
        return sendJson(outgoing, 400, { error: 'invalid_api_key' });
      }
      let key = '';
      try { key = saveGeminiKey(payload.apiKey); }
      catch { return sendJson(outgoing, 400, { error: 'invalid_api_key' }); }
      (store.syslog = store.syslog || []).push({
        id: 'srv-ai-' + Date.now(),
        at: new Date().toISOString(),
        by: identity.name,
        t: key ? 'Configured Gemini AI assistant API key' : 'Cleared Gemini AI assistant API key',
      });
      saveSoon();
      bump('ai');
      return sendJson(outgoing, 200, { ok: true, configured: !!key, model: 'gemini-3.5-flash-lite', canManage: true });
    }
    if (url.pathname === '/ai/test') {
      if (incoming.method !== 'POST') { outgoing.writeHead(405, H({ allow: 'POST' })); return outgoing.end(); }
      const identity = streamIdentity(headerToken(incoming));
      if (!identity) return sendJson(outgoing, 401, { error: 'unauthorized' });
      if (!canManageAi(identity)) return sendJson(outgoing, 403, { error: 'forbidden' });
      const key = refreshGeminiKey();
      if (!key) return sendJson(outgoing, 400, { ok: false, error: 'ai_not_configured' });
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite', {
          method: 'GET',
          headers: { 'x-goog-api-key': key },
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) return sendJson(outgoing, 200, { ok: true, model: 'gemini-3.5-flash-lite' });
        if (res.status === 429) return sendJson(outgoing, 429, { ok: false, error: 'ai_provider_limited' });
        if (res.status === 400 || res.status === 401 || res.status === 403) return sendJson(outgoing, 400, { ok: false, error: 'ai_invalid_key' });
        return sendJson(outgoing, 502, { ok: false, error: 'ai_unavailable' });
      } catch {
        return sendJson(outgoing, 502, { ok: false, error: 'ai_unavailable' });
      }
    }
    if (url.pathname === '/ai/chat') {
      if (incoming.method !== 'POST') { outgoing.writeHead(405, H({ allow: 'POST' })); return outgoing.end(); }
      const identity = streamIdentity(headerToken(incoming));
      if (!identity) return sendJson(outgoing, 401, { error: 'unauthorized' });
      const key = refreshGeminiKey();
      if (!key) return sendJson(outgoing, 503, { error: 'ai_not_configured' });
      if (Number(incoming.headers['content-length'] || 0) > 20000) return sendJson(outgoing, 413, { error: 'too_large' });
      const body = await readCapped(incoming, 20000);
      if (body === null) return sendJson(outgoing, 413, { error: 'too_large' });
      let payload;
      try { payload = JSON.parse(body.toString('utf8')); }
      catch { return sendJson(outgoing, 400, { error: 'invalid_json' }); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return sendJson(outgoing, 400, { error: 'invalid_json' });
      const message = typeof payload.message === 'string' ? payload.message.trim() : '';
      if (!message || message.length > 2000) return sendJson(outgoing, 400, { error: 'invalid_message' });
      const history = payload.history;
      if (history !== undefined && (!Array.isArray(history) || history.length > 10 ||
        history.some((item) => !item || !['user', 'model'].includes(item.role) ||
          typeof item.text !== 'string' || !item.text.trim() || item.text.length > 2000))) {
        return sendJson(outgoing, 400, { error: 'invalid_history' });
      }
      if (!allowAiRequest(identity.u)) return sendJson(outgoing, 429, { error: 'ai_rate_limited' });
      const contents = (history || []).map((item) => ({ role: item.role, parts: [{ text: item.text }] }));
      contents.push({ role: 'user', parts: [{ text: message }] });
      let upstream;
      try {
        upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: 'You are a general-purpose assistant available inside LetterTrack. Reply in the language the user uses, including Sinhala when appropriate. Be clear and concise. You are not connected to LetterTrack records or official systems; never claim to have checked private records or invent official facts. Remind the user not to share confidential or personal information.' }] },
            contents,
            generationConfig: { maxOutputTokens: 1024 },
          }),
          signal: AbortSignal.timeout(30000),
        });
      } catch (e) {
        console.log('Gemini request failed: ' + (e && e.name === 'TimeoutError' ? 'timeout' : 'network error'));
        return sendJson(outgoing, 502, { error: 'ai_unavailable' });
      }
      if (!upstream.ok) {
        console.log('Gemini returned HTTP ' + upstream.status + '.');
        if (upstream.status === 429) return sendJson(outgoing, 429, { error: 'ai_provider_limited' });
        if (upstream.status === 401 || upstream.status === 403) return sendJson(outgoing, 502, { error: 'ai_invalid_key' });
        if (upstream.status === 400) {
          let errBody = '';
          try { errBody = await upstream.text(); } catch {}
          if (/API_KEY|API key/i.test(errBody)) return sendJson(outgoing, 502, { error: 'ai_invalid_key' });
        }
        return sendJson(outgoing, 502, { error: 'ai_unavailable' });
      }
      let result;
      try { result = await upstream.json(); }
      catch { return sendJson(outgoing, 502, { error: 'ai_bad_response' }); }
      const parts = result && result.candidates && result.candidates[0] &&
        result.candidates[0].content && result.candidates[0].content.parts;
      const answer = Array.isArray(parts)
        ? parts.map((part) => typeof part.text === 'string' ? part.text : '').join('').trim()
        : '';
      if (!answer) return sendJson(outgoing, 502, { error: 'ai_no_response' });
      return sendJson(outgoing, 200, { ok: true, answer: answer.slice(0, 10000) });
    }
    // Graceful stop, asked for by the watchdog before it would have to kill this
    // process. A kill on Windows leaves no chance to flush the debounced save, so up
    // to 400 ms of office writes used to vanish with it.
    if (url.pathname === '/admin/shutdown' && incoming.method === 'POST') {
      if (!isLoopback(incoming)) { outgoing.writeHead(403, H({ 'content-type': 'text/plain' })); return outgoing.end('loopback only'); }
      sendJson(outgoing, 200, { ok: true, stopping: true });
      try { await saveNow(); } catch { /* already answering */ }
      console.log('Shutdown requested from the local watchdog.');
      setTimeout(() => process.exit(0), 200);
      return;
    }
    // A test message proves the mailbox and the format without waiting for a letter.
    // It is loopback-only (the same trust level as the shutdown button), needs a live
    // session, and can only ever address the officer who asked — so nobody on the LAN
    // can use this office's mailbox to mail somebody else.
    if (url.pathname === '/mailtest' && incoming.method === 'POST') {
      if (!isLoopback(incoming)) { outgoing.writeHead(403, H({ 'content-type': 'text/plain' })); return outgoing.end('loopback only'); }
      const id = streamIdentity(headerToken(incoming));
      if (!id) { outgoing.writeHead(401, H({ 'content-type': 'text/plain' })); return outgoing.end('unauthorized'); }
      const last = mailTestAt.get(id.u) || 0;
      if (Date.now() - last < 30000) return sendJson(outgoing, 429, { ok: false, error: 'One test every 30 seconds. Wait ' + Math.ceil((30000 - (Date.now() - last)) / 1000) + ' s.' });
      mailTestAt.set(id.u, Date.now());
      const r = await mailTestTo(id);
      if (r.ok) console.log('Test email sent to ' + r.to + ' for ' + id.name + '.');
      return sendJson(outgoing, r.ok ? 200 : 502, r);
    }
    // Attachments: POST the raw bytes, get back a stored id. The name the office
    // staff gave the file stays in the letter record, never in the path, so a
    // crafted name cannot escape the uploads folder.
    if (url.pathname === '/files' && incoming.method === 'POST') {
      if (!streamIdentity(headerToken(incoming))) return sendJson(outgoing, 401, { error: 'unauthorized' });
      if (Number(incoming.headers['content-length'] || 0) > MAX_UPLOAD) return sendJson(outgoing, 413, { error: 'too_large', max: MAX_UPLOAD });
      const buf = await readCapped(incoming, MAX_UPLOAD);
      if (buf === null) return sendJson(outgoing, 413, { error: 'too_large', max: MAX_UPLOAD });
      if (!buf || !buf.length) return sendJson(outgoing, 400, { error: 'empty_file' });
      let ext = String(url.searchParams.get('ext') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
      if (!ext) ext = (extname(String(url.searchParams.get('name') || '')).slice(1) || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
      if (!ext) ext = 'bin';
      // Timestamp keeps the ids readable in the folder listing, and the random part
      // is from the crypto generator: a signed-in account should not be able to
      // predict another officer's upload name.
      const fid = 'a' + Date.now().toString(36) + crypto.randomBytes(6).toString('hex') + '.' + ext;
      try { writeFileSync(join(UPDIR, fid), buf); } catch (e) { return sendJson(outgoing, 500, { error: 'write_failed', why: String(e.message).slice(0, 120) }); }
      bump('attach');
      return sendJson(outgoing, 200, { ok: true, fid, size: buf.length });
    }
    const fm = FID_RE.exec(url.pathname);
    if (fm) {
      if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
        outgoing.writeHead(405, H({ allow: 'GET, HEAD' })); return outgoing.end();
      }
      // Only a live session in the request header opens a file. The session token is
      // no longer accepted in the query string, because a URL like that ends up in
      // browser history, in the Referer header of an embedded document, and in any
      // screenshot of an open PDF — and it is a full bearer credential for the API.
      if (!streamIdentity(headerToken(incoming))) return sendJson(outgoing, 401, { error: 'unauthorized' });
      // A file is only reachable while a letter points at it, or in the short window
      // after an upload in which the officer has not pressed Save yet. Without this,
      // uploads/ doubles as a free file host: anything anyone signs in and uploads
      // would stay openable forever.
      if (!fileReachable(fm[1])) {
        outgoing.writeHead(404, H({ 'content-type': 'text/plain; charset=utf-8' }));
        return outgoing.end('This attachment is not linked to any letter.');
      }
      const fp = join(UPDIR, fm[1]);
      let st = null;
      try { st = statSync(fp); } catch { /* deleted */ }
      if (!st || !st.isFile()) { outgoing.writeHead(404, H({ 'content-type': 'text/plain' })); return outgoing.end('This attachment is no longer on the server.'); }
      const ext = (fm[1].split('.').pop() || '').toLowerCase();
      const h = H({ 'content-type': EXT_MIME[ext] || 'application/octet-stream', 'content-length': String(st.size),
        // Never cacheable: the right to open this file belongs to one session, and a
        // cached copy on a shared office PC would outlive it.
        'cache-control': 'no-store' });
      // Inline for images and PDFs so they open in a tab; force a download for
      // everything else, and for anything the page asks to save.
      if (url.searchParams.get('dl') === '1' || !(EXT_MIME[ext] || '').match(/^(application\/pdf|image\/|text\/)/)) {
        const nm = String(url.searchParams.get('name') || fm[1]).replace(/[^\w .()\-[\]]/g, '_').slice(0, 120);
        h['content-disposition'] = 'attachment; filename="' + nm + '"';
      }
      outgoing.writeHead(200, h);
      if (incoming.method === 'HEAD') return outgoing.end();
      return createReadStream(fp).pipe(outgoing);
    }
    if (url.pathname === '/functions/v1/app') {
      // Cap the body before buffering it. The handler's own check used to run
      // only after the entire request was already sitting in server memory.
      const API_CAP = 24 * 1024 * 1024;
      if (Number(incoming.headers['content-length'] || 0) > API_CAP) {
        outgoing.writeHead(413, H({ 'content-type': 'application/json; charset=utf-8' }));
        return outgoing.end('{"error":"too_large"}');
      }
      const body = await readCapped(incoming, API_CAP);
      if (body === null) {
        outgoing.writeHead(413, H({ 'content-type': 'application/json; charset=utf-8' }));
        return outgoing.end('{"error":"too_large"}');
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(incoming.headers)) { try { headers.set(k, v); } catch { /* skip invalid */ } }
      if (body.length) headers.set('content-length', String(body.length));
      const request = new Request(url, { method: incoming.method, headers, body: body.length ? body : undefined });
      const act = incoming.method !== 'GET' ? (url.searchParams.get('action') || '') : '';
      const isPush = act === 'push';
      const beforeFids = isPush ? referencedFids() : null;
      // A restore replaces every letter, audit and system-log row in one call, so the
      // state from a second earlier is copied under its own name first. The rotating
      // backups would not have caught a bad restore: the replaced data is perfectly
      // valid and would be backed up as if it were meant to be there.
      if (act === 'restore') {
        try {
          await saveNow();
          if (existsSync(DBFILE)) {
            mkdirSync(BKDIR, { recursive: true });
            const d = new Date();
            const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
              + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + String(d.getSeconds()).padStart(2, '0');
            await copyFile(DBFILE, join(BKDIR, 'pre-restore-' + stamp + '.json'));
          }
        } catch (e) { console.log('WARNING: could not keep a pre-restore copy: ' + e.message); }
      }
      let response = await handleApp({ request, supabase });
      if (beforeFids) { try { sweepUploads(beforeFids); } catch { /* never break a write */ } }
      let outBuf = Buffer.from(await response.arrayBuffer());
      let outHeaders = Object.fromEntries(response.headers);
      if (url.searchParams.get('action') === 'ping') {
        try {
          const j = JSON.parse(outBuf.toString('utf8'));
          if (j && j.ok) {
            j.email = !!MAILCFG;
            j.realtime = true;
            j.hook = !!HOOKCFG;
            j.mailHost = MAILCFG ? String(MAILCFG.host) : '';
            // The mail picture, so the Email addresses screen can tell an officer
            // which end is broken: no mailbox configured on the server, or no address
            // saved for them. Read-only, and ping is a GET, so nothing is written here.
            j.mail = mailStats();
            j.hookHost = HOOKCFG ? safeHost(HOOKCFG.url) : '';
            j.rev = REV;
            outBuf = Buffer.from(JSON.stringify(j)); outHeaders = Object.assign({}, outHeaders, { 'content-length': String(outBuf.length) });
          }
        } catch {}
      }
      // A push or a restore is the office's own work being written down, so it is
      // flushed straight away — and flushed before the answer goes back, so a browser
      // is never told "saved" while the write still lives only in this process's
      // memory. There is deliberately no coalescing window here: with one, a write
      // that lands just after the previous flush quietly falls back to the 400 ms
      // debounce, which is exactly the half-second of work a crash used to swallow.
      // The whole file is re-written in a few milliseconds, and a burst of pushes is
      // rarer than the data loss it would risk.
      if (incoming.method !== 'GET') {
        const act = requestAction(url, body);
        if (act === 'push' || act === 'restore') {
          if (!(await saveNow()) && response.status < 400) {
            // The data is still in memory, but telling the browser it was saved
            // would let it clear its retry queue and lose the work permanently.
            outBuf = Buffer.from('{"ok":false,"error":"save_failed"}');
            outHeaders = Object.assign({}, outHeaders, { 'content-length': String(outBuf.length) });
            response = { status: 500 };
          }
        } else saveSoon();
      }
      sendOutgoing(incoming, outgoing, response.status, H(outHeaders), outBuf);
      if (incoming.method !== 'GET') {
        const act = requestAction(url, body);
        bump(act === 'push' ? 'write' : act || 'server');
        if (act === 'push' || act === 'login' || act === 'newuser' || act === 'restore' || act === 'setstatus' || act === 'resetpw') deliverSoon();
      }
      return;
    }
    // Page artwork, extracted from index.html so it compresses/caches separately.
    // Exact names only — nothing from the URL is ever used as a filesystem path.
    const ASSETS = { 'login-lighthouse.jpg': 'image/jpeg', 'dashboard-hero.jpg': 'image/jpeg',
      // The interface fonts ship with the app so no third-party fonts request can
      // hold the document's load event open on a slow office network.
      'manrope-latin.woff2': 'font/woff2', 'noto-sinhala-sinhala.woff2': 'font/woff2' };
    const am = /^\/assets\/([a-z0-9._-]+)$/i.exec(url.pathname);
    if (am && ASSETS[am[1]] && (incoming.method === 'GET' || incoming.method === 'HEAD')) {
      const e = await cachedFile('assets/' + am[1]);
      if (!e) { outgoing.writeHead(404, H({ 'content-type': 'text/plain' })); return outgoing.end('not found'); }
      return sendStatic(incoming, outgoing, 200, e, ASSETS[am[1]], { 'cache-control': 'public, max-age=604800' });
    }
    // Only the three named files are ever served from vendor/, keyed by exact name,
    // so this cannot be turned into a way to read the folder or the data file.
    const vm = /^\/vendor\/([a-z0-9._-]+)$/i.exec(url.pathname);
    if (vm && VENDOR[vm[1]] && (incoming.method === 'GET' || incoming.method === 'HEAD')) {
      const e = await cachedFile('vendor/' + vm[1]);
      if (!e) {
        console.log('WARNING: ' + vm[1] + ' is missing from vendor/. Copy the vendor folder with the project, or let the page fall back to the CDN.');
        outgoing.writeHead(404, H({ 'content-type': 'text/plain' }));
        return outgoing.end('not bundled');
      }
      return sendStatic(incoming, outgoing, 200, e, VENDOR[vm[1]], { 'cache-control': 'public, max-age=86400' });
    }
    if (url.pathname === '/supabase-config.js' && (incoming.method === 'GET' || incoming.method === 'HEAD')) {
      const e = await cachedFile('supabase-config.js');
      if (!e) { outgoing.writeHead(404, H({ 'content-type': 'text/plain' })); return outgoing.end('not configured'); }
      return sendStatic(incoming, outgoing, 200, e, 'text/javascript; charset=utf-8', { 'cache-control': 'no-store' });
    }
    if ((url.pathname === '/' || url.pathname === '/index.html') && incoming.method === 'GET') {
      const e = await cachedFile('index.html');
      if (!e) { outgoing.writeHead(404, H({ 'content-type': 'text/plain' })); return outgoing.end('not found'); }
      // Revalidate on every load, but a 304 (unchanged ETag) means no 448 KB body.
      return sendStatic(incoming, outgoing, 200, e, 'text/html; charset=utf-8', { 'cache-control': 'no-cache' });
    }
    outgoing.writeHead(404, H({ 'content-type': 'text/plain; charset=utf-8' }));
    outgoing.end('not found');
  } catch (e) {
    console.error('request failed:', incoming.method, incoming.url, e && (e.stack || e.message || e));
    if (!outgoing.headersSent) {
      outgoing.writeHead(500, H({ 'content-type': 'application/json' }));
      outgoing.end('{"error":"server_request_failed"}');
    } else { try { outgoing.end(); } catch { /* already closing */ } }
  }
});
// A notification stream stays open for hours; the default 5 minute request
// timeout in Node would cut it off mid-shift.
server.requestTimeout = 0;
server.keepAliveTimeout = 65000;
server.listen(port, '0.0.0.0', () => {
  console.log('LetterTrack office server is running.');
  console.log('On this PC:            http://localhost:' + port + '/');
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) for (const n of nets[name] || [])
    if (n.family === 'IPv4' && !n.internal) console.log('On other PCs, open:    http://' + n.address + ':' + port + '/');
  console.log('Data is saved to ' + DBFILE);
  console.log('Attachments are stored in ' + UPDIR);
  console.log('Server health page:    http://localhost:' + port + '/status');
  console.log('Realtime delivery is ON: signed-in pages receive notifications the moment they are written.');
  // The address count is printed at boot because it is the thing that decides whether
  // "email is on" actually reaches anybody: a mailbox with no officers in it sends nothing.
  // The history cut-off is taken here rather than on the first delivery pass for the same
  // reason it is stored in server-state.json: the first pass is usually triggered by the
  // push that wrote the notice it is judging, and a cut-off stamped then would brand a
  // letter written one second after boot as "before email existed" and never mail it.
  if (MAILCFG) mailCut();
  { const ms = mailStats();
    console.log(MAILCFG
      ? 'Email sending is ON via ' + MAILCFG.host + ' as ' + (ms.from || MAILCFG.user) + '. Notices are emailed automatically, '
        + ms.batch + ' per pass, up to ' + ms.dayMax + ' a day. Addresses saved for ' + ms.addressed + ' of ' + ms.accounts
        + ' accounts' + (ms.missing ? ' — ' + ms.missing + ' will stay in the app until you add them on the Email addresses screen.' : '.')
      : 'Email sending is OFF. To enable, copy email.sample.json to email.json, fill in a mailbox, and restart this server. '
        + '(Addresses are saved for ' + ms.addressed + ' of ' + ms.accounts + ' accounts.)'); }
  console.log(HOOKCFG ? 'Messenger webhook is ON via ' + safeHost(HOOKCFG.url) + '. Every notification is also posted there.'
    : 'Messenger webhook is OFF. To enable, copy webhook.sample.json to webhook.json and restart this server.');
  console.log('Keep this window open. Stop with Ctrl+C.');
});
