// GET /supabase-config.js — the public browser configuration. With empty values
// the page talks to this same server (the working backend); filling them in would
// point every sign-in at a remote Supabase Edge Function.
import { serveFile } from '@/lib/office-core.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  return serveFile('supabase-config.js', 'text/javascript; charset=utf-8', 'no-store');
}
