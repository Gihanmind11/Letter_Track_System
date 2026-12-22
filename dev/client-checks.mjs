// LetterTrack client-rule checks.
//
// Two decisions in this app can only be made in a browser, so they used to be verifiable
// only by hand: which copy of a notification wins when the server and the PC disagree, and
// which row is thrown away when the local notification list overflows. Both were silent
// ways to lose a notification, so both blocks are now sliced out of index.html and run
// against a stubbed clock and stubbed globals — the real source text, not a copy of it.
//
// Run alongside the sandbox suite (which needs the server):  node dev/selftest.mjs
// This file needs none:                                       node dev/client-checks.mjs
//
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(resolve(PROJ, 'index.html'), 'utf8');
// Fixtures must be relative to the real clock: the UI's age text uses Date.now(),
// so a fixed timestamp makes these checks fail as the calendar moves on.
const T = Date.now(), DAY = 864e5;

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra === undefined ? '' : '  — ' + JSON.stringify(extra))); }
};

ok('the system entry time field is read-only', /id="nDue"[^>]*readonly/.test(src));
ok('new letters record a server-clock createdAt value', /createdAt:enteredAt/.test(src));
ok('the new-letter save no longer accepts the displayed entry time as due data',
  /var sec=\$\("nSec"\)\.value,ty=\$\("nTy"\)\.value,enteredAt=Date\.now\(\),st=new Date\(\$\("nDt"\)\.value\|\|enteredAt\)\.getTime\(\),due=st\+LATE\*D/.test(src));
function fragment(startAt, endAt, label) {
  const a = src.indexOf(startAt), b = src.indexOf(endAt, a);
  if (a < 0 || b < 0) { console.log('FATAL: could not find the ' + label + ' block in index.html'); process.exit(2); }
  return src.slice(a, b + endAt.length);
}

const RANGE_BLOCK_START = src.indexOf('var MEMBER_RANGES=');
const RANGE_BLOCK_END = src.indexOf('\nfunction $(i)', RANGE_BLOCK_START);
if (RANGE_BLOCK_START < 0 || RANGE_BLOCK_END < 0) { console.log('FATAL: could not find the member section mapping'); process.exit(2); }
const RANGE_BLOCK = src.slice(RANGE_BLOCK_START, RANGE_BLOCK_END);
const memberAssignment = new Function('ADMINS', 'NORECV', 'USERS', 'isAdm',
  RANGE_BLOCK + '\nreturn { memberSection: memberSection, assignableNames: assignableNames, assigneeLabel: assigneeLabel };');
