// POST /ai/chat — the Gemini chat proxy. The key stays on the server; the browser
// only ever sees the answer.
import { headerToken, streamIdentity, refreshGeminiKey, allowAiRequest, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function POST(request) {
  const identity = streamIdentity(headerToken(request));
  if (!identity) return json({ error: 'unauthorized' }, 401);
  const key = refreshGeminiKey();
  if (!key) return json({ error: 'ai_not_configured' }, 503);
  if (Number(request.headers.get('content-length') || 0) > 20000) return json({ error: 'too_large' }, 413);
  const buf = Buffer.from(await request.arrayBuffer());
  if (buf.length > 20000) return json({ error: 'too_large' }, 413);
  let payload;
  try { payload = JSON.parse(buf.toString('utf8')); }
  catch { return json({ error: 'invalid_json' }, 400); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({ error: 'invalid_json' }, 400);
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';
  if (!message || message.length > 2000) return json({ error: 'invalid_message' }, 400);
  const history = payload.history;
  if (history !== undefined && (!Array.isArray(history) || history.length > 10 ||
    history.some((item) => !item || !['user', 'model'].includes(item.role) ||
      typeof item.text !== 'string' || !item.text.trim() || item.text.length > 2000))) {
    return json({ error: 'invalid_history' }, 400);
  }
  if (!allowAiRequest(identity.u)) return json({ error: 'ai_rate_limited' }, 429);
  const contents = (history || []).map((item) => ({ role: item.role, parts: [{ text: item.text }] }));
  contents.push({ role: 'user', parts: [{ text: message }] });
  let upstream;
  try {
    upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: 'You are a general-purpose assistant available inside LetterTrack. Reply in the language the user uses, including Sinhala when appropriate. Be clear and concise. You are not connected to LetterTrack records or official systems; never claim to have checked private records or invent official facts. Remind the user not to share confidential or personal information.' }] },
        contents,
        generationConfig: { maxOutputTokens: 1024 },
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    console.log('Gemini request failed: ' + (e && e.name === 'TimeoutError' ? 'timeout' : 'network error'));
    return json({ error: 'ai_unavailable' }, 502);
  }
  if (!upstream.ok) {
    console.log('Gemini returned HTTP ' + upstream.status + '.');
    if (upstream.status === 429) return json({ error: 'ai_provider_limited' }, 429);
    if (upstream.status === 401 || upstream.status === 403) return json({ error: 'ai_invalid_key' }, 502);
    if (upstream.status === 400) {
      let errBody = '';
      try { errBody = await upstream.text(); } catch {}
      if (/API_KEY|API key/i.test(errBody)) return json({ error: 'ai_invalid_key' }, 502);
    }
    return json({ error: 'ai_unavailable' }, 502);
  }
  let result;
  try { result = await upstream.json(); }
  catch { return json({ error: 'ai_bad_response' }, 502); }
  const parts = result && result.candidates && result.candidates[0] &&
    result.candidates[0].content && result.candidates[0].content.parts;
  const answer = Array.isArray(parts)
    ? parts.map((part) => typeof part.text === 'string' ? part.text : '').join('').trim()
    : '';
  if (!answer) return json({ error: 'ai_no_response' }, 502);
  return json({ ok: true, answer: answer.slice(0, 10000) });
}
