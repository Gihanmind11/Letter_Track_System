# LetterTrack project instructions

## Project overview

LetterTrack is a single-page Node.js application.

- `index.html` contains the browser UI and client-side application code.
- `office-server.mjs` is the active local HTTP/WebSocket-free office server.
- `functions/handler.mjs` is the shared backend implementation used by the office server.
- `functions/index.ts` and `supabase/functions/app/index.ts` are Supabase deployment surfaces.
- `lettertrack-data.json` is the live local JSON database. Treat it as sensitive data.
- `server-watchdog.mjs` is the process supervisor for the office server.
- `dev/selftest.mjs` is the production-data-safe integration and security test.

## Required workflow

1. Read enough existing code before changing a flow. Preserve the active office-server architecture unless the request explicitly changes it.
2. Keep `office-server.mjs`, `functions/handler.mjs`, and Supabase surfaces consistent when a shared API contract changes.
3. Make focused changes. Do not rewrite `index.html` or replace the JSON backend without an explicit request.
4. Never read, print, edit, commit, or send credentials and live data. Do not inspect or expose values from:
   - `lettertrack-data*.json`
   - `*.log`
   - `gemini.json`
   - `email.json`
   - `webhook.json`
   - `*.env`
   - `uploads/`
   - `backups/`
   - `.backups/`
5. Use sample configuration files to understand credential formats.
6. The self-test copies live data and runs against throwaway data. It must not use or overwrite the production database.

## Commands

- Start the supervised local app: `npm start`
- Start the office server directly: `npm run dev`
- Run the sandbox self-test: `npm test`
- Start the static preview: `npm run preview`
- Health check: `http://localhost:5174/status?json=1`

## Validation

Before finishing code changes, run the smallest relevant test. For shared API, authentication, attachment, notification, or data changes, run `npm test`.

## Editing conventions

- Use Windows-compatible paths and PowerShell commands when terminal work is needed.
- Match the existing ES module style and plain-vanilla-browser style.
- Keep Sinhala UI text and existing account/section terminology consistent.
- Do not add packages unless the dependency is needed for the requested change.
- Do not alter security headers, session validation, password handling, attachment reachability, or backup/retention behavior without reviewing the relevant server code and tests.
