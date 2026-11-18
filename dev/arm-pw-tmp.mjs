// One-off production migration: force the 40 issued member accounts (sp/psc/06 … sp/psc/45)
// to set a private password at their first sign-in. Run with the office server stopped.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(process.argv[2] || 'lettertrack-data.json');
const raw = JSON.parse(readFileSync(file, 'utf8'));
const kv = raw.tables.kv;
const row = kv.find((r) => r.key === 'acc');
if (!row || !row.doc) throw new Error('acc doc not found in ' + file);

const target = Object.keys(row.doc).filter((u) => /^sp\/psc\/(0[6-9]|[1-3][0-9]|4[0-5])$/.test(u));
if (target.length !== 40) throw new Error('expected 40 member records, found ' + target.length);

let armed = 0;
for (const u of target) {
  if (row.doc[u].pw_tmp) continue;
  row.doc[u].pw_tmp = true;
  armed++;
}
row.updated_at = new Date().toISOString();

const tmp = file + '.tmp';
writeFileSync(tmp, JSON.stringify(raw));
renameSync(tmp, file);

const after = JSON.parse(readFileSync(file, 'utf8'));
const doc = after.tables.kv.find((r) => r.key === 'acc').doc;
console.log('targets:', target.length, 'newly armed:', armed);
console.log('pw_tmp now true on:', Object.keys(doc).filter((u) => doc[u].pw_tmp).length, 'accounts');
console.log('admin rows touched:', Object.keys(doc).filter((u) => /^admin[1-9]$/.test(u) && doc[u].pw_tmp).length);
console.log('total accounts:', Object.keys(doc).length, '| savedAt:', after.savedAt);
