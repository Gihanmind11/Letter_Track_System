// GET /assets/<name> — the two page images, served from the project's assets/
// folder by exact name only. Nothing from the URL is ever used as a filesystem
// path directly.
import { serveFile, ASSETS, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request, { params }) {
  const { name } = await params;
  const type = ASSETS[name];
  if (!type) return new Response('not found', { status: 404, headers: H({ 'content-type': 'text/plain' }) });
  return serveFile('assets/' + name, type, 'public, max-age=604800');
}
