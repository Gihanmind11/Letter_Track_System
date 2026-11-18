// One-off wording pass on index.html: the officer directory and every place
// that called the letter handler an "admin" now says "staff member", because
// that list holds all accounts (Admin 1-9 and SP/PSC/06-45), not just
// administrators. Display text only - the stored field stays `l.admin`, the
// data-sort key stays "admin", element ids, permissions and account names such
// as "Admin 1" are untouched, so no letter data or filter state is affected.
// Each replacement asserts its own expected count and the script writes the
// file only when every one of them matched.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const FILE = resolve(root, 'index.html');
const BAK = resolve(process.env.TEMP || 'C:/Users/User/AppData/Local/Temp', 'index.html.bak-admin-to-staff');
const src = readFileSync(FILE, 'utf8');
copyFileSync(FILE, BAK);

const E = [
  ['<button class="nav" data-v="Team">Admin team</button>', '<button class="nav" data-v="Team">Staff Members</button>', 1],
  ['<h2>Open letters per admin</h2>', '<h2>Open letters per staff member</h2>', 1],
  ['<th class="sk" data-sk="admin">Admin</th>', '<th class="sk" data-sk="admin">Staff member</th>', 1],
  ['<div class="panel"><h2>Admin team</h2>', '<div class="panel"><h2>Staff Members</h2>', 1],
  ['id="actAll">Show all admins</label>', 'id="actAll">Show all staff members</label>', 1],
  ['<tr><th>Time</th><th>Admin</th><th>Action</th></tr>', '<tr><th>Time</th><th>Staff member</th><th>Action</th></tr>', 1],
  ['<tr><th>Time</th><th>Admin</th><th>System activity</th></tr>', '<tr><th>Time</th><th>Staff member</th><th>System activity</th></tr>', 1],
  ['["load","Admin workload"]', '["load","Staff workload"]', 1],
  ['Team:"Admin team"', 'Team:"Staff Members"', 1],
  ['Team:"පරිපාලක කණ්ඩායම"', 'Team:"නිලධාරීන්"', 1],
  ['"Escalate to all admins · "', '"Escalate to all staff members · "', 1],
  ['<h2>Average days to close, by admin</h2>', '<h2>Average days to close, by staff member</h2>', 1],
  ['<h2>On-time closing rate, by admin</h2>', '<h2>On-time closing rate, by staff member</h2>', 1],
  ['["By admin","Total","Open"]', '["By staff member","Total","Open"]', 1],
  ['"Assigned admin"', '"Assigned staff member"', 3],
  ['"Stage","Admin","Start"', '"Stage","Staff member","Start"', 1],
];

let out = src; const report = [];
for (const [from, to, want] of E) {
  const n = out.split(from).length - 1;
  if (n !== want) { console.log('MISMATCH, nothing written: ' + JSON.stringify(from.slice(0, 60)) + ' found ' + n + ' expected ' + want); process.exit(1); }
  out = out.split(from).join(to);
  report.push(want + 'x  ' + from.slice(0, 58));
}
writeFileSync(FILE, out);
console.log('applied ' + E.length + ' replacements (' + report.reduce((s, r) => s + Number(r.split('x')[0]), 0) + ' strings), backup at ' + BAK);
console.log(report.join('\n'));

// Nothing user-visible should still call the handler an admin. Accounts named
// "Admin N", the Administrator role chip and the login hints are meant to stay.
const keep = /Admin team|per admin\b|by admin<|Assigned admin|"By admin"|Show all admins|Admin workload|>\s*Admin\s*<\/th|Escalate to all admins/;
const lines = out.split('\n');
const left = lines.map((l, i) => (keep.exec(l) || []).length ? (i + 1) + ': ' : '').filter(Boolean);
console.log('leftover visible "admin" wording:', left.length ? left.join(' ') : 'none');
const ids = (out.match(/data-sk="admin"|"admin"|\bl\.admin\b/g) || []).length;
console.log('stored field / sort key still present:', ids, 'occurrences (unchanged)');
