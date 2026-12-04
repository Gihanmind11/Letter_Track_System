-- LetterTrack Normalized PostgreSQL Schema (Supabase Reference Design)
--
-- Note: The currently deployed migration (supabase/migrations/202611120001_lettertrack.sql)
-- mirrors the local JSON store with doc/kv jsonb blobs to keep parity with functions/handler.mjs
-- and office-server.mjs. Use this schema when migrating to a fully relational PostgreSQL backend
-- and updating functions/handler.mjs to query normalized tables.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper trigger for automatic updated_at timestamps
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Users, profiles, preferences, and sessions
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  u text primary key,
  name text not null,
  hash text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  updated_at timestamptz not null default now()
);

create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

create table if not exists public.user_profiles (
  u text primary key references public.users(u) on delete cascade,
  full_name text not null default '',
  designation text not null default '',
  phone text not null default '',
  email text not null default '',
  staff_id text not null default '',
  office text not null default '',
  bio text not null default '',
  responsible_for text not null default '',
  cover_color text not null default '',
  cover_img text,
  signature_img text,
  photo_img text,
  updated_at timestamptz not null default now()
);

create index if not exists user_profiles_email_idx
  on public.user_profiles (lower(email))
  where email <> '';

create trigger user_profiles_set_updated_at
before update on public.user_profiles
for each row execute function public.set_updated_at();

