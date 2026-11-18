import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { serveSite } from "./adapter.mjs";
import { handleApp, sessionOf } from "./handler.mjs";

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const appOrigin = Deno.env.get("APP_ORIGIN") || "";
  if (origin && origin !== appOrigin) return Response.json({ error: "origin_not_allowed" }, { status: 403 });
  if (request.method === "OPTIONS") {
    if (!origin || origin !== appOrigin) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": appOrigin,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "apikey, content-type, x-app-token",
        "access-control-max-age": "86400",
        "vary": "Origin",
      },
    });
  }
  const run = serveSite(async ({ request: req, supabase }) => {
    const url = new URL(req.url);
    if (url.searchParams.get("action") === "upload_file") return await uploadFile(req, supabase, url);
    if (url.searchParams.get("action") === "download_file") return await downloadFile(req, supabase, url);
    return await handleApp({ request: req, supabase });
  }, {
    createClient,
    env: (name: string) => Deno.env.get(name),
  });
  const response = await run(request);
  const headers = new Headers(response.headers);
  if (origin && origin === appOrigin) headers.set("access-control-allow-origin", appOrigin);
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
});

const MAX_UPLOAD = 25 * 1024 * 1024;
const EXTENSIONS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "png", "jpg", "jpeg", "webp", "gif", "bmp", "txt", "zip", "bin"]);
const FILE_ID = /^a[0-9a-z]{8,26}\.[a-z0-9]{1,5}$/;
const fileJson = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
});

async function readCapped(request: Request, cap: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function uploadFile(request: Request, supabase: ReturnType<typeof createClient>, url: URL) {
  if (request.method !== "POST") return fileJson({ error: "method_not_allowed" }, 405);
  const session = await sessionOf(request, supabase);
  if (!session) return fileJson({ error: "unauthorized" }, 401);
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_UPLOAD) return fileJson({ error: "too_large", max: MAX_UPLOAD }, 413);
  const bytes = await readCapped(request, MAX_UPLOAD);
  if (!bytes) return fileJson({ error: "too_large", max: MAX_UPLOAD }, 413);
  if (!bytes.length) return fileJson({ error: "empty_file" }, 400);
  let ext = (url.searchParams.get("name") || "").split(/[\\/]/).pop() || "";
  ext = (ext.match(/\.([a-z0-9]{1,5})$/i) || [])[1]?.toLowerCase() || "";
  if (!EXTENSIONS.has(ext)) return fileJson({ error: "unsupported_file_type" }, 415);

  const fid = "a" + Date.now().toString(36) + crypto.randomUUID().replace(/-/g, "").slice(0, 12) + "." + ext;
  const bucket = supabase.storage.from("letter-attachments");
  const uploaded = await bucket.upload(fid, bytes, {
    contentType: request.headers.get("content-type") || "application/octet-stream",
    upsert: false,
  });
  if (uploaded.error) return fileJson({ error: "upload_failed" }, 503);
  const recorded = await supabase.from("file_uploads").insert({ fid, token: session.token, created_at: new Date().toISOString() });
  if (recorded.error) {
    await bucket.remove([fid]);
    return fileJson({ error: "upload_failed" }, 503);
  }
  return fileJson({ ok: true, fid, size: bytes.length });
}

async function downloadFile(request: Request, supabase: ReturnType<typeof createClient>, url: URL) {
  if (request.method !== "GET" && request.method !== "HEAD") return fileJson({ error: "method_not_allowed" }, 405);
  const session = await sessionOf(request, supabase);
  if (!session) return fileJson({ error: "unauthorized" }, 401);
  const fid = url.searchParams.get("fid") || "";
  if (!FILE_ID.test(fid)) return fileJson({ error: "not_found" }, 404);

  const [letters, recentUpload] = await Promise.all([
    supabase.from("letters").select("id").contains("doc", { files: [{ fid }] }).limit(1),
    supabase.from("file_uploads").select("fid").eq("fid", fid).eq("token", session.token)
      .gt("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString()).maybeSingle(),
  ]);
  if (letters.error || recentUpload.error) return fileJson({ error: "database_request_failed" }, 503);
  const linked = !!(letters.data && letters.data.length);
  if (!linked && !recentUpload.data) return fileJson({ error: "not_found" }, 404);

  const result = await supabase.storage.from("letter-attachments").download(fid);
  if (result.error || !result.data) return fileJson({ error: "not_found" }, 404);
  const headers = new Headers({
    "cache-control": "no-store",
    "content-type": result.data.type || "application/octet-stream",
    "x-content-type-options": "nosniff",
  });
  if (request.method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(result.data, { status: 200, headers });
}
