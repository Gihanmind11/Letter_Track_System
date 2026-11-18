# Supabase setup (optional migration — not the active backend)

**The active backend is the local office server.** Run `start-server.cmd`, which
starts `office-server.mjs` on port 5174 with the JSON database in
`lettertrack-data.json`. `supabase-config.js` is intentionally left with empty
values: the Supabase Edge Function is not deployed, so filling those values sends
every sign-in to a URL that answers 404 and breaks login. Do not restore
`supabase-config.js.bak-*` while using the office server.

The notes below describe a future migration to Supabase. Keep the Supabase
service-role key in Edge Function secrets only; `supabase-config.js` contains
only the public anon key and function URL. The database tables and attachment
bucket are private to the Edge Function.

## Create and deploy

1. Create a Supabase project and install the Supabase CLI.
2. Link this folder to the project with `supabase link --project-ref <project-ref>`.
3. Apply the schema with `supabase db push`.
4. Deploy the API with `supabase functions deploy app`.
5. In Supabase project settings, set the Edge Function secrets:
   - `SUPABASE_URL`: the project's URL.
   - `SUPABASE_SERVICE_ROLE_KEY`: the project's service-role key.
   - `APP_ORIGIN`: the exact origin where the static app will be hosted, such as
     `https://your-site.pages.dev` (no path or trailing slash).
6. Edit `supabase-config.js`:
   - `functionUrl`: `https://<project-ref>.supabase.co/functions/v1/app`
   - `anonKey`: the project's public anon/publishable key.
7. Deploy `index.html`, `supabase-config.js`, the `assets/` folder (the login and
   dashboard artwork) and the `vendor/` folder to a static host. The three large
   `vendor/` libraries are loaded on first use, not on every page load. Supabase
   provides the API, database, and private attachment storage; the static page
   itself must be hosted separately.

The local office server remains available with its JSON database when
`supabase-config.js` has empty values.

## Import the existing office data

Copy a current, known-good `lettertrack-data.json` and its matching `uploads/`
folder into the project first. Set these environment variables in the shell
running the import command; do not put the service-role key in source files:

```powershell
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<service-role-key>"
node supabase/import-local-data.mjs --dry-run
node supabase/import-local-data.mjs
```

The import upserts users, letters, logs, notifications, and settings, plus
attachments referenced by letters. It intentionally does not import active
sessions, so users must sign in again. Run the import only once against a new
project, or after taking a database backup.