const memberUsers = [];
for (let n = 1; n <= 9; n++) memberUsers.push({ u: 'admin' + n, name: 'Admin ' + n });
for (let n = 1; n <= 45; n++) memberUsers.push({ u: 'sp/psc/' + String(n).padStart(2, '0'), name: 'SP/PSC/' + String(n).padStart(2, '0') });
const memberNames = memberUsers.map((u) => u.name);
const memberMap = memberAssignment(memberNames, { 'Admin 1': 1 }, memberUsers, (u) => /^admin[1-9]\d*$/i.test(u));
const sectionStaff = (section) => memberMap.assignableNames('', section, false).filter((n) => /^SP\/PSC\//i.test(n));
ok('institution assignment shows only SP/PSC/05-19',
  JSON.stringify(sectionStaff('ආයතන')) === JSON.stringify(Array.from({ length: 15 }, (_, i) => 'SP/PSC/' + String(i + 5).padStart(2, '0'))));
ok('exam assignment shows only SP/PSC/31-34',
  JSON.stringify(sectionStaff('විභාග')) === JSON.stringify(['SP/PSC/31', 'SP/PSC/32', 'SP/PSC/33', 'SP/PSC/34']));
ok('accounts assignment shows only SP/PSC/26-27',
  JSON.stringify(sectionStaff('ගිණුම්')) === JSON.stringify(['SP/PSC/26', 'SP/PSC/27']));
ok('only Admin 1-4 remain assignable across every section',
  ['ආයතන', 'විභාග', 'ගිණුම්'].every((s) => {
    const n = memberMap.assignableNames('', s, false);
    return ['Admin 1', 'Admin 2', 'Admin 3', 'Admin 4'].every((x) => n.indexOf(x) > -1)
      && !['Admin 5', 'Admin 6', 'Admin 7', 'Admin 8', 'Admin 9'].some((x) => n.indexOf(x) > -1);
  }));
ok('Admin 1-3 show Executive labels without changing their saved names',
  ['Admin 1', 'Admin 2', 'Admin 3'].every((x) => memberMap.assigneeLabel(x) === x + ' (Executive)')
    && memberMap.assigneeLabel('Admin 4') === 'Admin 4');
ok('the cleanup action is available to Admin 1 and preserves accounts until confirmed',
  /id="memberCleanup"/.test(src) && /Permanently remove every SP\/PSC member account except 05-19, 26-27 and 31-34/.test(src)
    && /action=cleanupmembers/.test(src));

// ---- 1. the snapshot merge: whose outbox copy wins, and what is healed ---------
const MERGE = fragment('  var srvOb=j.outbox||[];', '\n    if(go.length&&Date.now()-ORPHQ>12e4){ORPHQ=Date.now();Q.ob=1;qSave();pushSoon();\n      if(!ORPHLOGGED){ORPHLOGGED=1;slog(go.length+" notification(s) that were only on this PC were uploaded to the server")}}\n  }', 'outbox merge');
const mergeFn = new Function('S', 'Date', 'j', 'outbox', 'Q', 'slog', 'qSave', 'pushSoon',
  'var ORPHQ=S.ORPHQ,ORPHLOGGED=S.ORPHLOGGED;' + MERGE + '; S.ORPHQ=ORPHQ;S.ORPHLOGGED=ORPHLOGGED;return outbox;');
const notice = (id, ageMs, extra) => Object.assign({ id: id, at: T - ageMs, to: 'Admin 1', sub: id, body: 'x', read: false, sent: false }, extra || {});
function merge(local, serverOutbox, at, Qob, S) {
  const calls = { save: 0, push: 0, logs: [] };
  const out = mergeFn(S, { now: () => at }, { outbox: serverOutbox }, local, { ob: Qob },
    (t) => calls.logs.push(t), () => calls.save++, () => calls.push++);
  return { out, calls };
}
console.log('\nclient rules — the snapshot merge\n');
const S1 = { ORPHQ: 0, ORPHLOGGED: 0 };
const m1 = merge([notice('lt-old-45d', 45 * DAY), notice('lt-fresh', 2 * 36e5)], [notice('srv-1', DAY)], T, 0, S1);
ok('a stranded notice older than the old 30-day cut is kept, not thrown away', m1.out.some((o) => o.id === 'lt-old-45d'), m1.out.map((o) => o.id));
ok('the server copy is still there beside it', m1.out.some((o) => o.id === 'srv-1'), m1.out.map((o) => o.id));
ok('the stranded pair is queued for upload once', m1.calls.save === 1 && m1.calls.push === 1, m1.calls);
ok('the officer is told once in the activity log', /2 notification\(s\)/.test(m1.calls.logs.join('|')), m1.calls.logs);
const m2 = merge(m1.out, [notice('srv-1', DAY)], T + 30000, 0, S1);
ok('a second snapshot 30s later does not push again', m2.calls.save === 0 && m2.calls.push === 0, m2.calls);
const m3 = merge(m2.out, [notice('srv-1', DAY)], T + 125000, 0, S1);
ok('after the two-minute throttle the same notice is offered again', m3.calls.save === 1 && m3.calls.push === 1, m3.calls);
ok('and it is not logged a second time', m3.calls.logs.length === 0, m3.calls.logs);
const S4 = { ORPHQ: 0, ORPHLOGGED: 0 };
const m4 = merge([notice('lt-ancient', 800 * DAY)], [], T, 0, S4);
ok('an out-of-retention notice stays on the PC instead of vanishing', m4.out.some((o) => o.id === 'lt-ancient'), m4.out.map((o) => o.id));
ok('but it is not pushed back forever, because the server would refuse it', m4.calls.save === 0 && m4.calls.push === 0, m4.calls);
const S5 = { ORPHQ: 0, ORPHLOGGED: 0 };
const m5 = merge([notice('lt-mine', DAY, { read: true })], [notice('lt-mine', DAY), notice('srv-1', DAY)], T, 1, S5);
ok('a push still in flight keeps this browser’s own copy of its notice',
  m5.out.length === 2 && (m5.out.find((o) => o.id === 'lt-mine') || {}).read === true, m5.out);
ok('and a push still in flight never reaches the orphan re-queue', S5.ORPHQ === 0 && m5.calls.save === 0, { S: S5, calls: m5.calls });

// ---- 2. notify(): who is written a notice, and what the cap may discard --------
// notify() consults alCat for the mute switch, so the real classifier is sliced in and passed to
// it here too. That is deliberate: a second copy of the prefix rules inside notify() is what used
// to let a subject be muted under one name and displayed under another.
console.log('\nclient rules — notify()\n');
const AL_CAT = fragment('function alCat(o){', 'return"system"}', 'alCat');
const cat = new Function(AL_CAT + '; return alCat;')();
const AL_PREF = fragment('function alPref(c){', 'return c=="due"?"overdue":c}', 'preference key map');
const alPref = new Function(AL_PREF + '; return alPref;')();
const NOTIFY = fragment('function notify(to,sub,body,lid){', 'saveOb()}', 'notify');
const notifyFn = new Function('outbox', 'USERS', 'acc', 'me', 'saveOb', 'Date', 'alCat', 'alPref', 'argTo', 'argSub', 'argBody', 'argLid',
  NOTIFY + '\nnotify(argTo,argSub,argBody,argLid);return outbox;');
const USERS = [{ u: 'sp/psc/07', name: 'SP/PSC/07' }, { u: 'admin2', name: 'Admin 2' }];
function send(outbox, prefs, who, sub) {
  const calls = { saved: 0 };
  const acc = (u) => ({ u: u, prefs: prefs || { n: {} } });
  const out = notifyFn(outbox, USERS, acc, () => 'Admin 1', () => calls.saved++, { now: () => T }, cat, alPref,
    who || 'SP/PSC/07', sub || 'New letter assigned: FRAG-1', 'the letter body', 'lid-1');
  return { out, calls };
}
const n1 = send([Object.assign(notice('r1'), { id: 'r1' })], { n: {} });
const made = n1.out[n1.out.length - 1];
ok('a letter assigned to a member writes that member a notification',
  n1.out.length === 2 && made.to === 'SP/PSC/07' && /^New letter assigned/.test(made.sub) && made.lid === 'lid-1', made);
ok('it arrives unread for them and queued for upload',
  made.read === false && made.sent === false && n1.calls.saved === 1, { made, calls: n1.calls });
const n2 = send([Object.assign(notice('r1'), { id: 'r1' })], { n: { assign: false } });
ok('muting assignment popups cannot erase the member’s inbox notification',
  n2.out.length === 2 && n2.calls.saved === 1 && n2.out[1].to === 'SP/PSC/07' && n2.out[1].read === false,
  { len: n2.out.length, calls: n2.calls, made: n2.out[1] });
const n2r = send([], { n: { assign: false } }, 'SP/PSC/07', 'Letter reassigned to you: FRAG-2');
ok('a reassignment also reaches the member when the retired assignment switch is off',
  n2r.out.length === 1 && n2r.out[0].to === 'SP/PSC/07' && n2r.out[0].read === false, n2r.out);
ok('the profile points assignment popup control to Live alerts instead of offering a dead switch',
  src.indexOf('["assign","Letter assigned or reassigned"]') === -1
  && src.indexOf('Letter assignments always appear in Notifications. Use Live alerts below') > -1);
const muteDue = send([], { n: { overdue: false } }, 'SP/PSC/07', 'Letter due soon: FRAG-1');
ok('the warning before a deadline honours the overdue switch, which is the one that exists',
  muteDue.out.length === 0 && muteDue.calls.saved === 0, muteDue.out);
const fakeDue = send([], { n: { due: false } }, 'SP/PSC/07', 'Letter due soon: FRAG-1');
ok('a switch no panel ever offers cannot silence it, so the notice still arrives',
  fakeDue.out.length === 1 && /^Letter due soon/.test(fakeDue.out[0].sub), fakeDue.out);
const n3 = send([], { n: {} }, 'Admin 1');
ok('telling yourself something does not create an unread notification', n3.out[0] && n3.out[0].read === true, n3.out[0]);
const full = []; for (let i = 0; i < 2500; i++) full.push({ id: 'r' + i, at: T - i * 1000, to: 'SP/PSC/01', sub: 'old ' + i, body: 'x', read: i === 3, sent: i === 0 });
const n4 = send(full, { n: {} });
ok('the new notification survives a full list', n4.out[n4.out.length - 1].sub === 'New letter assigned: FRAG-1', n4.out[n4.out.length - 1].sub);
ok('the row shed to make room is one the server already holds', n4.out.length === 2500 && !n4.out.some((o) => o.id === 'r0'), { len: n4.out.length });
ok('no unsent row was thrown away to make room', n4.out.some((o) => o.id === 'r1'), 'r1 must still be present');
const fullAll = []; for (let i = 0; i < 2500; i++) fullAll.push({ id: 'r' + i, at: T - i * 1000, to: 'SP/PSC/01', sub: 'old ' + i, body: 'x', read: false, sent: false });
const n5 = send(fullAll, { n: {} });
ok('an overflowing offline PC keeps the notice it just made and sheds the oldest',
  n5.out.length === 2500 && n5.out[n5.out.length - 1].sub === 'New letter assigned: FRAG-1' && !n5.out.some((o) => o.id === 'r0'), { len: n5.out.length });
ok('the cap sits above the size a snapshot hands an administrator, and the old 200-row shift is gone',
  src.indexOf('outbox.length>2500') > -1 && src.indexOf('outbox.length>200)outbox.shift()') === -1);

// ---- 3. opening the centre acknowledges only the reader's own messages --------
// The sidebar used to render the list without acknowledging it, leaving the badge unchanged
// until every row was clicked separately. These checks run the real grouped read function:
// duplicate stored copies settle together, one upload carries the whole acknowledgement,
// and an administrator looking at Everyone never alters another officer's delivery trail.
console.log('\nclient rules — opening the notification centre\n');
const AL_KEY = fragment('function alKey(o){', 'String((o&&o.body)||"")}', 'notification group key');
const alKey = new Function(AL_KEY + '; return alKey;')();
const NGROUPS = fragment('  function ngroups(list){', '\n    return out}', 'notification grouping');
const groupReal = new Function('gkey', 'isRead', NGROUPS + '; return ngroups;')(alKey, (o) => o.unreadAgain ? false : !!o.read);
const SETREAD = fragment('  function setRead(g,unread){', 'g.unread=!!unread;g.unreadAgain=unread?n:0}', 'group read state');
const IN_INBOX = fragment('function inInbox(g){', 'return !g.doneAt&&!g.archivedAt&&!(g.snoozeUntil>Date.now())}', 'active-work predicate');
const inInboxReal = new Function('Date', IN_INBOX + ';return inInbox;')({ now: () => T });
const READOWN = fragment('  function readOwn(){', '\n  }', 'read-own acknowledgement');
const readOwnFn = new Function('outbox', 'noticeRows', 'me', 'ngroups', 'setRead', 'saveGroups', 'rdMark', 'NS', 'nsave', 'saveOb', 'esTitle', '$', 'myUnread', 'alBar', 'alRefresh', 'S',
  'var NMSG=S.NMSG,NUNDO=S.NUNDO;' + READOWN + '\nreadOwn();S.NMSG=NMSG;S.NUNDO=NUNDO;return myUnread();');
function acknowledge(rows, chip) {
  const calls = { marked: [], saved: 0, filterSaved: 0, title: 0, bar: 0, refresh: 0 };
  const NS = { c: chip || 'all', p: 3 }, S = { NMSG: 'existing message', NUNDO: [] }, bd = { textContent: '9' };
  const unread = () => groupReal(rows.filter((o) => o && o.to === 'Member 1')).filter((g) => g.unread).length;
  const setRead = new Function('Date', 'rdMark', SETREAD + ';return setRead;')({ now: () => T }, (k) => calls.marked.push(k));
  const left = readOwnFn(rows, () => rows, () => 'Member 1', groupReal, setRead, () => calls.saved++, (k) => calls.marked.push(k), NS,
    () => calls.filterSaved++, () => calls.saved++, () => calls.title++, (id) => id === 'nCnt' ? bd : null,
    unread, () => calls.bar++, () => calls.refresh++, S);
  return { rows, calls, NS, S, bd, left };
}
const own1 = notice('own-1', DAY, { to: 'Member 1', sub: 'New letter assigned: OWN', body: 'same' });
const ownTwin = notice('own-twin', DAY - 1000, { to: 'Member 1', sub: 'New letter assigned: OWN', body: 'same' });
const own2 = notice('own-2', 2 * DAY, { to: 'Member 1', sub: 'Security alert: own', body: 'other' });
const already = notice('already', DAY, { to: 'Member 1', sub: 'Already read', body: 'done', read: true });
const other = notice('other', DAY, { to: 'Member 2', sub: 'New letter assigned: OTHER', body: 'not mine' });
const ack = acknowledge([own1, ownTwin, own2, already, other], 'unread');
ok('opening Notifications clears every unread group addressed to the signed-in officer',
  ack.left === 0 && ack.bd.textContent === '' && [own1, ownTwin, own2].every((o) => o.read === true), ack);
ok('duplicate copies are acknowledged together and uploaded in one save',
  ack.calls.marked.length === 2 && ack.calls.saved === 1 && ack.calls.title === 1, ack.calls);
ok('opening Everyone never marks another officer’s notification read',
  other.read === false, other);
ok('an Unread chip returns to All instead of opening onto an empty acknowledged list',
  ack.NS.c === 'all' && ack.NS.p === 1 && ack.calls.filterSaved === 1, ack.NS);
const quietAck = acknowledge([notice('read', DAY, { to: 'Member 1', read: true })]);
ok('opening an already-read inbox writes nothing and preserves its status message',
  quietAck.calls.saved === 0 && quietAck.calls.marked.length === 0 && quietAck.S.NMSG === 'existing message', quietAck);
ok('the sidebar route performs the acknowledgement before drawing Notifications',
  src.indexOf('if(v=="Notes"&&NC&&NC.readOwn)NC.readOwn();') > -1);
ok('opening the centre leaves an Undo trail for exactly the groups it acknowledged',
  ack.S.NUNDO.length === 2 && ack.S.NUNDO.every((k) => typeof k === 'string'), ack.S.NUNDO);

const STATEGROUP = fragment('  function stateGroup(g,op){', 'else{var ng=ngroups(g.rows)[0];["doneAt","archivedAt","snoozeUntil","pinnedAt"].forEach(function(k){g[k]=ng[k]})}}', 'notification triage state');
const stateRow = notice('state-1', DAY, { to: 'Member 1', read: true, readAt: T - 5000 });
const stateGroupReal = (() => {
  const setRead = new Function('Date', 'rdMark', SETREAD + ';return setRead;')({ now: () => T }, () => {});
  return new Function('Date', 'ngroups', 'setRead', STATEGROUP + ';return stateGroup;')({ now: () => T }, groupReal, setRead);
})();
const stateG = groupReal([stateRow])[0];
stateGroupReal(stateG, 'unread');
ok('Mark unread never rolls back the stored read flag or the server-owned readAt evidence',
  stateRow.read === true && stateRow.readAt === T - 5000 && stateRow.unreadAgain === T && groupReal([stateRow])[0].unread, stateRow);
stateGroupReal(stateG, 'read');
ok('reading an unread-again item clears only its new unread marker',
  stateRow.read === true && stateRow.readAt === T - 5000 && stateRow.unreadAgain === undefined && !groupReal([stateRow])[0].unread, stateRow);
stateGroupReal(stateG, 'done');
ok('Done is separate from Read and removes the item from active work',
  stateRow.doneAt === T && stateRow.read === true && !inInboxReal(stateG), stateRow);
stateGroupReal(stateG, 'undone');
stateGroupReal(stateG, 'pin');
stateGroupReal(stateG, 'snooze');
ok('Reopen, Pin and Snooze change triage only, not the delivery evidence',
  stateRow.doneAt === undefined && stateRow.pinnedAt === T && stateRow.snoozeUntil === T + 36e5
  && stateRow.readAt === T - 5000 && !inInboxReal(stateG), stateRow);
stateGroupReal(stateG, 'unsnooze');
stateGroupReal(stateG, 'archive');
ok('Archive is reversible in the state model and expired snoozes return to Inbox',
  stateRow.snoozeUntil === undefined && stateRow.archivedAt === T && !inInboxReal(stateG), stateRow);
stateGroupReal(stateG, 'unarchive');
stateGroupReal(stateG, 'unpin');
ok('Unarchive and Unpin restore an ordinary active message',
  stateRow.archivedAt === undefined && stateRow.pinnedAt === undefined && inInboxReal(stateG), stateRow);

// ---- 4. the two families in the notification centre ----------------------------
// The chips used to be one flat row of eight, which buried about twenty letter updates under
// three hundred security and account notices. They are now grouped as "Formal letter updates"
// and "Security alerts", and a family is a legal filter value in its own right — which is also
// how the first version broke: the family key "security" collided with the category of the same
// name, so the Security chip counted the whole family (119) while Accounts beside it said 50.
// These checks run the real builder and the real filter text out of index.html, so that class of
// mistake cannot come back quietly. They also hold the newer rule: a chip's number is counted over
// every OTHER filter, never its own, so whatever a chip shows is what clicking it will list — and
// the delivery dimension is ignored on the Mine scope, where its chips are hidden and nobody could
// work out why the list was empty.
const FAM_SRC = fragment('var FAM={', 'Security alerts"};', 'FAM/FAMLAB');
const PASSG = fragment('function passG(g,useCat,useDlv,useTo){',
  '.toLowerCase().indexOf(q)<0)return false;\n    return true}', 'group filter');
const CHIPS = fragment('var catBase=all.filter', 'chip("system","System")+"</div>"', 'chip builder');
const fams = new Function(FAM_SRC + '; return {FAM:FAM,FAMLAB:FAMLAB};')();
// "due" is the category the next-level pass added: sweep() now warns before the deadline instead of
// only after it. A new chip is only honest if it sits inside a family, is named, and is reachable.
const CATS = ['assign', 'approval', 'due', 'overdue', 'security', 'account', 'system'];
const catNames = new Function(fragment('function alCatName(c){return{', 'system:"Everything else"}[c]||c}', 'alCatName')
  + '; return alCatName;')();
ok('no family key is also a category key', CATS.every((c) => fams.FAM[c] === undefined), Object.keys(fams.FAM));
ok('every category belongs to exactly one family',
  CATS.every((c) => Object.values(fams.FAM).filter((f) => f.indexOf(c) >= 0).length === 1));
ok('every category has a name an officer can read', CATS.every((c) => catNames(c) !== c && /[A-Za-z ]{3,}/.test(catNames(c))),
  CATS.map((c) => c + '=' + catNames(c)));
ok('Due soon is in the letters family and has its own chip',
  fams.FAM.famLetters.indexOf('due') >= 0 && src.indexOf('chip("due","Due soon")') > -1);
// The real filter, driven the way the page drives it: passG(g, useCategory, useDelivery).
const passFactory = new Function('NS', 'ncat', 'FAM', 'scope', 'inInbox', PASSG + '\nreturn passG;');
const passWith = (NSobj, sc) => passFactory(NSobj, cat, fams.FAM, () => sc, inInboxReal);
const NSof = (c, d, t) => ({ c: c || 'all', d: d || 'all', l: '', q: '', t: t || '', w: 'inbox', from: '', to: '', sort: 'smart' });
const grp = (sub, extra) => Object.assign({ rep: { to: 'Admin 4', sub: sub, body: 'x' }, unread: true, at: T, seenAt: 0 }, extra || {});
ok('a family filter keeps its own categories and refuses the rest',
  passWith(NSof('famLetters'), 'all')(grp('Overdue: A'), true, true)
  && !passWith(NSof('famLetters'), 'all')(grp('Security alert: a'), true, true));
ok('a child chip stays narrow inside its family',
  passWith(NSof('security'), 'all')(grp('Security alert: a'), true, true)
  && !passWith(NSof('security'), 'all')(grp('Your password was reset'), true, true));
ok('All and Unread still mean what they meant before the split',
  passWith(NSof('all'), 'all')(grp('Security alert: a'), true, true)
  && passWith(NSof('all'), 'all')(grp('New letter assigned: A'), true, true));
ok('an unread notice is filtered by delivery only while those chips are on screen',
  passWith(NSof('all', 'undel'), 'all')(grp('Overdue: A'), true, true)
  && !passWith(NSof('all', 'undel'), 'all')(grp('Overdue: B', { seenAt: T - 1000 }), true, true)
  && passWith(NSof('all', 'undel'), 'mine')(grp('Overdue: B', { seenAt: T - 1000 }), true, true),
  'on the Mine scope the delivery row is hidden, so NS.d must not filter anything');
// A chip number is now a promise about clicking it, so it is counted over every OTHER dimension.
const chipNums = (groups, NSobj, sc) => {
  const o = {};
  const html = new Function('all', 'NS', 'ncat', 'passG',
    AL_CAT + FAM_SRC + 'var chips={};' + CHIPS + ';return chips.innerHTML;')(groups, NSobj, cat, passWith(NSobj, sc));
  // One number per button rather than one regex: the family chip carries a title attribute, so a
  // pattern that expects "<i>" straight after data-nc skips exactly the chips that matter most.
  html.split('<button').forEach((b) => {
    const k = /data-nc="([^"]+)"/.exec(b), n = /<i>(\d+)<\/i>/.exec(b);
    if (k) o[k[1]] = n ? +n[1] : 0;
  });
  return o;
};
const THREE = [grp('Overdue: A'), grp('Overdue: B', { seenAt: T - 1000 }), grp('Security alert: a')];
const withBoth = chipNums(THREE, NSof('overdue', 'undel'), 'all');
ok('every chip counts what clicking it would actually show',
  withBoth.all === 2 && withBoth.overdue === 1 && withBoth.famLetters === 1 && withBoth.famSecurity === 1, withBoth);
