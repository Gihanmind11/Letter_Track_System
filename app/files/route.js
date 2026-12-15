// POST /files — upload an attachment's raw bytes and get back a stored id.
// The name the office staff gave the file stays in the letter record, never in
// the path, so a crafted name cannot escape the uploads folder.
import { extname, join } from 'node:path';
import { writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { headerToken, streamIdentity, UPDIR, MAX_UPLOAD, bump, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: H({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }),
});

export async function POST(request) {
  const url = new URL(request.url);
  if (!streamIdentity(headerToken(request))) return json({ error: 'unauthorized' }, 401);
  if (Number(request.headers.get('content-length') || 0) > MAX_UPLOAD) return json({ error: 'too_large', max: MAX_UPLOAD }, 413);
  const buf = Buffer.from(await request.arrayBuffer());
  if (buf.length > MAX_UPLOAD) return json({ error: 'too_large', max: MAX_UPLOAD }, 413);
  if (!buf.length) return json({ error: 'empty_file' }, 400);
  let ext = String(url.searchParams.get('ext') || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
  if (!ext) ext = (extname(String(url.searchParams.get('name') || '')).slice(1) || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
  if (!ext) ext = 'bin';
  // Timestamp keeps the ids readable; the random part is from the crypto
  // generator so a signed-in account cannot predict another officer's upload name.
  const fid = 'a' + Date.now().toString(36) + crypto.randomBytes(6).toString('hex') + '.' + ext;
  try { writeFileSync(join(UPDIR, fid), buf); } catch (e) { return json({ error: 'write_failed', why: String(e.message).slice(0, 120) }, 500); }
  bump('attach');
  return json({ ok: true, fid, size: buf.length });
}
