# LetterTrack project rules

- The active backend is `office-server.mjs` plus `functions/handler.mjs`; `Supabase` code is an optional migration target, not the default runtime.
- `index.html` is a large vanilla HTML/JavaScript application. Prefer surgical edits close to the relevant existing function.
- When an API action changes, update both server entry points if the action is shared:
  - `office-server.mjs`
  - `functions/handler.mjs`
  - `functions/index.ts`
  - `supabase/functions/app/index.ts`
- Preserve session-header authentication and server-side validation. Do not move passwords, API keys, or live database state into browser code.
- Use `node:...` built-in modules and avoid introducing framework dependencies unless explicitly requested.
- Preserve existing JSON data shapes and migrations; validate data at the backend boundary.
- Run `npm test` for backend, auth, data, attachment, notification, or security changes.
- Never expose secret values in diffs, terminal output, logs, or example configuration.
