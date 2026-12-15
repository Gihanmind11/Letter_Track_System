// GET / — serves the existing single-page UI (index.html) unchanged.
// The file stays at the project root so the legacy office-server.mjs still works
// and there is only ever one copy of the page to edit.
import { serveFile } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return serveFile('index.html', 'text/html; charset=utf-8', 'no-cache');
}
