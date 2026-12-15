// GET /files/<id> — open an attachment. Only a live session in the request header
// opens a file, and only while a letter still points at it (or in the short window
// after an upload). Anything else is treated as not there, so uploads/ cannot
// double as a free file host.
import { join } from 'node:path';
import { statSync, readFileSync } from 'node:fs';
import { headerToken, streamIdentity, fileReachable, UPDIR, EXT_MIME, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request, { params }) {
  const { id } = await params;
  const fid = String(id || '');
  if (!/^a[0-9a-z]{8,26}\.[a-z0-9]{1,5}$/.test(fid)) return new Response('not found', { status: 404, headers: H({ 'content-type': 'text/plain' }) });
  if (!streamIdentity(headerToken(request))) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: H({ 'content-type': 'application/json; charset=utf-8' }) });
  }
  if (!fileReachable(fid)) {
    return new Response('This attachment is not linked to any letter.', { status: 404, headers: H({ 'content-type': 'text/plain; charset=utf-8' }) });
  }
  const fp = join(UPDIR, fid);
  let st = null;
  try { st = statSync(fp); } catch { /* deleted */ }
  if (!st || !st.isFile()) return new Response('This attachment is no longer on the server.', { status: 404, headers: H({ 'content-type': 'text/plain' }) });
  const ext = (fid.split('.').pop() || '').toLowerCase();
  const url = new URL(request.url);
  const headers = H({
    'content-type': EXT_MIME[ext] || 'application/octet-stream',
    'content-length': String(st.size),
    // Never cacheable: the right to open this file belongs to one session.
    'cache-control': 'no-store',
  });
  // Inline for images and PDFs; force a download for everything else.
  if (url.searchParams.get('dl') === '1' || !(EXT_MIME[ext] || '').match(/^(application\/pdf|image\/|text\/)/)) {
    const nm = String(url.searchParams.get('name') || fid).replace(/[^\w .()\-[\]]/g, '_').slice(0, 120);
    headers['content-disposition'] = 'attachment; filename="' + nm + '"';
  }
  return new Response(readFileSync(fp), { status: 200, headers });
}