ok('a selected category does not blind the All chip to the rest of the filtered log',
  withBoth.all === THREE.filter((g) => passWith(NSof('all', 'undel'), 'all')(g, false, true)).length, withBoth);
const open = chipNums(THREE, NSof('all', 'all'), 'all');
ok('with nothing selected a family chip is still the sum of its children',
  open.all === 3 && open.famLetters === open.overdue + open.assign + open.approval
  && open.famSecurity === open.security && open.security === 1, open);
ok('the list itself obeys both chip rows at once',
  THREE.filter((g) => passWith(NSof('overdue', 'undel'), 'all')(g, true, true)).length === 1);
ok('the old flat chip table is gone and rows use the alert layer names',
  src.indexOf('var CATS=[["all","All"]') === -1 && src.indexOf('catName(ncat(o))') === -1
  && src.indexOf('alCatName(ncat(o))') > -1);
const dateOnly = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const rangeNS = Object.assign(NSof('all'), { from: dateOnly(T - 2 * DAY), to: dateOnly(T - 2 * DAY) });
ok('the date range includes the whole selected day and excludes its neighbours',
  passWith(rangeNS, 'mine')(grp('Overdue: RANGE', { at: T - 2 * DAY }), true, true)
  && !passWith(rangeNS, 'mine')(grp('Overdue: EARLIER', { at: T - 3 * DAY }), true, true)
  && !passWith(rangeNS, 'mine')(grp('Overdue: LATER', { at: T }), true, true));
const doneNS = Object.assign(NSof('all'), { w: 'done' });
ok('workflow filters never use read state as a substitute for Done',
  passWith(doneNS, 'mine')(grp('Overdue: DONE', { unread: false, doneAt: T }), true, true)
  && !passWith(doneNS, 'mine')(grp('Overdue: READ ONLY', { unread: false }), true, true)
  && passWith(NSof('all'), 'mine')(grp('Overdue: READ PENDING', { unread: false }), true, true));
