// LetterTrack static server (port 5173).
//
// The app is a single self-contained index.html, so this server deliberately
// serves ONE page and nothing else. It used to serve any file in this folder,
// which exposed lettertrack-data.json (every password hash, session token and
// two-factor secret), email.json (the mailbox password) and the printed
// credential exports to anyone who could reach the port.
//
// For the shared, multi-PC deployment with the real database use
// start-server.cmd, which runs office-server.mjs on port 5174.
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 5173;
// The page lives one level up in the project root. Using __dirname here made
// `npm run preview` start a server that 404'd/500'd on every request.
const ROOT = path.resolve(__dirname, "..");
const INDEX = path.join(ROOT, "index.html");

// Exact paths this server will answer. Everything else is a 404, including
// anything that looks like a data, credential or backup file.
const ALLOWED = new Set(["/", "/index.html", "/favicon.ico"]);

function safeJoin(root, urlPath) {
  const target = path.resolve(root, "." + path.posix.normalize(urlPath));
  const rel = path.relative(root, target);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? target : null;
}

http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain" });
    return res.end("Bad request");
  }
  if (!ALLOWED.has(urlPath)) {
    res.writeHead(404, { "Content-Type": "text/plain", "cache-control": "no-store" });
    return res.end("Not found");
  }
  if (urlPath === "/favicon.ico") {
    res.writeHead(204);
    return res.end();
  }
  const file = safeJoin(ROOT, urlPath === "/" ? "/index.html" : urlPath);
  if (file !== INDEX) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    return res.end("Not found");
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      return res.end("index.html is missing next to server.js");
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(buf);
  });
}).listen(PORT, () => {
  console.log(`Letter Progress Tracker running at http://localhost:${PORT}`);
  console.log("This server only publishes the app page. Data files are never served.");
});
