// LetterTrack server watchdog.
//
// Runs office-server.mjs and keeps it running: if the office server dies — a
// power blip, a locked data file, someone closing a window at the wrong moment —
// this starts it again, backing off so a real fault cannot spin the CPU. It also
// writes everything the server prints to server.log, because the console window
// is usually closed before anyone can read the error.
//
//   node server-watchdog.mjs          (start-server.cmd does this)
//
import { spawn } from 'node:child_process';
import { appendFileSync, statSync, renameSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const PORT = process.argv.slice(2).find((a) => /^\d+$/.test(a)) || '5174';
const LOG = resolve(here, 'server.log');
const MAX_LOG = 3 * 1024 * 1024;
const FAST = 30000;          // an exit sooner than this counts as a fast failure
const MAX_WAIT = 5 * 60000;  // never sleep longer than five minutes
let fast = 0, child = null, childAlive = false, stopping = false;

function log(line) {
  const t = new Date().toISOString().replace('T', ' ').slice(0, 19);
  try {
    if (existsSync(LOG) && statSync(LOG).size > MAX_LOG) renameSync(LOG, resolve(here, 'server.old.log'));
    appendFileSync(LOG, t + '  ' + line + '\n');
  } catch { /* a broken log must never stop the office */ }
  console.log(line);
}
function out(text) {
  const s = String(text).replace(/\r?\n$/, '');
  if (s) log('| ' + s);
}
// The server is only "up" when it answers /status, so a process that starts and
// then wedges on a locked file is caught instead of being declared healthy.
function probe() {
  return fetch('http://localhost:' + PORT + '/status?json=1', { signal: AbortSignal.timeout(3000) })
    .then((r) => r.ok).catch(() => false);
}
// Ask the office server to stop itself before reaching for kill(). On Windows a
// killed process gets no chance to run its exit handler, so anything still inside
// the save debounce was lost with it; /admin/shutdown flushes the data file and
// exits cleanly. A server that is too wedged to answer still gets killed after the
// request times out.
async function stopChild(why) {
  if (!child || !childAlive) return;
  const c = child;
  try {
    await fetch('http://localhost:' + PORT + '/admin/shutdown', { method: 'POST', signal: AbortSignal.timeout(4000) });
    log('asked the office server to stop (' + why + ')');
    for (let i = 0; i < 12 && childAlive; i++) await new Promise((r) => setTimeout(r, 300));
  } catch { /* wedged, offline or already gone — kill covers it */ }
  if (!childAlive) return;
  log('the office server did not stop on its own (' + why + ') — killing it');
  try { c.kill(); } catch { /* already gone */ }
}
// Resolves with the exit event, or with null if the server is answering first.
function watch(child, exited) {
  return new Promise((resolveWatch) => {
    child.on('exit', (code, sig) => { childAlive = false; exited.v = { code, sig }; resolveWatch(exited.v); });
    (async () => {
      for (let i = 0; i < 20 && !exited.v; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        if (exited.v) return;
        if (await probe()) return resolveWatch(null);
      }
      if (exited.v) return;
      log('the server did not answer /status within 30s — restarting it');
      await stopChild('not answering');
    })();
  });
}
async function run() {
  if (stopping) return;
  const startedAt = Date.now();
  log('--- starting office-server.mjs on port ' + PORT + (fast ? ' (after ' + fast + ' quick failure' + (fast > 1 ? 's' : '') + ')' : ''));
  child = spawn(process.execPath, [resolve(here, 'office-server.mjs'), PORT], { cwd: here });
  childAlive = !!child && !child.killed;
  child.stdout.on('data', (b) => out(b.toString()));
  child.stderr.on('data', (b) => out(b.toString()));
  child.on('error', (e) => log('could not start node: ' + e.message));
  let exited = await watch(child, { v: null });
  if (stopping) { child = null; childAlive = false; return; }
  if (!exited) {
    // watch() resolved with null, which is the normal healthy outcome: the server
    // answered /status. It is not a stop. An earlier draft fell straight through to
    // the restart branch below, so a healthy office server caused the watchdog to
    // forget its own child and spawn a second server against the same port —
    // EADDRINUSE, a crash loop in server.log, and no watchdog left to restart the
    // server when it really did die. Wait for the actual exit instead.
    log('the office server is up on port ' + PORT + ' and answering /status; watching it until it exits');
    const c = child;
    exited = await new Promise((r) => { if (!c) return r({ code: null, sig: 'gone' }); c.once('exit', (code, sig) => r({ code, sig })); });
  }
  child = null; childAlive = false;
  if (stopping) return;
  const ran = Date.now() - startedAt;
  log('office server stopped (code ' + (exited && exited.code) + ' signal ' + (exited && exited.sig) + ') after ' + Math.round(ran / 1000) + 's');
  if (ran < FAST) fast++; else fast = 0;
  const wait = Math.min(MAX_WAIT, 3000 * Math.pow(2, fast));
  if (fast >= 3) log('repeated quick failures — backing off ' + Math.round(wait / 1000) + 's. Open server.log for the reason.');
  else log('restarting in ' + Math.round(wait / 1000) + 's');
  setTimeout(run, wait);
}
for (const sig of ['SIGINT', 'SIGBREAK', 'SIGHUP', 'SIGTERM']) {
  process.on(sig, () => {
    stopping = true;
    log('watchdog asked to stop (' + sig + ')');
    stopChild(sig).then(() => process.exit(0));
    setTimeout(() => process.exit(0), 9000);
  });
}
log('LetterTrack watchdog is running. The office server is on http://localhost:' + PORT + '/ and its health page is /status.');
run();
