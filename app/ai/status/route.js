// GET /ai/status — whether the Gemini assistant has a key, and whether the caller
// may change it.
import { headerToken, streamIdentity, refreshGeminiKey, canManageAi, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function GET(request) {
  const identity = streamIdentity(headerToken(request));
  if (!identity) return json({ error: 'unauthorized' }, 401);
  const key = refreshGeminiKey();
  return json({ ok: true, configured: !!key, model: 'gemini-3.5-flash-lite', canManage: canManageAi(identity) });
}
