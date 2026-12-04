# LetterTrack Database Design & File Layout

## 1. Local Workspace Database Layout (Active Office Server)

The active server (`office-server.mjs`) stores live data in the project root and manages automatic backups under `.backups/`. All historical/manual backups have been moved out of the project root so only active files remain at top level.

### Active Runtime Files (Project Root)
- `lettertrack-data.json` — Live JSON database (`savedAt`, `tables: { users, sessions, letters, audit, syslog, outbox, kv }`).
- `server-state.json` — Non-secret server bookkeeping (`lastPrune`, `hookStart`).
- `uploads/` — Binary letter attachments (`<fid>.<ext>`, up to 25 MB each, served via `/files/<fid>`).
- `backup.json` — Optional secondary backup mirror configuration (`copyTo`).
- `email.sample.json`, `webhook.sample.json`, `gemini.sample.json` — Channel/API templates (copy to `email.json`, `webhook.json`, `gemini.json` to enable).

### Organized Backup Folders (`.backups/`)
- `.backups/auto/` — Rotating automatic snapshots written by `office-server.mjs` every 15 minutes of activity (retains up to 48 snapshots / 30 days).
- `.backups/manual/data/` — Manual and pre-migration JSON data snapshots (moved out of the project root).
- `.backups/manual/code/` — Manual `.bak-*` and dated `index.html` / `handler.mjs` / `office-server.mjs` snapshots.
- `.backups/manual/pre-*` — Grouped pre-optimization snapshot folders.

---

## 2. Normalized Supabase PostgreSQL Schema (`supabase/schema.normalized.sql`)

The existing migration (`supabase/migrations/202611120001_lettertrack.sql`) mirrors the local JSON datastore using `doc jsonb` columns (`letters`, `outbox`) and a catch-all `kv` table (`acc`, `prof`, `em`, `insts`, `set`) so `functions/handler.mjs` can run identically against both `office-server.mjs` and Supabase.

For a fully relational PostgreSQL design, `supabase/schema.normalized.sql` normalizes those JSON blobs into typed tables with foreign keys, constraints, and targeted indexes:

| Current JSON / `kv` Store | Normalized Table(s) | Key Improvements |
| :--- | :--- | :--- |
| `users` + `kv['acc']` + `kv['prof']` | `users`, `user_profiles`, `user_preferences` | Separates auth credentials (`users`) from PII/profile fields (`user_profiles`) and UI/notification settings (`user_preferences`); adds role/status `CHECK` constraints and email index |
| `sessions` | `sessions` | Adds `u` foreign key (`ON DELETE CASCADE`) and `(u)` index |
| `kv['insts']` | `institutions` | Replaces a single JSON string array with unique normalized rows referenced by `letters.institution_id` |
| `kv['set']`, `kv['em']` | `app_settings` | Typed key/value config with `updated_by` foreign key |
| `letters.doc` + `file_uploads` | `letters`, `letter_steps`, `letter_attachments`, `letter_signatures`, `letter_approvals` | Replaces opaque `jsonb` blob with typed columns, foreign keys, and partial indexes for open due dates and pending approvals |
| `audit`, `syslog` | `letter_audit`, `system_log` | Adds foreign keys to `letters` and `users` plus `(letter_id, at desc)` index |
| `outbox.doc` | `notifications` | Promotes read/reminder/email/webhook delivery fields to indexed columns with partial queue indexes (`email_sent = false`, `webhook_sent = false`) |

> **Important:** `supabase/migrations/202611120001_lettertrack.sql` is intentionally preserved untouched because `functions/handler.mjs` and `supabase/import-local-data.mjs` currently query that table layout. Only apply `supabase/schema.normalized.sql` when updating `functions/handler.mjs` to use the relational tables.
