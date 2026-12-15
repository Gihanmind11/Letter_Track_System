// POST /ai/config — store or clear the Gemini API key. Admin 1 (or a "users"
// permission holder) only. The key is written to gemini.json on the server and
// never travels back to the browser.
import { headerToken, streamIdentity, canManageAi, saveGeminiKey, store, saveSoon, bump, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function POST(request) {
  const identity = streamIdentity(headerToken(request));
  if (!identity) return json({ error: 'unauthorized' }, 401);
  if (!canManageAi(identity)) return json({ error: 'forbidden' }, 403);
  if (Number(request.headers.get('content-length') || 0) > 4096) return json({ error: 'too_large' }, 413);
  const buf = Buffer.from(await request.arrayBuffer());
  if (buf.length > 4096) return json({ error: 'too_large' }, 413);
  let payload;
  try { payload = JSON.parse(buf.toString('utf8')); }
  catch { return json({ error: 'invalid_json' }, 400); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.apiKey !== 'string') {
    return json({ error: 'invalid_api_key' }, 400);
  }
  let key = '';
  try { key = saveGeminiKey(payload.apiKey); }
  catch { return json({ error: 'invalid_api_key' }, 400); }
  (store.syslog = store.syslog || []).push({
    id: 'srv-ai-' + Date.now(),
    at: new Date().toISOString(),
    by: identity.name,
    t: key ? 'Configured Gemini AI assistant API key' : 'Cleared Gemini AI assistant API key',
  });
  saveSoon();
  bump('ai');
  return json({ ok: true, configured: !!key, model: 'gemini-3.5-flash-lite', canManage: true });
}
