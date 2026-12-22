// LetterTrack static server (port 5173).
// This origin has no backend. Only the page and its exact public assets are served;
// data, credentials, backups, maintenance scripts and legacy HTML always return 404.
// For the shared multi-PC deployment use start-server.cmd on port 5174.
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 5173;
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_FILES = new Map([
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
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
    return res.end("Method not allowed");
  }
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Bad request");
  }
  if (urlPath === "/favicon.ico") {
    res.writeHead(204);
    return res.end();
  }
  const type = PUBLIC_FILES.get(urlPath);
  if (!type) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    return res.end("Not found");
  }
  const file = path.resolve(ROOT, "." + path.posix.normalize(urlPath === "/" ? "/index.html" : urlPath));
  const rel = path.relative(ROOT, file);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    return res.end("Not found");
  }
  fs.stat(file, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      return res.end("Not found");
    }
    res.writeHead(200, { "Content-Type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
    if (req.method === "HEAD") return res.end();
    const stream = fs.createReadStream(file);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });
}).listen(PORT, "127.0.0.1", () => {
  console.log(`LetterTrack static preview at http://localhost:${PORT}`);
  console.log("Only the app page and its exact public assets are available. The office server is required for sign-in.");
});
