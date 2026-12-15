// POST /ai/test — proves the stored Gemini key works, without spending a chat
// request. Admin 1 (or a "users" permission holder) only.
import { headerToken, streamIdentity, canManageAi, refreshGeminiKey, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function POST(request) {
  const identity = streamIdentity(headerToken(request));
  if (!identity) return json({ error: 'unauthorized' }, 401);
  if (!canManageAi(identity)) return json({ error: 'forbidden' }, 403);
  const key = refreshGeminiKey();
  if (!key) return json({ ok: false, error: 'ai_not_configured' }, 400);
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite', {
      method: 'GET',
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) return json({ ok: true, model: 'gemini-3.5-flash-lite' });
    if (res.status === 429) return json({ ok: false, error: 'ai_provider_limited' }, 429);
    if (res.status === 400 || res.status === 401 || res.status === 403) return json({ ok: false, error: 'ai_invalid_key' }, 400);
    return json({ ok: false, error: 'ai_unavailable' }, 502);
  } catch {
    return json({ ok: false, error: 'ai_unavailable' }, 502);
  }
}
