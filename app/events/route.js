// GET /events — the realtime hub. A long-lived Server-Sent Events stream that
// tells every signed-in page "something changed, refetch your snapshot".
import { headerToken, streamIdentity, openSse, openStreamCount, MAX_STREAMS, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: H({ allow: 'GET' }) });
  const id = streamIdentity(headerToken(request));
  if (!id) return new Response('unauthorized', { status: 401, headers: H({ 'content-type': 'text/plain' }) });
  if (openStreamCount() >= MAX_STREAMS) return new Response('too many streams', { status: 429, headers: H({ 'content-type': 'text/plain' }) });

  const enc = new TextEncoder();
  let bye = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const write = (t) => { try { controller.enqueue(enc.encode(t)); } catch { /* closed */ } };
      bye = openSse(write, id);
    },
    cancel() { bye(); },
  });
  return new Response(stream, {
    headers: H({
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    }),
  });
}
