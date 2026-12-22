// LetterTrack shared server core.
//
// This is the Next.js port of office-server.mjs. The old file was a standalone
// node:http server; here the same behaviour lives in one module that the Route
// Handlers under app/ call into. Everything the office PC used to get from the
// process supervisor (the in-process JSON store, the rotating backups, the
// server-clock delivery ladders, retention) still happens, once, in this module.
//
// One process, one store: Next.js runs every Route Handler in the same Node
// process, so the module-level singletons below are shared, exactly as the
// per-request closures were in office-server.mjs. globalThis guards stop the
// background timers being started twice across a dev-server hot reload.
import { readFile, writeFile, rename, copyFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import * as fsAll from 'node:fs';
import { resolve, join } from 'node:path';
import { networkInterfaces } from 'node:os';
import net from 'node:net';
import tls from 'node:tls';

// statfsSync only exists on Node 18.15+.
const statfsSync = typeof fsAll.statfsSync === 'function' ? fsAll.statfsSync : null;

// The project root is wherever `next dev` / `next start` was launched (the
// folder holding index.html and lettertrack-data.json). LT_ROOT is an escape
// hatch for running the server against a different data folder.
export const ROOT = resolve(process.env.LT_ROOT || process.cwd());
export const PORT = Number(process.env.PORT || 5174);

export const PK = { users: 'u', sessions: 'token', letters: 'id', audit: 'id', syslog: 'id', outbox: 'id', kv: 'key' };
const DBFILE = resolve(ROOT, 'lettertrack-data.json');
const MAILFILE = resolve(ROOT, 'email.json');
// Attachments live as loose files in uploads/ next to the data file.
export const UPDIR = resolve(ROOT, 'uploads');
export const MAX_UPLOAD = 25 * 1024 * 1024;
export const FID_RE = /^\/files\/(a[0-9a-z]{8,26}\.[a-z0-9]{1,5})$/;
export const EXT_MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', txt: 'text/plain; charset=utf-8', zip: 'application/zip' };
try { mkdirSync(UPDIR, { recursive: true }); } catch (e) { console.log('WARNING: cannot create the uploads folder: ' + e.message); }

// Baseline security headers for every response.
export const SEC = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
export const H = (extra) => Object.assign({}, SEC, extra || {});

// ---- optional integrations -------------------------------------------------
const HOOKFILE = resolve(ROOT, 'webhook.json');
export const GEMINIFILE = resolve(ROOT, 'gemini.json');
export let MAILCFG = null;
try { const m = JSON.parse(readFileSync(MAILFILE, 'utf8')); if (m && m.host && m.user) MAILCFG = m; } catch {}
export let HOOKCFG = null;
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
export function refreshGeminiKey() {
  try {
    const mtime = existsSync(GEMINIFILE) ? statSync(GEMINIFILE).mtimeMs : -1;
    if (mtime !== geminiMtime) return loadGeminiKey();
  } catch {}
  return GEMINI_KEY;
}
export function saveGeminiKey(rawKey) {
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
export function canManageAi(identity) {
  return !!(identity && (identity.u === 'admin1' || identity.maySeeAll));
}
loadGeminiKey();

// Facts the server has to remember across a restart, kept apart from the
// operator's credential files.
const STATEFILE = resolve(ROOT, 'server-state.json');
let SSTATE = {};
try { const s = JSON.parse(readFileSync(STATEFILE, 'utf8')); if (s && typeof s === 'object' && !Array.isArray(s)) SSTATE = s; } catch {}
function saveState() {
  try { writeFileSync(STATEFILE + '.tmp', JSON.stringify(SSTATE, null, 1)); renameSync(STATEFILE + '.tmp', STATEFILE); } catch (e) { console.log('WARNING: could not save server state: ' + e.message); }
}

// Optional second copy of every automatic backup.
const BKCFGFILE = resolve(ROOT, 'backup.json');
let BKDEST = null;
try { const b = JSON.parse(readFileSync(BKCFGFILE, 'utf8')); if (b && b.copyTo) BKDEST = resolve(String(b.copyTo)); } catch {}
let BKMirrorErr = '';

export const store = load();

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
export function saveSoon() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { saveT = null; void saveNow(); }, 400);
}
// Rotating safety copies into .backups/auto.
const BKDIR = resolve(ROOT, '.backups', 'auto');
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
let saving = Promise.resolve();
function tablesDoc() {
  const doc = JSON.stringify({ savedAt: new Date().toISOString(), tables: store });
  const compare = doc.replace(/"savedAt":"[^"]*",/, '');
  return { doc, compare };
}
// Resolves true when the store is safe on disk (or provably unchanged).
export function saveNow() {
  clearTimeout(saveT); saveT = null;
  const tmp = DBFILE + '.tmp';
  const prev = saving;
  saving = prev.catch(() => {}).then(async () => {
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
// A restore replaces every row, so the state from one second earlier is kept.
export async function preRestoreCopy() {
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

// ---- realtime hub (Server-Sent Events) ------------------------------------
const streams = new Set();
export const MAX_STREAMS = 64;
let REV = 0;
function sseWrite(c, ev, data) {
  try { c.write('event: ' + ev + '\ndata: ' + JSON.stringify(data) + '\n\n'); } catch { /* socket gone */ }
}
let bumpT = null, bumpWhy = '';
function broadcast() {
  bumpT = null;
  REV++;
  const why = bumpWhy; bumpWhy = '';
  for (const c of streams) sseWrite(c, 'update', { rev: REV, t: Date.now(), reason: why });
}
// Writes arrive in bursts; coalesce into one frame per 400 ms.
export function bump(reason) {
  bumpWhy = bumpWhy ? bumpWhy + ',' + reason : reason;
  if (bumpT) return;
  bumpT = setTimeout(broadcast, 400);
}
// The stream is opened by the /events Route Handler; `write` is the SSE sink.
export function openSse(write, id) {
  const c = { write, u: id.u };
  streams.add(c);
  write(': open\n\n');
  sseWrite(c, 'hello', {
    rev: REV, t: Date.now(), name: id.name, mode: 'sse',
    email: !!MAILCFG, hook: !!HOOKCFG, mailHost: MAILCFG ? String(MAILCFG.host) : '',
    hookHost: HOOKCFG ? safeHost(HOOKCFG.url) : '',
  });
  const hb = setInterval(() => { try { write(': ping\n\n'); } catch { /* closed */ } }, 15000);
  if (hb && typeof hb.unref === 'function') hb.unref();
  let closed = false;
  const bye = () => { if (closed) return; closed = true; clearInterval(hb); streams.delete(c); };
  return bye;
}
export function openStreamCount() { return streams.size; }
export function revision() { return REV; }

const aiRequests = new Map();
export function allowAiRequest(u) {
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
export function safeHost(url) { try { return new URL(url).host; } catch { return ''; } }
export function lanAddress() {
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) for (const n of nets[name] || [])
    if (n.family === 'IPv4' && !n.internal) return n.address;
  return '';
}

// The page sends its session token in a header; token checks run against the
// same session table the API uses.
export function streamIdentity(token) {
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
export function headerToken(request) {
  return (request.headers.get('x-app-token') || '').trim();
}
export function clientIp(request) {
  return String((request && request.socket && request.socket.remoteAddress) || '');
}
// Ordinary Next Requests have no trusted socket peer and must fail closed. A
// runtime adapter may attach the actual incoming socket; client headers and Host
// are never evidence that a request originated on this machine.
export function isLoopback(request) {
  const ip = clientIp(request).replace(/^::ffff:/, '');
  return ip === '::1' || /^127\./.test(ip);
}

// ---- SMTP ------------------------------------------------------------------
function smtpReply(sock, signal) {
  return new Promise((res, rej) => {
    let buf = ''; const lines = [];
    const cleanup = () => {
      sock.removeListener('data', onData);
      sock.removeListener('error', onError);
      sock.removeListener('close', onClose);
      sock.removeListener('end', onClose);
      if (signal) signal.removeEventListener('abort', onAbort);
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
    const onClose = () => { cleanup(); rej(new Error('SMTP connection closed')); };
    const onAbort = () => { cleanup(); rej(signal.reason || new Error('SMTP timeout')); };
    if (signal && signal.aborted) { onAbort(); return; }
    sock.on('data', onData);
    sock.once('error', onError);
    sock.once('close', onClose);
    sock.once('end', onClose);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}
function smtpReady(sock, event, signal) {
  return new Promise((res, rej) => {
    const cleanup = () => {
      sock.removeListener(event, onReady);
      sock.removeListener('error', onError);
      sock.removeListener('close', onClose);
      sock.removeListener('end', onClose);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const onReady = () => { cleanup(); res(); };
    const onError = (e) => { cleanup(); rej(e); };
    const onClose = () => { cleanup(); rej(new Error('SMTP connection closed')); };
    const onAbort = () => { cleanup(); rej(signal.reason || new Error('SMTP timeout')); };
    if (signal && signal.aborted) { onAbort(); return; }
    sock.once(event, onReady);
    sock.once('error', onError);
    sock.once('close', onClose);
    sock.once('end', onClose);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}
const b64u = (s) => Buffer.from(s, 'utf8').toString('base64');
const mailAddr = (m) => { const q = String(m || '').match(/<([^>]+)>/); return q ? q[1] : String(m || ''); };

async function smtpSend(cfg, to, subject, body) {
  const host = cfg.host, port = cfg.port || (cfg.secure ? 465 : 587);
  let sock = cfg.secure
    ? tls.connect({ host, port, servername: host, rejectUnauthorized: !cfg.insecure })
    : net.connect({ host, port });
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort(new Error('SMTP timeout'));
    try { sock.destroy(); } catch {}
  }, 25000);
  const done = (p) => { clearTimeout(timer); try { sock.end(); } catch {} return p; };
  try {
    await smtpReady(sock, cfg.secure ? 'secureConnect' : 'connect', abort.signal);
    let r = await smtpReply(sock, abort.signal);
    if (r.code !== 220) throw new Error('server refused: ' + r.code);
    const cmd = async (line, expect) => {
      sock.write(line + '\r\n');
      const rr = await smtpReply(sock, abort.signal);
      if (rr.code !== expect) throw new Error(rr.code + ' ' + rr.text);
      return rr;
    };
    r = await cmd('EHLO localhost', 250);
    if (!cfg.secure && /STARTTLS/i.test(r.caps + ' ' + r.text)) {
      await cmd('STARTTLS', 220);
      sock = tls.connect({ socket: sock, servername: host, rejectUnauthorized: !cfg.insecure });
      await smtpReady(sock, 'secureConnect', abort.signal);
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
    r = await smtpReply(sock, abort.signal);
    if (r.code !== 250) throw new Error(r.code + ' ' + r.text);
    try { sock.write('QUIT\r\n'); } catch {}
    return done(true);
  } catch (e) { try { sock.destroy(); } catch {} clearTimeout(timer); throw e; }
}

let mailBusy = false;
const MAIL_BATCH = 4;
const MAIL_DAY_DEFAULT = 400;
function mailDayKey() { return new Date().toISOString().slice(0, 10); }
function mailCut() {
  if (!MAILCFG) return 0;
  if (!Number(SSTATE.mailStart)) { SSTATE.mailStart = Date.now(); saveState(); }
  return Number(SSTATE.mailStart);
}
function mailDayMax() {
  const n = Number(MAILCFG && MAILCFG.dayMax);
  return Number.isFinite(n) && n > 0 ? Math.min(2000, Math.round(n)) : MAIL_DAY_DEFAULT;
}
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
  return '\n\n—\nLetterTrack · the register is at http://' + host + ':' + PORT + '/\n'
    + 'This notice was emailed automatically when a letter needed you. Reading it in the app, '
    + 'not replying to this mail, is what marks it dealt with.';
}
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
export function mailStats() {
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
const mailTestAt = new Map();
export async function mailTestTo(id) {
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
export function mailThrottle(id) {
  const last = mailTestAt.get(id.u) || 0;
  if (Date.now() - last < 30000) return 30000 - (Date.now() - last);
  mailTestAt.set(id.u, Date.now());
  return 0;
}

// ---- messenger webhook -----------------------------------------------------
let hookBusy = false;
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
const REMIND_CAP = 4;
const REMIND_WINDOW = 7 * 864e5;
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
    if (!d.seenAt || Number(d.at) < fresh || Number(d.reminders || 0) >= REMIND_CAP) continue;
    const last = Number(d.remindAt || d.seenAt) || 0;
    if (last > cut) continue;
    d.reminders = Number(d.reminders || 0) + 1;
    d.remindAt = now;
    changed++;
  }
  return changed;
}

const LETTER_DUEIN_MS = 2 * 864e5;
function letterOpen(l) { return l && l.status !== 'Closed'; }
export function reminderSweep() {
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
export async function deliver() {
  if (delivering) return;
  delivering = true;
  let changed = 0, reminded = 0;
  try {
    reminded = remindScan();
    if (MAILCFG || HOOKCFG) { changed += await emailScan(); changed += await hookScan(); }
  } finally { delivering = false; }
  if (reminded) { saveSoon(); bump('remind'); }
  if (changed) { saveSoon(); bump('delivery'); }
}
export function deliverSoon() {
  clearTimeout(deliverT);
  deliverT = setTimeout(deliver, 1200);
}

// Expired session rows are retired here instead of on every sign-in.
export function purgeSessions() {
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

// ---- the in-process store shim (Supabase-shaped) ---------------------------
class Builder {
  constructor(rows, pk, tname) { this.rows = rows; this.pk = pk; this.tname = tname; this.ops = []; this.orders = []; this.cols = []; }
  select(cols) { this.cols = String(cols || "").split(",").map((s) => s.trim()).filter(Boolean); return this; }
  _proj(rows) {
    if (!this.cols.length || this.cols.indexOf("*") > -1) return rows;
    return rows.map((r) => { const o = {}; for (const c of this.cols) if (r && c in r) o[c] = r[c]; return o; });
  }
  eq(c, v) { this.ops.push((r) => String(r[c]) === String(v)); return this; }
  neq(c, v) { this.ops.push((r) => String(r[c]) !== String(v)); return this; }
  lt(c, v) { this.ops.push((r) => String(r[c]) < String(v)); return this; }
  in(c, vs) { this.ops.push((r) => vs.map(String).includes(String(r[c]))); return this; }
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
              if (old.sent === true && !row.doc.sent) { row.doc.sent = true; row.doc.sentAt = old.sentAt; delete row.doc.sentErr; }
              if (old.pushed === true && !row.doc.pushed) { row.doc.pushed = true; row.doc.pushedAt = old.pushedAt; delete row.doc.pushErr; }
              if (MAILCFG) {
                for (const k of ['sent', 'sentAt', 'sentErr', 'attempts', 'nextTry', 'noMail', 'mailSkip', 'mailSkipAt']) {
                  if (old[k] === undefined) delete row.doc[k]; else row.doc[k] = old[k];
                }
              }
              if (old.read === true) { row.doc.read = true; if (old.readAt) row.doc.readAt = old.readAt; }
              for (const k of ['seenAt', 'readAt', 'reminders', 'remindAt']) {
                if (row.doc[k] === undefined && old[k] !== undefined) row.doc[k] = old[k];
              }
              for (const k of ['attempts', 'nextTry', 'sentErr', 'pAttempts', 'pNextTry', 'pushErr', 'pushSkip']) {
                if (row.doc[k] === undefined && old[k] !== undefined) row.doc[k] = old[k];
              }
            }
            this.rows[i] = row;
          } else {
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

export const supabase = {
  from(name) {
    if (!PK[name]) throw new Error('unknown table ' + name);
    store[name] = store[name] || [];
    return new Builder(store[name], PK[name], name);
  },
};

// ---- static file serving ---------------------------------------------------
export async function serveFile(rel, type, cacheControl) {
  const fp = resolve(ROOT, rel);
  let st;
  try { st = statSync(fp); } catch { return new Response('not found', { status: 404, headers: H({ 'content-type': 'text/plain' }) }); }
  if (!st.isFile()) return new Response('not found', { status: 404, headers: H({ 'content-type': 'text/plain' }) });
  const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
  const buf = await readFile(fp);
  const res = new Response(buf, { status: 200, headers: H(Object.assign({ 'content-type': type, etag }, cacheControl ? { 'cache-control': cacheControl } : {})) });
  return res;
}

// ---- attachments -----------------------------------------------------------
export function referencedFids() {
  const set = new Set();
  for (const r of store.letters || []) {
    const f = r && r.doc && Array.isArray(r.doc.files) ? r.doc.files : [];
    for (const x of f) if (x && typeof x.fid === 'string') set.add(x.fid);
  }
  return set;
}
export function fileReachable(fid) {
  if (referencedFids().has(fid)) return true;
  try { return Date.now() - statSync(join(UPDIR, fid)).mtimeMs < 30 * 60 * 1000; } catch { return false; }
}
export function sweepUploads(before) {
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
export function uploadStats() {
  const o = { files: 0, bytes: 0 };
  try { for (const f of readdirSync(UPDIR)) { try { o.files++; o.bytes += statSync(join(UPDIR, f)).size; } catch { /* mid-delete */ } } } catch { /* no folder */ }
  return o;
}
export function diskFreeMB() {
  try {
    const f = statfsSync ? statfsSync(ROOT) : null;
    return f ? Math.round(f.bavail * f.bsize / 1048576) : -1;
  } catch { return -1; }
}

// ---- retention -------------------------------------------------------------
const RETAIN_MS = 730 * 864e5;
const ARCDIR = resolve(ROOT, '.archive');
let lastPrune = Number(SSTATE.lastPrune) || 0, prunedTotal = Number(SSTATE.prunedTotal) || 0, pruneBusy = false;
function rowAt(r) {
  const a = Date.parse(r && r.at || '');
  if (Number.isFinite(a) && a > 0) return a;
  const d = r && r.doc ? Number(r.doc.at) : 0;
  return Number.isFinite(d) ? d : 0;
}
export async function pruneOld() {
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

export const BOOT = Date.now();
export function statusData() {
  const live = (store.sessions || []).filter((r) => Date.parse(r.expires_at || '') > Date.now());
  const lastWrite = (() => { try { return statSync(DBFILE).mtimeMs; } catch { return 0; } })();
  return {
    ok: true, product: 'LetterTrack office server', since: BOOT, uptimeMs: Date.now() - BOOT,
    lastWriteAt: lastWrite, dataFile: DBFILE,
    counts: { accounts: (store.users || []).length, letters: (store.letters || []).length,
      audit: (store.audit || []).length, notifications: (store.outbox || []).length,
      syslog: (store.syslog || []).length, liveSessions: live.length, openStreams: streams.size },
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
    email: !!MAILCFG, mail: mailStats(), messenger: !!HOOKCFG, realtime: true, port: PORT,
  };
}
export function statusHtml(d) {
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
    '</div><div class="row"><div><span>Backup copies</span><b class="t">' + hEsc(resolve(ROOT, '.backups', 'auto')) + '</b></div>' +
    '<div><span>Backup mirror</span>' + (d.backup.mirror ? (d.backup.mirrorErr ? '<em class="n">not writable: ' + hEsc(d.backup.mirrorErr) + '</em>' : '<em class="y">' + hEsc(d.backup.mirror) + '</em>') : '<em class="n">none (same disk only)</em>') + '</div>' +
    '<div><span>Retention</span><b>' + d.retention.keepDays + ' days, ' + d.retention.prunedTotal + ' row(s) archived' + (d.retention.archive.files ? ' in ' + d.retention.archive.files + ' file(s)' : '') + '</b></div>' +
    '<div><span>Last retention pass</span><b>' + when(d.retention.lastPruneAt) + '</b></div>' +
    '<div><span>Attachments live in</span><b class="t">' + hEsc(UPDIR) + '</b></div></div>' +
    '<p class="s">Copy the backups, .archive and uploads folders when you move this server to another PC. <a href="/">Open the app</a> &middot; ' +
    '<a href="/status?json=1">JSON</a></p></div></body></html>';
}

// The three libraries the page needs for Excel export, PDF export and the 3D header.
export const VENDOR = { 'xlsx.full.min.js': 'text/javascript; charset=utf-8', 'jspdf.umd.min.js': 'text/javascript; charset=utf-8', 'three.min.js': 'text/javascript; charset=utf-8' };
export const ASSETS = { 'login-lighthouse.jpg': 'image/jpeg', 'dashboard-hero.jpg': 'image/jpeg',
  // Bundled with the app: a fonts request to a third-party host would otherwise sit
  // in the load event for twenty seconds on the office network.
  'manrope-latin.woff2': 'font/woff2', 'noto-sinhala-sinhala.woff2': 'font/woff2' };

// ---- background timers (start once per process) ----------------------------
const g = globalThis;
if (!g.__LT_CORE_STARTED) {
  g.__LT_CORE_STARTED = true;
  for (const sig of ['SIGINT', 'SIGBREAK', 'SIGHUP']) process.on(sig, () => { if (saveT) saveNowSync(); process.exit(0); });
  process.on('exit', () => { if (saveT) { try { clearTimeout(saveT); writeFileSync(DBFILE, JSON.stringify({ savedAt: new Date().toISOString(), tables: store })); } catch {} } });
  const deliverTimer = setInterval(() => { deliver().catch(() => {}); }, 8000);
  if (deliverTimer && typeof deliverTimer.unref === 'function') deliverTimer.unref();
  const firstSweep = setTimeout(() => { try { reminderSweep(); } catch {} }, 15000);
  if (firstSweep && typeof firstSweep.unref === 'function') firstSweep.unref();
  const sweepTimer = setInterval(() => { try { reminderSweep(); } catch {} }, 5 * 60 * 1000);
  if (sweepTimer && typeof sweepTimer.unref === 'function') sweepTimer.unref();
  const runPrune = () => { void pruneOld().catch((e) => console.log('WARNING: retention pass failed: ' + e.message)); };
  const firstPrune = setTimeout(runPrune, 8000);
  if (firstPrune && typeof firstPrune.unref === 'function') firstPrune.unref();
  const pruneTimer = setInterval(runPrune, 3600000);
  if (pruneTimer && typeof pruneTimer.unref === 'function') pruneTimer.unref();
  purgeSessions();
  const purgeTimer = setInterval(purgeSessions, 15 * 60 * 1000);
  if (purgeTimer && typeof purgeTimer.unref === 'function') purgeTimer.unref();
  if (MAILCFG) mailCut();
  console.log('LetterTrack core started. Data file: ' + DBFILE);
  console.log('Attachments: ' + UPDIR + '  ·  health page: http://localhost:' + PORT + '/status');
  console.log(MAILCFG ? 'Email sending is ON via ' + MAILCFG.host + '.' : 'Email sending is OFF.');
  console.log(HOOKCFG ? 'Messenger webhook is ON via ' + safeHost(HOOKCFG.url) + '.' : 'Messenger webhook is OFF.');
}
