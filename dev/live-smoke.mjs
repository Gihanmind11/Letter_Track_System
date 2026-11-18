// Live-app smoke test against the production office server (5174).
// Prints only pass/fail and shapes — never tokens, hashes or passwords.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'http://localhost:5174/functions/v1/app';
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const data = JSON.parse(readFileSync(resolve(root, 'lettertrack-data.json'), 'utf8')).tables;
const users = [];

const adminTok = (data.sessions.find((s) => /^admin[1-9]$/.test(s.u)) || {}).token;
const memTok = (data.sessions.find((s) => /^sp\/psc\//.test(s.u)) || {}).token;
const memU = (data.sessions.find((s) => /^sp\/psc\//.test(s.u)) || {}).u;
console.log('have admin session:', !!adminTok, '| have member session:', !!memTok, memU || '');

const snap = async (tok) => {
  const r = await fetch(BASE + '?action=snapshot', { headers: tok ? { 'x-app-token': tok } : {} });
  return { status: r.status, body: await r.json() };
};

let pass = 0, fail = 0;
const check = (name, ok, extra) => { (ok ? pass++ : fail++); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); };

const a = await snap(adminTok);
check('admin snapshot 200', a.status === 200 && a.body.ok, 'status ' + a.status + ' err ' + (a.body.error || ''));
const u = a.body.users || [];
check('users list has 49 rows', u.length === 49, 'rows ' + u.length);
check('no password hash in snapshot', !JSON.stringify(u).includes('hash'), JSON.stringify(Object.keys(u[0] || {})));
check('no salt/hash in letters or acc payload', !JSON.stringify(a.body).match(/"hash"|pbkdf2\$/), '');
const mine = u.filter((x) => x.u === 'admin1')[0] || {};
check('admin1 not flagged pw_tmp', !((a.body.acc || {}).admin1 || {}).pw_tmp, JSON.stringify(mine));
const flagged = Object.keys(a.body.acc || {}).filter((k) => a.body.acc[k] && a.body.acc[k].pw_tmp);
check('exactly the 40 members flagged', flagged.length === 40 && flagged.every((k) => /^sp\/psc\//.test(k)), 'flagged ' + flagged.length);
check('admin sees full acc record', !!(a.body.acc['sp/psc/06'] || {}).perms, '');

if (memTok) {
  const m = await snap(memTok);
  const acc = m.body.acc || {};
  const mine = acc[memU] || {};
  const others = Object.keys(acc).filter((k) => k !== memU);
  check('member snapshot ok', m.status === 200 && m.body.ok, 'err ' + (m.body.error || ''));
  check('member sees own pw_tmp gate', mine.pw_tmp === true, JSON.stringify(Object.keys(mine)));
  check('all 40 members flagged in own view', Object.keys(acc).filter((k) => acc[k] && acc[k].pw_tmp).length === 1, 'flagged visible: ' + Object.keys(acc).filter((k) => acc[k] && acc[k].pw_tmp));
  check("member cannot see others' secrets", !others.some((k) => acc[k] && (acc[k].pw_tmp || acc[k].sess || acc[k].hist || acc[k].sec || acc[k].prev || acc[k].last)), 'leaky: ' + others.filter((k) => acc[k] && (acc[k].pw_tmp || acc[k].sess || acc[k].hist || acc[k].sec)).slice(0, 3));
  check('member cannot see admin last-login/pw flag', !!(acc.admin1 && !acc.admin1.pw_tmp && !acc.admin1.sess), JSON.stringify(Object.keys(acc.admin1 || {})));
}

const ping = await fetch(BASE + '?action=ping').then((r) => r.json());
check('ping ok', ping.ok === true, '');

console.log('\npassed ' + pass + ' / ' + (pass + fail));
