// Confirms the forced first-login password change is live for an issued member
// account, without printing that account's credential anywhere.
// Reads member-accounts.csv, signs in once against the running office server,
// checks the response flags, then signs the probe session out again.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://localhost:5174/functions/v1/app';
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

function parse(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; continue; }
    if (c === ',' && !q) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

const lines = readFileSync(resolve(root, 'member-accounts.csv'), 'utf8').split(/\r?\n/).filter(Boolean);
const rows = lines.slice(1).map(parse);
// Pick a member whose account is not already in use by a live session today.
const data = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8')).tables;
const busy = new Set(data.sessions.map((s) => s.u));
const row = rows.filter((r) => !busy.has(r[1].toLowerCase()))[0] || rows[0];
const user = row[1].toLowerCase();
const pw = row[3];
console.log('probe account:', user, '| credential length:', pw.length, '(not shown)');

const r = await fetch(BASE + '?action=login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ u: user, pw, dev: 'first-run check' }),
});
const j = await r.json();
console.log('login status:', r.status, '| ok:', !!j.ok, '| mustChange:', j.mustChange, '| error:', j.error || '');

if (j.ok) {
  const s = await fetch(BASE + '?action=snapshot', { headers: { 'x-app-token': j.token } }).then((x) => x.json());
  const mine = (s.acc || {})[user] || {};
  console.log('snapshot you:', s.you, '| own pw_tmp:', mine.pw_tmp, '| own status:', mine.status);
  console.log('sees other pw_tmp flags:', Object.keys(s.acc || {}).filter((k) => k !== user && s.acc[k].pw_tmp).length);
  const hash = (data.users.find((x) => x.u === user) || {}).hash || '';
  console.log('stored hash format after login:', hash.slice(0, 7));
  const o = await fetch(BASE + '?action=logout', { method: 'POST', headers: { 'x-app-token': j.token }, body: '{}' }).then((x) => x.json());
  console.log('probe session closed:', !!o.ok);
}
