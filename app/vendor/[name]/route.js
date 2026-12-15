// GET /vendor/<name> — the three browser libraries (Excel export, PDF export, 3D
// header), served from the project's vendor/ folder by exact name only, so this
// cannot be turned into a way to read the folder or the data file.
import { serveFile, VENDOR, H } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request, { params }) {
  const { name } = await params;
  const type = VENDOR[name];
  if (!type) return new Response('not bundled', { status: 404, headers: H({ 'content-type': 'text/plain' }) });
  return serveFile('vendor/' + name, type, 'public, max-age=86400');
}
