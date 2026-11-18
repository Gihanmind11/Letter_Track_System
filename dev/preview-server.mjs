// Read-only preview server for visual work on index.html.
// Serves static files from the project root and 404s every /functions/* call,
// so the page can be screenshotted without ever touching lettertrack-data.json
// or the live 5174 sync queue. Different origin => different localStorage.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.argv[2] || 8899);

http.createServer((req, res) => {
  const url = new URL(req.url, "http://preview.local");
  if (url.pathname.startsWith("/functions/")) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "preview_server_no_backend" }));
    return;
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); res.end("not found"); return;
  }
  const type = file.endsWith(".html") ? "text/html; charset=utf-8"
    : file.endsWith(".js") || file.endsWith(".mjs") ? "text/javascript"
    : file.endsWith(".json") ? "application/json"
    : file.endsWith(".css") ? "text/css" : "application/octet-stream";
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
}).listen(port, "127.0.0.1", () => console.log("preview on http://127.0.0.1:" + port + " (static only)"));
