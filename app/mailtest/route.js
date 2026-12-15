// POST /mailtest — send a test email to the officer who asked for it. Loopback
// only (the same trust level as the shutdown button) plus a live session, and it
// can only ever address the caller, so nobody on the LAN can use this office's
// mailbox to mail somebody else.
import { isLoopback, headerToken, streamIdentity, mailTestTo, mailThrottle, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function POST(request) {
  if (!isLoopback(request)) return new Response('loopback only', { status: 403, headers: H({ 'content-type': 'text/plain' }) });
  const id = streamIdentity(headerToken(request));
  if (!id) return new Response('unauthorized', { status: 401, headers: H({ 'content-type': 'text/plain' }) });
  const wait = mailThrottle(id);
  if (wait > 0) return json({ ok: false, error: 'One test every 30 seconds. Wait ' + Math.ceil(wait / 1000) + ' s.' }, 429);
  const r = await mailTestTo(id);
  if (r.ok) console.log('Test email sent to ' + r.to + ' for ' + id.name + '.');
  return json(r, r.ok ? 200 : 502);
}
