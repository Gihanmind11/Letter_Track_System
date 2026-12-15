/** @type {import('next').NextConfig} */
// LetterTrack runs as a local office app. The Next.js App Router is used only as
// the HTTP surface: every backend endpoint the old office-server.mjs exposed is
// re-implemented as a Route Handler under app/, and the original single-page UI
// (index.html, assets/, vendor/) is served unchanged from the project root.
const nextConfig = {
  // The UI is a hand-written SPA that talks to relative URLs (/functions/v1/app,
  // /events, /files, /ai/*). Nothing here needs React Server Components or the
  // image optimiser, so the defaults are left alone. Route handlers explicitly
  // opt into the Node.js runtime where they need net/tls/fs.
  reactStrictMode: true,
  // Keep the large, source-controlled data and backup folders out of the build
  // output watcher so a save does not trigger a full rebuild.
  outputFileTracingExcludes: {
    '*': ['.backups/**', '.archive/**', 'uploads/**', '*.log'],
  },
};

export default nextConfig;