-- Replaces the per-user entries inside kv['acc']
create table if not exists public.user_preferences (
  u text primary key references public.users(u) on delete cascade,
  permissions jsonb not null default '{}'::jsonb,
  alert_prefs jsonb not null default '{}'::jsonb,
  notification_prefs jsonb not null default '{}'::jsonb,
  extra jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create trigger user_preferences_set_updated_at
before update on public.user_preferences
for each row execute function public.set_updated_at();

create table if not exists public.sessions (
  token uuid primary key default gen_random_uuid(),
  u text not null references public.users(u) on delete cascade,
  dev text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_idx on public.sessions (u);
create index if not exists sessions_expiry_idx on public.sessions (expires_at);

-- ---------------------------------------------------------------------------
-- 2. Reference lists & system settings (replaces kv['insts'], kv['set'], kv['em'])
-- ---------------------------------------------------------------------------
create table if not exists public.institutions (
  id bigint generated always as identity primary key,
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text references public.users(u) on delete set null
);

create trigger app_settings_set_updated_at
before update on public.app_settings
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Letters and child entities (replaces letters.doc jsonb & file_uploads)
-- ---------------------------------------------------------------------------
create table if not exists public.letters (
  id text primary key,
  ref text not null unique,
  serial text unique,
  ref_no text not null default '',
  type text not null default 'Incoming' check (type in ('Incoming', 'Outgoing')),
  section text not null,
  subject text not null,
  institution_id bigint references public.institutions(id) on delete set null,
  institution_name text not null default '',
  assigned_to text not null references public.users(u) on delete restrict,
  via text[] not null default '{}',
  status text not null default 'Created' check (status in ('Created', 'In Review', 'Approved', 'Closed')),
  received_at timestamptz not null,
  due_at timestamptz not null,
  closed_at timestamptz,
  linked_letter_id text references public.letters(id) on delete set null,

  -- Approval state
  approver_u text references public.users(u) on delete set null,
  approval_status text check (approval_status in ('Pending', 'Approved', 'Rejected')),
  approval_note text not null default '',
  approved_at timestamptz,
  completed_at timestamptz,
  no_final_note text not null default '',

  -- Return / undeliverable state
  returned_reason text,
  returned_by text references public.users(u) on delete set null,
  returned_at timestamptz,

  -- Server reminder & dispatch markers
  due_notified boolean not null default false,
  overdue_notified boolean not null default false,
  mail_signed_by text,
  mail_signed_at timestamptz,
  sms_sent_by text,
  sms_sent_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text references public.users(u) on delete set null
);

create index if not exists letters_assigned_status_idx
  on public.letters (assigned_to, status);
create index if not exists letters_section_status_idx
  on public.letters (section, status);
create index if not exists letters_open_due_idx
  on public.letters (due_at)
  where status <> 'Closed';
create index if not exists letters_approver_pending_idx
  on public.letters (approver_u)
  where approval_status = 'Pending';
create index if not exists letters_updated_idx
  on public.letters (updated_at desc);

create trigger letters_set_updated_at
before update on public.letters
for each row execute function public.set_updated_at();

create table if not exists public.letter_steps (
  id bigint generated always as identity primary key,
  letter_id text not null references public.letters(id) on delete cascade,
  step_text text not null,
  created_by text references public.users(u) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists letter_steps_letter_idx
  on public.letter_steps (letter_id, created_at);

create table if not exists public.letter_attachments (
  fid text primary key,
  letter_id text references public.letters(id) on delete cascade,
  original_name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  uploaded_by_u text references public.users(u) on delete set null,
  upload_token uuid,
  created_at timestamptz not null default now()
);

create index if not exists letter_attachments_letter_idx
  on public.letter_attachments (letter_id);
create index if not exists letter_attachments_pending_idx
  on public.letter_attachments (fid, upload_token, created_at)
  where letter_id is null;

create table if not exists public.letter_signatures (
  id bigint generated always as identity primary key,
  letter_id text not null references public.letters(id) on delete cascade,
  signed_by text not null,
  role_label text not null default '',
  signed_at timestamptz not null default now()
);

create index if not exists letter_signatures_letter_idx
  on public.letter_signatures (letter_id, signed_at);

create table if not exists public.letter_approvals (
  id bigint generated always as identity primary key,
  letter_id text not null references public.letters(id) on delete cascade,
  approver_u text references public.users(u) on delete set null,
  decision text not null check (decision in ('Pending', 'Approved', 'Rejected')),
  note text not null default '',
  decided_at timestamptz not null default now()
);

create index if not exists letter_approvals_letter_idx
  on public.letter_approvals (letter_id, decided_at desc);

-- ---------------------------------------------------------------------------
-- 4. Audit & system logs
-- ---------------------------------------------------------------------------
create table if not exists public.letter_audit (
  id text primary key,
  letter_id text references public.letters(id) on delete cascade,
  ref text not null default '',
  actor_u text references public.users(u) on delete set null,
  actor_name text not null default '',
  action_text text not null,
  at timestamptz not null default now()
);

create index if not exists letter_audit_at_idx on public.letter_audit (at desc);
create index if not exists letter_audit_letter_idx on public.letter_audit (letter_id, at desc);

create table if not exists public.system_log (
  id text primary key,
  actor_u text references public.users(u) on delete set null,
  actor_name text not null default '',
  message text not null,
  at timestamptz not null default now()
);

create index if not exists system_log_at_idx on public.system_log (at desc);

-- ---------------------------------------------------------------------------
-- 5. Notifications & multi-channel delivery state (replaces outbox.doc jsonb)
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id text primary key,
  recipient_u text not null references public.users(u) on delete cascade,
  letter_id text references public.letters(id) on delete set null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),

  -- In-app read & reminder tracking
  seen_at timestamptz,
  is_read boolean not null default false,
  read_at timestamptz,
  reminders_sent integer not null default 0 check (reminders_sent >= 0),
  last_reminded_at timestamptz,

  -- Email delivery queue
  email_sent boolean not null default false,
  email_sent_at timestamptz,
  email_attempts integer not null default 0 check (email_attempts >= 0),
  email_next_try timestamptz,
  email_error text,
  email_skip_reason text,

  -- Messenger webhook delivery queue
  webhook_sent boolean not null default false,
  webhook_sent_at timestamptz,
  webhook_attempts integer not null default 0 check (webhook_attempts >= 0),
  webhook_next_try timestamptz,
  webhook_error text,
  webhook_skip_reason text
);

create index if not exists notifications_recipient_unread_idx
  on public.notifications (recipient_u, is_read, created_at desc);
create index if not exists notifications_email_queue_idx
  on public.notifications (created_at)
  where email_sent = false and email_attempts < 5;
create index if not exists notifications_webhook_queue_idx
  on public.notifications (created_at)
  where webhook_sent = false and webhook_attempts < 5;

-- ---------------------------------------------------------------------------
-- 6. Row-Level Security & Storage Bucket
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.user_profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.sessions enable row level security;
alter table public.institutions enable row level security;
alter table public.app_settings enable row level security;
alter table public.letters enable row level security;
alter table public.letter_steps enable row level security;
alter table public.letter_attachments enable row level security;
alter table public.letter_signatures enable row level security;
alter table public.letter_approvals enable row level security;
alter table public.letter_audit enable row level security;
alter table public.system_log enable row level security;
alter table public.notifications enable row level security;

revoke all on
  public.users, public.user_profiles, public.user_preferences, public.sessions,
  public.institutions, public.app_settings, public.letters, public.letter_steps,
  public.letter_attachments, public.letter_signatures, public.letter_approvals,
  public.letter_audit, public.system_log, public.notifications
from public, anon, authenticated;

grant usage on schema public to service_role;
grant all on
  public.users, public.user_profiles, public.user_preferences, public.sessions,
  public.institutions, public.app_settings, public.letters, public.letter_steps,
  public.letter_attachments, public.letter_signatures, public.letter_approvals,
  public.letter_audit, public.system_log, public.notifications
to service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('letter-attachments', 'letter-attachments', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;
