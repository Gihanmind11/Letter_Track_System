// GET /status — the operations page. Loopback-only, as it was before: the health
// detail is a map of the office and only belongs on the PC running the server.
import { isLoopback, statusData, statusHtml, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  if (!isLoopback(request)) {
    return new Response('The health page is only available on the PC running the server. Open http://localhost:5174/status there.', {
      status: 403, headers: H({ 'content-type': 'text/plain; charset=utf-8' }),
    });
  }
  const d = statusData();
  const url = new URL(request.url);
  if (url.searchParams.get('json') === '1' || /application\/json/i.test(request.headers.get('accept') || '')) {
    return new Response(JSON.stringify(d), {
      status: 200, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
    });
  }
  return new Response(statusHtml(d), {
    status: 200, headers: H({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }),
  });
}
