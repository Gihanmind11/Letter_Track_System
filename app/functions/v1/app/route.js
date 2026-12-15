// The application API. This replaces the /functions/v1/app branch of
// office-server.mjs. handleApp() — the shared backend in functions/handler.mjs —
// is unchanged; the plumbing around it (body cap, the pre-restore copy, the
// attachment sweep, the flush-before-answer rule, the realtime bump) is what
// used to live in the old server and is reproduced here.
import { handleApp } from '@/functions/handler.mjs';
import {
  supabase, H, saveNow, saveSoon, bump, deliverSoon, referencedFids, sweepUploads,
  preRestoreCopy, mailStats, safeHost, MAILCFG, HOOKCFG, revision,
} from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const API_CAP = 24 * 1024 * 1024;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

// handleApp() also accepts the action from the JSON body; housekeeping keys off
// the same value so a body-only request is still saved and broadcast.
function requestAction(url, body) {
  const q = url.searchParams.get('action');
  if (q) return q;
  try { const j = JSON.parse(body.toString('utf8')); return j && typeof j.action === 'string' ? j.action : ''; } catch { return ''; }
}

export async function GET(request) {
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';
  const response = await handleApp({ request, supabase });
  if (action !== 'ping') return response;
  // The page learns whether email, messenger and realtime are configured from
  // the ping reply.
  try {
    const j = await response.json();
    if (j && j.ok) {
      j.email = !!MAILCFG;
      j.realtime = true;
      j.hook = !!HOOKCFG;
      j.mailHost = MAILCFG ? String(MAILCFG.host) : '';
      j.mail = mailStats();
      j.hookHost = HOOKCFG ? safeHost(HOOKCFG.url) : '';
      j.rev = revision();
    }
    return json(j, response.status);
  } catch { return response; }
}

export async function POST(request) {
  const url = new URL(request.url);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > API_CAP) return json({ error: 'too_large' }, 413);
  const body = Buffer.from(await request.arrayBuffer());
  if (body.length > API_CAP) return json({ error: 'too_large' }, 413);

  const act = requestAction(url, body);
  const isPush = act === 'push';
  const beforeFids = isPush ? referencedFids() : null;
  if (act === 'restore') await preRestoreCopy();

  // Rebuild the request the handler sees exactly as the old server did, with
  // content-length pinned to what was actually read (a chunked upload has none).
  const headers = new Headers(request.headers);
  if (body.length) headers.set('content-length', String(body.length));
  const inner = new Request(url, { method: 'POST', headers, body: body.length ? body : undefined });
  let response = await handleApp({ request: inner, supabase });
  if (beforeFids) { try { sweepUploads(beforeFids); } catch { /* never break a write */ } }

  let outBuf = Buffer.from(await response.arrayBuffer());
  let status = response.status;

  // A push or a restore is the office's own work being written down, so it is
  // flushed before the answer goes back; anything else uses the debounced save.
  if (act === 'push' || act === 'restore') {
    if (!(await saveNow()) && status < 400) {
      outBuf = Buffer.from('{"ok":false,"error":"save_failed"}');
      status = 500;
    }
  } else {
    saveSoon();
  }

  if (act) {
    bump(act === 'push' ? 'write' : act);
    if (['push', 'login', 'newuser', 'restore', 'setstatus', 'resetpw'].includes(act)) deliverSoon();
  }

  return new Response(outBuf, {
    status,
    headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
  });
}
