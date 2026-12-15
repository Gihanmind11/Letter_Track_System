// POST /admin/shutdown — graceful stop, asked for by the watchdog before it would
// have to kill the process. Loopback only. A Windows kill leaves the debounced
// save no chance to flush, so the store is written before the process exits.
import { isLoopback, saveNow, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function POST(request) {
  if (!isLoopback(request)) return new Response('loopback only', { status: 403, headers: H({ 'content-type': 'text/plain' }) });
  try { await saveNow(); } catch { /* already answering */ }
  console.log('Shutdown requested from the local watchdog.');
  setTimeout(() => process.exit(0), 200);
  return json({ ok: true, stopping: true });
}