const NFILTER = fragment('function nfilter(gs){', 'return b.at-a.at})}', 'notification sorting');
const sortWith = (mode, groups) => {
  const ns = Object.assign(NSof('all'), { sort: mode });
  return new Function('NS', 'passG', 'npri', 'ncat', 'alCatName', NFILTER + ';return nfilter;')
    (ns, () => true, (o) => o.pri || 'normal', cat, catNames)(groups);
};
const sortA = grp('Overdue: OLD', { at: T - 3 * DAY, pinnedAt: T });
const sortB = grp('Security alert: NEW', { at: T, rep: { to: 'Zed', sub: 'Security alert: NEW', body: 'x' } });
const sortC = grp('New letter assigned: MID', { at: T - DAY, rep: { to: 'Ann', sub: 'New letter assigned: MID', body: 'x' } });
ok('smart sorting keeps pinned work first, and newest/oldest are real alternatives',
  sortWith('smart', [sortB, sortC, sortA])[0] === sortA
  && sortWith('new', [sortA, sortC, sortB]).filter((g) => !g.pinnedAt).map((g) => g.at).join(',') === [T, T - DAY].join(',')
  && sortWith('old', [sortB, sortA, sortC]).filter((g) => !g.pinnedAt)[0] === sortC);
ok('recipient and category sorting are available instead of one fixed unread ordering',
  sortWith('recipient', [sortB, sortC]).filter((g) => !g.pinnedAt)[0] === sortC
  && src.indexOf('<option value="category">Category</option>') > -1);

// ---- 5. the who-has-not-read rollup ------------------------------------------
// Admin 1 could already see a delivery label on every row, but only by scrolling everybody's log:
// 474 notices sat behind 57 people who had not read something. The rollup answers that question in
// one screenful, and it inherits two rules the earlier work established - a control's number is
// counted over every OTHER dimension (so picking a name never makes a chip lie), and a filter is
// ignored while the control offering it is hidden (so a name left in lt_nsc cannot empty a member's
// own inbox, exactly like the delivery row). The third rule here is the one the user chose on
// purpose: read stays the officer's own statement, so this panel is allowed only to report.
const ROLL = fragment('function rollRows(base){var p={};', '||(b.newest-a.newest)||0})}', 'rollup counter');
const AGE = fragment('function ageTxt(ms){', '+" hr"}', 'age wording');
const ROLLUI = fragment('function drawRoll(all){var e=$("nRoll")', "+'</div>'}", 'rollup panel');
const rollRows = new Function('passG', ROLL + '; return rollRows;')(passWith(NSof('all'), 'all'));
const ageTxt = new Function(AGE + '; return ageTxt;')();
const A4 = grp('Overdue: A');                                    // Admin 4, never delivered
const M15a = grp('Approval needed: B', { rep: { to: 'Member 15', sub: 'Approval needed: B', body: 'x' },
  seenAt: T - 2 * DAY, at: T - 2 * DAY, reminders: 2 });         // delivered, unread, repeated
const M15b = grp('Security alert: c', { rep: { to: 'Member 15', sub: 'Security alert: c', body: 'x' },
  unread: false });                                              // already read
const FOUR = [A4, M15a, M15b];
ok('the rollup folds a person\'s groups into one line with the right parts',
  (() => { const r = rollRows(FOUR);
    const m = r.filter((x) => x.to === 'Member 15')[0], a = r.filter((x) => x.to === 'Admin 4')[0];
    return r.length === 2 && m.unread === 1 && m.total === 2 && m.wait === 1 && m.undel === 0
      && m.reps === 1 && a.unread === 1 && a.undel === 1 && a.wait === 0; })(), rollRows(FOUR));
ok('waiting plus not-delivered always equals the unread count it reports',
  rollRows(FOUR).every((r) => r.wait + r.undel === r.unread));
ok('the most neglected person is listed first, and a full inbox before an empty one',
  (() => { const late = grp('Overdue: L', { rep: { to: 'Zed', sub: 'Overdue: L', body: 'x' }, at: T - 9 * DAY });
    const soon = grp('Overdue: S', { rep: { to: 'Ann', sub: 'Overdue: S', body: 'x' }, at: T - 1 * DAY });
    const two = grp('Overdue: T', { rep: { to: 'Bob', sub: 'Overdue: T', body: 'x' }, at: T - 3 * DAY });
    const twoB = grp('Approval needed: U', { rep: { to: 'Bob', sub: 'Approval needed: U', body: 'x' }, at: T - 4 * DAY });
    return rollRows([soon, late, two, twoB, M15b]).slice(0, 3).map((r) => r.to).join(',') === 'Bob,Zed,Ann'; })(),
  rollRows([grp('x'), A4]).map((r) => r.to));
ok('age wording never invents a day that has not passed',
  ageTxt(0) === 'now' && ageTxt(5 * 36e5) === '5 hr' && ageTxt(2 * DAY) === '2 days' && ageTxt(DAY) === '1 day');
// The rollup is a filter, so it must obey the cross-count rule like every other control.
const picked = chipNums(FOUR, NSof('all', 'all', 'Member 15'), 'all');
ok('a chip number respects the person picked in the rollup',
  picked.all === 2 && picked.famSecurity === 1 && picked.overdue === 0, picked);
ok('the rollup itself still shows everybody once a name is picked',
  rollRows(FOUR.filter((g) => passWith(NSof('all', 'all', 'Member 15'), 'all')(g, true, true, false))).length === 2);
ok('a picked name filters the list, and stops filtering when the panel is hidden',
  passWith(NSof('all', 'all', 'Member 15'), 'all')(M15a, true, true, true)
  && !passWith(NSof('all', 'all', 'Member 15'), 'all')(A4, true, true, true)
  && passWith(NSof('all', 'all', 'Member 15'), 'mine')(A4, true, true, true),
  'on the Mine scope the rollup is hidden, so a stale NS.t must not empty the list');
