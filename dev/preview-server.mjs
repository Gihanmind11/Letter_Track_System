// Read-only preview server for visual work on index.html.
// Only the page and its exact public assets are reachable. Backend calls always 404,
// so this origin cannot read or change the office database or its sync queue.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.argv[2] || 8899);
const publicFiles = new Map([
  ["/", "text/html; charset=utf-8"],
  ["/index.html", "text/html; charset=utf-8"],
  ["/supabase-config.js", "text/javascript; charset=utf-8"],
  ["/assets/dashboard-hero.jpg", "image/jpeg"],
  ["/assets/login-lighthouse.jpg", "image/jpeg"],
  ["/assets/manrope-latin.woff2", "font/woff2"],
  ["/assets/noto-sinhala-sinhala.woff2", "font/woff2"],
  ["/vendor/three.min.js", "text/javascript; charset=utf-8"],
  ["/vendor/xlsx.full.min.js", "text/javascript; charset=utf-8"],
  ["/vendor/jspdf.umd.min.js", "text/javascript; charset=utf-8"],
]);

http.createServer((req, res) => {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "content-type": "text/plain; charset=utf-8", allow: "GET, HEAD" });
      res.end("method not allowed"); return;
    }
    const url = new URL(req.url, "http://preview.local");
    if (url.pathname.startsWith("/functions/") || url.pathname.startsWith("/files")) {
      res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ error: "preview_server_no_backend" })); return;
    }
    if (url.pathname === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); res.end("bad request"); return;
    }
    const type = publicFiles.get(rel);
    if (!type) { res.writeHead(404, { "cache-control": "no-store" }); res.end("not found"); return; }
    const name = rel === "/" ? "/index.html" : rel;
    const file = path.resolve(root, "." + path.posix.normalize(name));
    const fromRoot = path.relative(root, file);
    if (!fromRoot || fromRoot.startsWith("..") || path.isAbsolute(fromRoot) || !fs.statSync(file).isFile()) {
      res.writeHead(404, { "cache-control": "no-store" }); res.end("not found"); return;
    }
    res.writeHead(200, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
    if (req.method === "HEAD") { res.end(); return; }
    const stream = fs.createReadStream(file);
    stream.on("error", () => { if (!res.headersSent) res.writeHead(404); res.end(); });
    stream.pipe(res);
  } catch {
    if (!res.headersSent) res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("not found");
  }
}).listen(port, "127.0.0.1", () => console.log("preview on http://127.0.0.1:" + port + " (static only; exact public allowlist)"));