ok('the panel is read-only: it never marks, saves or sends anything',
  ROLLUI.indexOf('.read=true') === -1 && ROLLUI.indexOf('rdMark') === -1
  && ROLLUI.indexOf('NC.mark') === -1 && ROLLUI.indexOf('saveOb') === -1
  && ROLLUI.indexOf('qSave') === -1 && ROLLUI.indexOf('data-nread') === -1
  && !/[=(]\s*o\.read\s*=[^=]/.test(ROLLUI), ROLLUI.slice(0, 60));
ok('a person is chosen by row index, never by putting a name inside an attribute',
  ROLLUI.indexOf("data-nto=\"'+i+'\"") > -1 && src.indexOf('LASTROLL[+b.getAttribute("data-nto")]') > -1);
ok('the rollup is in the page markup and both audiences are wired to it',
  src.indexOf('id="nRoll"') > -1 && src.indexOf('if(scope()=="all"&&can("users")){drawRollPeople(all);return}') > -1);
// The panel used to be office-only and simply hidden elsewhere. It is now two views in one place,
// so the safety rule moved: the lines that name other people must stay behind that gate.
const MINE = src.slice(src.indexOf('function drawRoll(all){'), src.indexOf('function drawRollPeople('));
ok('counting other people by name only happens behind the office-scope gate',
  MINE.indexOf('rollRows(') === -1 && src.indexOf('LASTROLL=rollRows(') > src.indexOf('function drawRollPeople('),
  MINE.slice(0, 80));

// ---- 6. every notice the system can write is filed on purpose ------------------
// Studying the whole notification surface found three quiet ways to lose information: notify() had
// its own copy of the prefix rules, alCat declared branches nothing emitted ("Letter returned",
// "Reassigned" - a dead prefix is a chip that can never be clicked), and the four lifecycle actions
// (reassign away, return, close/reopen, delete) informed nobody at all. Rather than trust a comment
// that the rules agree, this pass walks the real emit calls in index.html and handler.mjs, and asks
// of every one of them: does the subject it writes land in a declared category, or does it fall
// through to "Everything else" by accident? A new notify() that nobody classified fails here.
const hsrc = readFileSync(resolve(PROJ, 'functions/handler.mjs'), 'utf8');
const emit = (text, names, subAt) => {
  const sites = [];
  const re = new RegExp('(^|[^.\\w$])(' + names.join('|') + ')\\s*\\(', 'g');
  let m;
  while ((m = re.exec(text))) {
    const fn = m[2], at = m.index + m[0].indexOf(fn);
    if (/function\s$/.test(text.slice(Math.max(0, at - 10), at))) continue;          // the definition itself
    const before = text.slice(0, at);
    if (/^\s*(\/\/|\*|#)/.test(before.split('\n').pop())) continue;                    // prose about notify()
    const a = splitArgs(text, m.index + m[0].length - 1);
    if (a.length <= subAt || !a[subAt].trim()) continue;
    sites.push({ fn: fn, sub: a[subAt], line: before.split('\n').length });
  }
  return sites;
};
// Top-level argument split: quote- and bracket-aware, because the subject of a notice is usually
// built by concatenation and a naive comma split cuts it in half.
function splitArgs(text, open) {
  const out = [];
  let i = open + 1, d = 0, cur = '', q = null;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { cur += c; if (c === '\\') { cur += text[++i]; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
    if (c === '(' || c === '[' || c === '{') { d++; cur += c; continue; }
    if (c === ')' || c === ']' || c === '}') { if (c === ')' && d === 0) { out.push(cur); return out; } d--; cur += c; continue; }
    if (c === ',' && d === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  return out;
}
// What each call site is allowed to write. lnote() appends ": "+ref itself, so its second argument
// is a bare title; notify() and appendOutbox() get the subject prefix straight from the call.
const REG = [
  ['index.html', 'notify', 'Overdue: '],
  ['index.html', 'notify', 'Letter due soon: '],
  ['index.html', 'notify', 'New letter assigned: '],
  ['index.html', 'notify', 'Letter reassigned to you: '],
  ['index.html', 'notify', 'Approved: '],
  ['index.html', 'notify', 'Rejected: '],
  ['index.html', 'notify', 'Approval needed: '],
  ['index.html', 'notify', 'Security alert: '],
  ['index.html', 'lnote', 'Status changed'],
  ['index.html', 'lnote', 'Letter closed'],
  ['index.html', 'lnote', 'Letter reopened'],
  ['index.html', 'lnote', 'Letter reassigned from you'],
  ['index.html', 'lnote', 'Letter returned'],
  ['index.html', 'lnote', 'Letter withdrawn'],
  ['handler.mjs', 'appendOutbox', 'Security alert: 3 failed sign-in attempts on your account'],
  ['handler.mjs', 'appendOutbox', 'Security alert: Your password was reset by '],
  ['handler.mjs', 'appendOutbox', 'Security alert: Your account was '],
  ['handler.mjs', 'appendOutbox', 'Your LetterTrack account is ready'],
  ['handler.mjs', 'appendOutbox', 'Your role was changed by '],
  ['handler.mjs', 'appendOutbox', 'Your account name was corrected'],
  ['handler.mjs', 'appendOutbox', 'Your alert settings were changed by '],
];
const SITES = emit(src, ['notify', 'lnote'], 1).concat(emit(hsrc, ['appendOutbox'], 2));
// The subject a site can write. A call argument is often built with a ternary or a concatenation,
// so only literals shaped like a subject prefix count: they start with a capital and are either
// colon-ended ("Approved: ") or multi-word ("Security alert: Your account was "). That drops the
// operands sitting in the same argument ("Closed", "Active", " by ") without dropping a real branch.
function prefixesOf(r) {
  const lits = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(r.sub))) lits.push(m[1]);
  return lits.filter((l) => /^[A-Z]/.test(l) && (/:$/.test(l.trim()) || /\s\S/.test(l)))
    .map((l) => (r.fn === 'lnote' ? l + ': ' : l));
}
console.log('\nnext level — every emitted subject is classified on purpose\n');
const unclassified = SITES.reduce((a, r) => a.concat(prefixesOf(r)
  .filter((p) => cat({ sub: p + 'ACC-1' }) === 'system')
  .map((p) => r.fn + ' at line ' + r.line + ': ' + JSON.stringify(p))), []);
ok('no notice the app can write falls through to "Everything else"',
  SITES.length >= 15 && unclassified.length === 0, unclassified.length ? unclassified : { sites: SITES.length });
const unknown = SITES.filter((r) => prefixesOf(r).length && !prefixesOf(r).some((p) => REG.some(([, n, lit]) =>
  n === r.fn && (r.fn === 'lnote' ? lit + ': ' : lit) === p)));
ok('every emit site in the sources is registered here', unknown.length === 0,
  unknown.map((r) => r.fn + ' line ' + r.line + ' ' + JSON.stringify(prefixesOf(r))));
const bare = SITES.filter((r) => !prefixesOf(r).length);
ok('the only emitter with no literal prefix is lnote() itself, so no notice escapes the registry',
  bare.length === 1 && bare[0].fn === 'notify' && NOTIFY.length > 0 && src.indexOf('function lnote(') > -1,
  bare.map((r) => r.fn + ' line ' + r.line + ' ' + r.sub.trim().slice(0, 50)));
const missing = REG.filter(([, n, lit]) => !SITES.some((r) => r.fn === n && r.sub.indexOf(lit) >= 0));
ok('every subject registered here is still written by some call', missing.length === 0,
  missing.map((r) => r[2]));
const byCat = {};
REG.forEach(([, n, lit]) => { const c = cat({ sub: (n === 'lnote' ? lit + ': ' : lit) + 'ACC-1' }); (byCat[c] = byCat[c] || []).push(lit); });
ok('registered subjects never arrive under the catch-all',
  REG.every(([, n, lit]) => cat({ sub: (n === 'lnote' ? lit + ': ' : lit) + 'ACC-1' }) !== 'system'),
  REG.filter(([, n, lit]) => cat({ sub: (n === 'lnote' ? lit + ': ' : lit) + 'ACC-1' }) === 'system').map((r) => r[2]));
ok('every alCat branch has something that actually writes it',
  CATS.filter((c) => c !== 'system').every((c) => byCat[c] && byCat[c].length),
  CATS.map((c) => c + ':' + ((byCat[c] || []).length)));
ok('and "Everything else" is the last resort, not a filing cabinet',
  (byCat.system || []).length === 0, byCat.system);
const ORDER = new Function('K', fragment('K={overdue:', 'account:5,system:6}', 'action-list order')
  .replace(/^K=/, 'return '))();
ok('the Waiting-for-you list ranks every category, so a due-soon notice cannot sort last',
  CATS.every((c) => typeof ORDER[c] === 'number'), ORDER);
ok('notify() asks alCat instead of keeping its own prefix rules',
  NOTIFY.indexOf('alCat({sub:sub})') > -1 && /if\(nk=="account"\|\|nk=="system"\)nk=""/.test(NOTIFY),
  'a notice with no switch of its own must always arrive');
ok('the lifecycle speaks: close, reopen, return, reassign-away and delete each have an emitter',
  ['Letter closed', 'Letter reopened', 'Letter returned', 'Letter reassigned from you', 'Letter withdrawn']
    .every((t) => src.indexOf('lnote(') > -1 && src.indexOf('"' + t + '"') > -1));
ok('a letter due inside the window warns before the deadline instead of only after it',
  src.indexOf('DUEIN=2') > -1 && src.indexOf('dueOf(l)-n<=DUEIN*D') > -1 && src.indexOf('l.nDue') > -1);
ok('the new category only borrows the switch that is actually stored, never a key of its own',
  alPref('due') === 'overdue' && ['assign', 'approval', 'overdue', 'security', 'account', 'system']
    .every((c) => alPref(c) === c), CATS.map((c) => c + '->' + alPref(c)));
ok('both places that read a stored switch go through that map',
  NOTIFY.indexOf('prefs.n[alPref(nk)]') > -1 && src.indexOf('c.cats[alPref(cat)]') > -1);
ok('and the panels admit it, so nobody hunts for a Due soon tickbox that is not there',
  src.split('(due-soon warnings included)').length === 3
  && src.indexOf('["overdue","Overdue and due-soon letters"]') > -1,
  { rows: src.split('(due-soon warnings included)').length - 1 });

// ---- 7. sweep(), which is what actually writes those two notices ---------------
// The registry above proves the prefix is classified; it cannot prove the deadline maths. sweep()
// runs on a browser timer against the letters that PC holds, so both halves matter: warn once
// inside the window, never twice for the same deadline, and never at all before the window opens.
// The overdue half is the bug found on 2026-11-05 (a letter was born overdue because the New Letter
// form defaulted the due date to the received date), so the fallback in dueOf() is tested here too.
const DUE_OF = fragment('function dueOf(l){', 'return l.due||l.start+LATE*D}', 'dueOf');
const IS_OPEN = fragment('function isOpen(l){', 'return l.status!="Closed"}', 'isOpen');
const SWEEP = fragment('function sweep(){var n=Date.now(),chd=[];data.forEach',
  'else if(l.nDue){l.nDue=0;chd.push(l)}});if(chd.length)save(chd)}', 'sweep');
const dueOfReal = new Function('LATE', 'D', DUE_OF + '\nreturn dueOf;')(3, DAY);
const openReal = new Function(IS_OPEN + '\nreturn isOpen;')();
const sweepFn = new Function('data', 'dueOf', 'isOpen', 'notify', 'save', 'fd', 'Date', 'DUEIN', 'D',
  SWEEP + '\nsweep();');
function runSweep(letters) {
  const sent = [], saved = [];
  sweepFn(letters, dueOfReal, openReal,
    (to, sub, body, lid) => sent.push({ to: to, sub: sub, body: body, lid: lid }),
    (rows) => saved.push(rows.map((r) => r.id)),
    (ms) => 'day' + Math.round((ms - T) / DAY), { now: () => T }, 2, DAY);
  return { sent: sent, saved: saved, letters: letters };
}
const letter = (o) => Object.assign({ id: 'lx1', ref: 'ACC-IN-2026-0007', subject: 'Grant of land',
  admin: 'SP/PSC/07', status: 'Open', start: T - 4 * DAY, due: T + DAY }, o || {});
console.log('\nnext level — sweep() writes the deadline notices\n');
const soon = runSweep([letter()]);
ok('a letter due tomorrow warns the officer holding it before the deadline',
  soon.sent.length === 1 && /^Letter due soon: ACC-IN-2026-0007$/.test(soon.sent[0].sub)
  && soon.sent[0].to === 'SP/PSC/07' && soon.sent[0].lid === 'lx1', soon.sent);
ok('it says how much is left instead of a bare date',
  /is due day1 - 1 day left\./.test(soon.sent[0].body), soon.sent[0].body);
ok('and it is marked so the same deadline is never announced twice',
  soon.letters[0].nDue === 1 && runSweep(soon.letters).sent.length === 0, soon.letters[0]);
const edge = runSweep([letter({ due: T + 2 * DAY })]);
ok('the last day of the window still counts as due soon',
  edge.sent.length === 1 && /2 days left/.test(edge.sent[0].body), edge.sent);
const far = runSweep([letter({ due: T + 21 * DAY })]);
ok('a letter with three weeks left is left alone', far.sent.length === 0 && far.letters[0].nDue === undefined, far.sent);
const fresh = runSweep([letter({ due: 0, start: T })]);
ok('a letter with no due date of its own is not born overdue today',
  fresh.sent.length === 0 && dueOfReal(fresh.letters[0]) === T + 3 * DAY, { sent: fresh.sent, due: dueOfReal(fresh.letters[0]) - T });
const late = runSweep([letter({ due: T - 2 * DAY })]);
ok('past the deadline it says Overdue, and only that',
  late.sent.length === 1 && /^Overdue: /.test(late.sent[0].sub) && /passed its due date/.test(late.sent[0].body), late.sent);
const shut = runSweep([letter({ due: T - 2 * DAY, status: 'Closed' })]);
ok('a closed letter is not chased', shut.sent.length === 0, shut.sent);
const moved = runSweep([{ id: 'lx2', ref: 'ACC-IN-2026-0008', subject: 'X', admin: 'SP/PSC/07',
  status: 'Open', start: T - 4 * DAY, due: T + 30 * DAY, nDue: 1 }]);
ok('a new deadline re-arms the warning instead of silencing the letter forever',
  moved.sent.length === 0 && moved.letters[0].nDue === 0 && moved.saved.length === 1,
  { sent: moved.sent, nDue: moved.letters[0].nDue, saved: moved.saved });
ok('the notice the deadline writes is filed where the Due soon chip can find it',
  cat({ sub: soon.sent[0].sub }) === 'due' && cat({ sub: late.sent[0].sub }) === 'overdue',
  { soon: cat({ sub: soon.sent[0].sub }), late: cat({ sub: late.sent[0].sub }) });

// ---- 8. the Waiting-for-you list an officer actually sees ----------------------
// Live on Mine the queue was empty, so the rows themselves are rendered here from the real panel
// code with a stub element: what an officer sees first when they open the bell.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ROLLUI2 = fragment('function drawRoll(all){var e=$("nRoll")', "+'</div>'}", 'roll panels');
function drawMine(groups, NSobj) {
  const el = { hidden: true, innerHTML: '' };
  new Function('all', 'NS', '$', 'scope', 'can', 'ncat', 'npri', 'alCatName', 'ageTxt', 'passG', 'inInbox', 'esc',
    'rollRows', 'me', 'LASTROLL', 'ROLLALL', 'drawRollPeople', ROLLUI2 + '\ndrawRoll(all);',
  )(groups, NSobj || NSof('all'), (id) => (id === 'nRoll' ? el : null), () => 'mine', () => true, cat,
    (o) => o.pri || 'normal', (c) => c, ageTxt, passWith(NSobj || NSof('all'), 'mine'), inInboxReal, esc,
    rollRows, () => 'Admin 1', [], false, () => {});
  return el.innerHTML;
}
const mineGrp = (sub, extra) => grp(sub, Object.assign({ rep: { to: 'Admin 1', sub: sub, body: 'the body', lid: 'L1' } }, extra || {}));
console.log('\nnext level — the Waiting-for-you queue\n');
const Q3 = [mineGrp('New letter assigned: ACC-3', { at: T - 3 * DAY }),
mineGrp('Letter due soon: ACC-2', { at: T - 2 * DAY }),
mineGrp('Overdue: ACC-1', { at: T - DAY })];
const h3 = drawMine(Q3);
const order3 = (h3.match(/data-open/g) || []).length;
ok('the queue lists each unread item once, as a button that opens its letter',
  /Waiting for you/.test(h3) && order3 === 3 && h3.indexOf('data-nc=') === -1, { open: order3 });
const lineInfo = (h) => h.split('<button').slice(1).map((b) => ({
  k: (/k-([a-z]+)/.exec(b) || [, ''])[1], ref: (/<b>([^<]*)/.exec(b) || [, ''])[1] }));
ok('the deadline comes before the assignment, whatever the clock order was',
  lineInfo(h3).map((l) => l.k).join(',') === 'overdue,due,assign'
  && lineInfo(h3).map((l) => l.ref).join(',') === 'ACC-1,ACC-2,ACC-3', lineInfo(h3));
ok('a line names the letter, the kind of thing it is, and how long it has waited',
  /ACC-1/.test(h3) && /k-overdue/.test(h3) && /1 day old/.test(h3), h3.slice(0, 120));
const Q8 = []; for (let i = 0; i < 8; i++) Q8.push(mineGrp('Overdue: ACC-' + i, { at: T - (9 - i) * DAY }));
const h8 = drawMine(Q8);
ok('the queue holds six lines and offers the rest instead of hiding them',
  (h8.match(/data-open/g) || []).length === 6 && /data-nrollmore/.test(h8) && /Show the other 2 pending item/.test(h8),
  { lines: (h8.match(/data-open/g) || []).length });
const hRead = drawMine([mineGrp('Overdue: STILL-PENDING', { unread: false })]);
ok('reading a notification does not make its pending letter work disappear',
  /STILL-PENDING/.test(hRead) && /data-open/.test(hRead), hRead.slice(0, 160));
const h0 = drawMine([mineGrp('Overdue: ACC-9', { unread: false, doneAt: T })]);
ok('an officer with nothing pending is told so, in plain words',
  /Nothing is waiting for you/.test(h0) && h0.indexOf('data-open') === -1, h0.slice(0, 90));
ok('a member is never handed the per-person control from their own queue',
  h3.indexOf('data-nto') === -1 && h3.indexOf('WHO HAS NOT READ') === -1
  && h3.indexOf('nrollhead') > -1);
ok('the Mine branch unhides the panel rather than leaving it out of the page',
  MINE.indexOf('ROLLALL=false;e.hidden=false;') > -1, MINE.slice(MINE.length - 260));

console.log('\nnotification centre — triage, history and accessible presentation\n');
const ROWRENDER = src.slice(src.indexOf('$("nRows").innerHTML=rows.map'), src.indexOf('var st=$("nStat")'));
const OPENACTION = fragment('function openAction(o,own){', 'return""}', 'explicit notification open action');
ok('letter and security destinations are explicit keyboard-focusable buttons, not clickable table rows',
  !/<tr[^>]*data-open/.test(ROWRENDER) && OPENACTION.indexOf('<button') > -1
  && OPENACTION.indexOf('data-nprof="sec"') > -1);
ok('Enter activates notification buttons and summaries without a duplicate native click',
  src.indexOf('$("vNotes").addEventListener("keydown",function(e){') > -1
  && src.indexOf('if(e.key!="Enter"||e.repeat||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return;') > -1
  && src.indexOf('e.preventDefault();b.click()') > -1);
ok('Done, read/unread, pin, snooze and archive actions are rendered for the officer’s own rows',
  ['data-ndone', 'data-nread', 'data-nact', 'data-nbulk', 'data-nselectall'].every((k) => src.indexOf(k) > -1));
ok('the mobile presentation becomes stacked cards with labelled fields and visible actions',
  src.indexOf('#vNotes tbody tr{display:grid') > -1 && src.indexOf('content:attr(data-label)') > -1
  && src.indexOf('#vNotes thead{display:none}') > -1
  && src.indexOf('#vNotes table,#vNotes tbody{display:block;width:100%;min-width:0}') > -1);
ok('live diagnostics and secondary filters are collapsible instead of filling the page',
  src.indexOf('<details class="panel nlive">') > -1 && src.indexOf('<details class="nfilters"') > -1);
ok('the ordinary inbox starts with simple read and type controls',
  src.indexOf('class="nquick"') > -1 && src.indexOf('id="nRead"') > -1
  && src.indexOf('<select id="nKind"') > -1 && src.indexOf('<option value="all">All types</option>') > -1);
ok('counted categories, delivery filters and bulk actions stay available inside collapsed sections',
  src.indexOf('<details class="nadvanced" id="nAdvanced">') > -1
  && src.indexOf('<details class="nbulkbox" id="nBulkBox">') > -1
  && src.indexOf('var qr=$("nRead")') > -1 && src.indexOf('var qk=$("nKind")') > -1);
ok('the simple type select drives the same notification filter state',
  src.indexOf('if(t.id=="nKind"){NS.c=t.value;NS.p=1;NMSG="";nsave();renderNotes();return}') > -1);
ok('the client has an authenticated keyset history loader with a bounded duplicate-snapshot walk',
  src.indexOf('action=notifications&scope=') > -1 && src.indexOf('beforeId=') > -1
  && src.indexOf('turns>=15') > -1 && src.indexOf('Load older notifications') > -1);
const MAILCLICK = src.slice(src.indexOf('document.addEventListener("click",function(e){var m=e.target.closest("[data-mail]")'), src.indexOf('function makePdf(l)'));
const MAILDRAFT = MAILCLICK.slice(0, MAILCLICK.indexOf('if(r)'));
ok('opening a manual email draft never claims the message was sent',
  MAILDRAFT.indexOf('o.sent=true') === -1 && MAILDRAFT.indexOf('not been marked as sent') > -1);
ok('manual email resolves the same profile-first address as the office mailer, including older history',
  MAILDRAFT.indexOf('mailAddrOf(o.to)') > -1 && MAILDRAFT.indexOf('NC.byId') > -1);

// ---- 9. the Admin 1 email address book --------------------------------------
// This screen decides whether "email every notification" can reach anybody at all: 48 of the
// 55 accounts had no address anywhere when it was built. Two rules here are the ones that were
// wrong before, and both are silent failures — an address written only in the officer's profile
// resolved to "no address" for the mailer (the old code read the book alone), and a row that
// wrote only the book left the page showing one address while mail went to another. The DOM is
// stubbed to nothing because these are the data decisions; dev/selftest.mjs §3g is where a real
// SMTP conversation is proved, on a throwaway mailbox inside this PC.
const BOOK = fragment('function mailAtt(s){', 'MM.ok=!!v;\n  drawMail()}', 'email address book');
const MOF = fragment('function mailOf(g){', '>email queued</span>\'}', 'the email trail');
function newBook(o) {
  o = o || {};
  const PROF = o.PROF || {}, EM = o.EM || {}, MM = o.MM || { f: 'all', q: '', msg: '', ok: 0 }, Q = { dc: {} };
  const st = { saved: 0, q: 0, pushed: 0, logs: [], msgs: [] };
  const api = new Function('PROF', 'EM', 'USERS', 'outbox', 'pr', 'MM', 'SRV', 'API', 'Q',
    'saveProf', 'qSave', 'pushSoon', 'slog', 'pmsg', '$', 'USER', 'can', 'me', 'esc', 'fmt',
    BOOK + '\n' + MOF + '\nreturn {check:mailCheck,inbox:mailInbox,addr:mailAddrOf,rows:mailRows,pass:mailPass,save:mailSave,chip:mailChip,trail:mailOf};')(
      PROF, EM, o.USERS || [], o.outbox || [], (n) => PROF[n] || {}, MM,
      o.SRV || { mail: { on: false } }, 'http://127.0.0.1:5174', Q,
      () => st.saved++, () => st.q++, () => st.pushed++, (t) => st.logs.push(t), (...a) => st.msgs.push(a.join('|')),
      () => null, { u: 'admin1' }, () => true, () => 'Admin 1', esc, (ms) => 'at' + ms);
  return { api, st, PROF, EM, MM, Q };
}
console.log('\nemail addresses — the book the mailer reads\n');
const b0 = newBook();
ok('a plain office address is accepted', b0.api.check('gihan@pitigala.gov.lk').ok === true, b0.api.check('gihan@pitigala.gov.lk'));
ok('an empty box is a clearing rather than an error', b0.api.check('').empty === true, b0.api.check(''));
ok('two addresses in one box are refused, because only the first would ever receive the letter',
  /One address only/.test(String(b0.api.check('gihan@gmail.com, office@gmail.com').bad)), b0.api.check('gihan@gmail.com, office@gmail.com'));
ok('angle brackets cannot be typed into a box that ends up in a mail header',
  /One address only/.test(String(b0.api.check('Gihan <gihan@gmail.com>').bad)), b0.api.check('Gihan <gihan@gmail.com>'));
ok('something with no @ at all is refused', !!b0.api.check('gihan').bad && !!b0.api.check('gihan@').bad, [b0.api.check('gihan'), b0.api.check('gihan@')]);
ok('a host name is called out as not a domain, since nothing after it can receive mail',
  /is not a domain/.test(String(b0.api.check('gihan@localhost').bad)), b0.api.check('gihan@localhost'));
const near1 = b0.api.check('mindana@outlok.com');
ok('one keystroke from a real domain is a warning with the fix ready to click',
  !!near1.warn && near1.suggest === 'mindana@outlook.com', near1);
const near2 = b0.api.check('gihan@hotmai.com');
ok('it is offered, never forced, because an unusual domain is still somebody real',
  !!near2.warn && !near2.bad && near2.suggest === 'gihan@hotmail.com', near2);
ok('a domain nobody has heard of is accepted once it is well formed', b0.api.check('office@secretariat.gov.lk').ok === true, b0.api.check('office@secretariat.gov.lk'));
// Two officers can be typed differently and still be one mailbox, and the mailer would then
// deliver somebody's letter to the wrong person.
ok('a gmail address with dots or a tag is recognised as the same mailbox',
  b0.api.inbox('gihan.mindana+office@gmail.com') === 'gihanmindana@gmail.com' && b0.api.inbox('Gihan.Mindana@gmail.com') === 'gihanmindana@gmail.com',
  [b0.api.inbox('gihan.mindana+office@gmail.com'), b0.api.inbox('Gihan.Mindana@gmail.com')]);
ok('and the folding is not applied where the domain does treat a dot as a letter',
  b0.api.inbox('a.b@yahoo.com') === 'a.b@yahoo.com', b0.api.inbox('a.b@yahoo.com'));
const DUP = newBook({
  USERS: [{ u: 'admin2', name: 'Admin 2' }, { u: 'admin3', name: 'Admin 3' }, { u: 'admin9', name: 'Admin 9' }],
  PROF: { 'Admin 2': { mail: 'gihan.mindana@gmail.com' }, 'Admin 3': { mail: 'gihanmindana+office@gmail.com' }, 'Admin 9': { mail: 'other@yahoo.com' } },
});
const dupRows = DUP.api.rows();
ok('two accounts pointing at one inbox are both flagged and name the other officer',
  dupRows.filter((r) => r.dup).map((r) => r.name).sort().join(',') === 'Admin 2,Admin 3'
  && dupRows.find((r) => r.name === 'Admin 2').dup === 'Admin 3', dupRows.map((r) => r.name + '=' + r.dup));
ok('a third account sharing nobody’s mailbox is left clean', (dupRows.find((r) => r.name === 'Admin 9') || {}).dup === '', dupRows.find((r) => r.name === 'Admin 9'));
// The resolution rule, mirrored from the server: profile first, then the office book.
const RES = newBook({
  USERS: [{ u: 'admin2', name: 'Admin 2' }, { u: 'admin4', name: 'Admin 4' }, { u: 'admin5', name: 'Admin 5' }],
  PROF: { 'Admin 2': { mail: 'profile@x.gov.lk' }, 'Admin 4': { desig: 'Clerk' } },
  EM: { 'Admin 2': 'book@x.gov.lk', 'Admin 4': 'bookonly@x.gov.lk' },
});
ok('the officer’s own profile wins over the office book, the way the page has always shown it',
  RES.api.addr('Admin 2').a === 'profile@x.gov.lk' && RES.api.addr('Admin 2').from === 'their profile', RES.api.addr('Admin 2'));
ok('an address saved only by Admin 1 still resolves, which is what the mailer reads second',
  RES.api.addr('Admin 4').a === 'bookonly@x.gov.lk' && RES.api.addr('Admin 4').from === 'the office book', RES.api.addr('Admin 4'));
ok('an officer with neither is reported as blank rather than guessed at', RES.api.addr('Admin 5').a === '', RES.api.addr('Admin 5'));
const obRow = (to, extra) => Object.assign({ id: 'n-' + to + '-' + Math.random().toString(36).slice(2), at: T, to: to, sub: 'x', body: 'y', read: false }, extra || {});
const CNT = newBook({
  USERS: [{ u: 'admin2', name: 'Admin 2' }], PROF: { 'Admin 2': { mail: 'a@b.gov.lk' } },
  outbox: [obRow('Admin 2'), obRow('Admin 2', { sent: true }),
    obRow('Admin 2', { mailSkip: 'written before automatic email was switched on' }),
    obRow('Admin 2', { attempts: 5, sentErr: '550 User unknown' }), obRow('Admin 7')],
});
const crow = CNT.api.rows()[0];
ok('a row counts every notice held for that officer, and only theirs', crow.mine === 4, crow);
ok('but “not emailed yet” excludes the ones that went, the ones that were refused and the ones older than the channel',
  crow.wait === 1, crow);
const FLT = newBook({
  USERS: [{ u: 'a1', name: 'Ann' }, { u: 'a2', name: 'Ben' }, { u: 'a3', name: 'Cid' }],
  PROF: { Ann: { mail: 'ann@gmail.com' }, Ben: { mail: 'ben@hotmai.com' } },
  outbox: [obRow('Ann'), obRow('Cid')],
});
const names = (f, q) => { FLT.MM.f = f; FLT.MM.q = q || ''; return FLT.api.rows().filter(FLT.api.pass).map((r) => r.name).join(','); };
ok('the No address yet chip is exactly the list of officers the mail cannot reach', names('none') === 'Cid', names('none'));
ok('Needs a look collects the odd domain and would collect a broken one', names('bad') === 'Ben', names('bad'));
ok('Notices waiting only lists an officer who has an address and a notice that has not gone', names('wait') === 'Ann', names('wait'));
ok('and the search box filters by name, username or the address itself', names('all', 'ben') === 'Ben' && names('all', 'gmail.com') === 'Ann');
const SV = newBook();
SV.api.save('Admin 2', 'gihan@pitigala.gov.lk');
ok('saving a row writes BOTH documents, so the page and the mailer cannot disagree about where mail goes',
  SV.PROF['Admin 2'].mail === 'gihan@pitigala.gov.lk' && SV.EM['Admin 2'] === 'gihan@pitigala.gov.lk',
  [SV.PROF['Admin 2'], SV.EM['Admin 2']]);
ok('and it uploads them instead of keeping the address on this PC', SV.st.saved === 1 && SV.st.q === 1 && SV.st.pushed === 1 && SV.Q.dc.em === 1, SV.st);
ok('the row uses the same document-queue path as the rest of the book',
  BOOK.indexOf('saveProf();if(API){Q.dc.em=1;qSave();pushSoon()}') > -1, 'looked for the upload call inside mailSave');
ok('the office log records who set whose address', /Set the email address for Admin 2/.test(SV.st.logs.join('|')), SV.st.logs);
const SV2 = newBook();
SV2.api.save('Admin 8', 'a@b.com, c@d.com');
ok('a refused address is not written anywhere, not even half of it',
  SV2.PROF['Admin 8'] === undefined && SV2.EM['Admin 8'] === undefined && SV2.st.saved === 0 && /Not saved for Admin 8/.test(SV2.MM.msg),
  [SV2.PROF, SV2.EM, SV2.MM.msg]);
SV.api.save('Admin 2', '');
ok('clearing an address removes it from the book so a notice cannot be shown as mailable',
  SV.EM['Admin 2'] === undefined && SV.api.addr('Admin 2').a === '' && /stay inside the app/.test(SV.MM.msg),
  [SV.EM['Admin 2'], SV.MM.msg]);
// The trail beside each notice in the notification centre. It answers a different question from
// the delivery trail ("did a PC take it"), so it is only ever drawn while the server says the
// channel is on.
const TRV = newBook({ SRV: { mail: { on: true, from: 'office@x.gov.lk', batch: 4, dayMax: 400 } }, EM: { 'Admin 4': 'four@x.gov.lk' } });
const gr = (extra, to) => Object.assign({ rep: { to: to || 'Admin 4', at: T, attempts: 0 }, sent: false, sentAt: 0, mailErr: '', mailSkip: '', noMail: '', unread: true }, extra || {});
ok('with the channel switched off the list promises nothing about email', newBook().api.trail(gr({ sent: true })) === '', newBook().api.trail(gr({ sent: true })));
ok('your own notices carry no mail report, because you are not chasing you', TRV.api.trail(gr({ sent: true }, 'Admin 1')) === '');
const hSent = TRV.api.trail(gr({ sent: true, sentAt: T }));
ok('an emailed notice says when, in the server’s words not the browser’s', /emailed/.test(hSent) && /at\d+/.test(hSent), hSent);
ok('a notice older than the channel is explained instead of left blank',
  /not emailed · written before automatic email/.test(TRV.api.trail(gr({ mailSkip: 'written before automatic email was switched on' }))),
  TRV.api.trail(gr({ mailSkip: 'written before automatic email was switched on' })));
const hFail = TRV.api.trail(gr({ mailErr: '550 User unknown', rep: { to: 'Admin 4', at: T, attempts: 5 } }));
ok('five refusals are reported as a failure, with the reason one hover away',
  /email failed/.test(hFail) && /550 User unknown/.test(hFail), hFail);
ok('a notice with no address is attributed to the officer missing it, not blamed on the mail server',
  /no email address for Admin 4/.test(TRV.api.trail(gr({ noMail: 'no email address saved for Admin 4' }))),
  TRV.api.trail(gr({ noMail: 'no email address saved for Admin 4' })));
ok('an officer the book has never heard of is shown as missing rather than as delivered',
  /no email address for Nobody/.test(TRV.api.trail(gr({}, 'Nobody'))), TRV.api.trail(gr({}, 'Nobody')));
ok('a notice still in the queue is honest about still being in the queue', /email queued/.test(TRV.api.trail(gr())), TRV.api.trail(gr()));

// ---- 10. who a report covers ----------------------------------------------------
// The three report buttons used to build every export from the FULL register: a member
// clicking "Download Excel report" received every officer's letters, the whole workload
// table, the full audit trail and every signature. Reports now run through repRows():
// a member always gets their own letters (whatever the top-bar select says), and an
// administrator's select choice — all letters / my letters / one department — is
// honoured. These checks run the real repRows/repScopeLabel/repData and the real
// buildXlsx against a stubbed workbook, so neither half can drift apart again.
console.log('\nclient rules — who a report covers\n');
const REP = fragment('function repRows(){', 'od(l)?"Yes":"No"]})}}', 'report scope');
const BX = fragment('function buildXlsx(){', 'return X.write(wb,{bookType:"xlsx",type:"array",cellDates:true});\n}', 'buildXlsx');
const repEnv = (viewer, scopeVal, letters) => ({
  data: letters || REPDATA, USER: viewer, isAdm: (u) => /^admin/.test(String(u || '')),
  me: () => viewer.name, scope: scopeVal,
  $: () => ({ options: [{ value: 'all', text: 'Executive: all letters' }, { value: 'me', text: 'Individual: my letters' }, { value: 'ගිණුම්', text: 'Department: ගිණුම්' }] }),
  isOpen: (l) => !l.end, dueOf: (l) => l.due || l.start, fd: (x) => new Date(x), D: DAY,
});
const REPDATA = [
  { ref: 'A1', subject: 'admins', type: 'Type', section: 'ගිණුම්', status: 'Created', admin: 'Admin 1', start: T - 3 * DAY, due: T + DAY, end: null, appr: '', returned: null, link: null, steps: [], files: [], sigs: [], apprs: [], serial: '', refNo: '', institution: '' },
  { ref: 'A2', subject: 'theirs', type: 'Type', section: 'විභාග', status: 'Closed', admin: 'Admin 2', start: T - 5 * DAY, due: T - 2 * DAY, end: T - DAY, appr: '', returned: null, link: null, steps: [], files: [], sigs: [], apprs: [], serial: '', refNo: '', institution: '' },
  { ref: 'A3', subject: 'mine', type: 'Type', section: 'ගිණුම්', status: 'Created', admin: 'Officer One', start: T - 2 * DAY, due: T + DAY, end: null, appr: '', returned: null, link: null, steps: [], files: [], sigs: [], apprs: [], serial: '', refNo: '', institution: '' },
];
const MEMBER = { u: 'sp/psc/07', name: 'Officer One' };
const ADMIN1 = { u: 'admin1', name: 'Admin 1' };
const repOf = (viewer, scopeVal, letters) => {
  const e = repEnv(viewer, scopeVal, letters);
  return new Function('data', 'USER', 'isAdm', 'me', 'scope', '$', 'isOpen', 'dueOf', 'fd', 'D',
    REP + '; return {rows:repRows,label:repScopeLabel,data:repData};')(
    e.data, e.USER, e.isAdm, e.me, e.scope, e.$, e.isOpen, e.dueOf, e.fd, e.D);
};
const memAll = repOf(MEMBER, 'all');
ok('a member asking for a report with "all letters" selected still gets only their own letters',
  memAll.rows().map((l) => l.ref).join() === 'A3', memAll.rows().map((l) => l.ref));
const memDept = repOf(MEMBER, 'ගිණුම්');
ok('and a department select cannot widen it either — the member report is always "my work"',
  memDept.rows().length === 1 && memDept.rows()[0].admin === 'Officer One', memDept.rows());
ok('the member export says on its face that it covers their own letters',
  memDept.label() === 'Individual: my letters', memDept.label());
ok('the member PDF/print header row counts only their letters',
  memDept.data().k[0][1] === 1 && memDept.data().r.length === 1, memDept.data().k);
const admAll = repOf(ADMIN1, 'all');
ok('an administrator with "all letters" selected still gets the whole register',
  admAll.rows().length === 3, admAll.rows().map((l) => l.ref));
const admMe = repOf(ADMIN1, 'me');
ok('an administrator who picks "Individual: my letters" gets their own',
  admMe.rows().map((l) => l.ref).join() === 'A1', admMe.rows().map((l) => l.ref));
const admSec = repOf({ u: 'admin2', name: 'Admin 2' }, 'ගිණුම්');
ok('an administrator who picks a department gets that section only',
  admSec.rows().map((l) => l.ref).join() === 'A1,A3' && admSec.label() === 'Department: ගිණුම්', admSec.rows().map((l) => l.ref));
const AUDITROWS = [{ at: T, by: 'Officer One', ref: 'A3', t: 'Viewed' }, { at: T, by: 'Admin 2', ref: 'A2', t: 'Viewed' }];
const xlsOf = (viewer, scopeVal) => {
  const e = repEnv(viewer, scopeVal);
  const sheets = [];
  const X = { utils: { book_new: () => ({}), aoa_to_sheet: (a) => a, book_append_sheet: (wb, ws, name) => sheets.push({ name, ws }) }, write: () => new Uint8Array(0) };
  new Function('window', 'data', 'USER', 'isAdm', 'me', 'scope', '$', 'isOpen', 'dueOf', 'D', 'SECS', 'STAGES', 'ADMINS', 'audit',
    REP + '\n' + BX + '\nbuildXlsx();')(
    { XLSX: X }, e.data, e.USER, e.isAdm, e.me, e.scope, e.$, e.isOpen, e.dueOf, e.D,
    ['ගිණුම්', 'විභාග', 'ආයතනය'], ['Created', 'In Review', 'Approved', 'Closed'], ['Admin 1', 'Admin 2', 'Officer One'], AUDITROWS);
  return sheets;
};
const memX = xlsOf(MEMBER, 'all');
const memSum = (memX.find((s) => s.name === 'Summary') || { ws: [] }).ws;
const memLet = (memX.find((s) => s.name === 'Letters') || { ws: [] }).ws;
ok('the member workbook has a "My actions" audit sheet instead of the office "Audit log"',
  memX.some((s) => s.name === 'My actions') && !memX.some((s) => s.name === 'Audit log'), memX.map((s) => s.name));
ok('that sheet carries the member\u2019s own rows and nobody else\u2019s',
  memX.find((s) => s.name === 'My actions').ws.length === 2 && memX.find((s) => s.name === 'My actions').ws[1][1] === 'Officer One',
  memX.find((s) => s.name === 'My actions').ws);
ok('the member summary has no "By staff member" workload table',
  !memSum.some((r) => r[0] === 'By staff member'), memSum.map((r) => r[0]));
ok('the member summary carries a Scope row and counts only their letters',
  memSum.some((r) => r[0] === 'Scope' && r[1] === 'Individual: my letters') && memSum.some((r) => r[0] === 'Total letters' && r[1] === 1), memSum);
ok('the member Letters sheet lists only their own letter',
  memLet.length === 2 && memLet[1][0] === 'A3' && memLet[1][5] === 'Officer One', memLet.map((r) => r[0]));
const admX = xlsOf(ADMIN1, 'all');
const admSum = (admX.find((s) => s.name === 'Summary') || { ws: [] }).ws;
ok('the administrator workbook keeps the office audit sheet and the workload table',
  admX.some((s) => s.name === 'Audit log') && admSum.some((r) => r[0] === 'By staff member') && admSum.some((r) => r[0] === 'Total letters' && r[1] === 3),
  { sheets: admX.map((s) => s.name), sum: admSum.map((r) => r[0]) });

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail ? 1 : 0);
