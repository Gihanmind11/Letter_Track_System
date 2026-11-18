create table if not exists public.users (
  u text primary key,
  name text not null,
  hash text not null
);

create table if not exists public.sessions (
  token uuid primary key,
  u text not null,
  dev text not null default '',
  created_at timestamptz not null,
  expires_at timestamptz not null
);

create table if not exists public.letters (
  id text primary key,
  doc jsonb not null,
  updated_at timestamptz,
  updated_by text
);

create table if not exists public.audit (
  id text primary key,
  at timestamptz not null,
  by text not null default '',
  lid text not null default '',
  ref text not null default '',
  t text not null default ''
);

create table if not exists public.syslog (
  id text primary key,
  at timestamptz not null,
  by text not null default '',
  t text not null default ''
);

create table if not exists public.outbox (
  id text primary key,
  at timestamptz not null,
  doc jsonb not null
);

create table if not exists public.kv (
  key text primary key,
  doc jsonb not null,
  updated_at timestamptz,
  updated_by text
);

create table if not exists public.file_uploads (
  fid text primary key,
  token uuid not null,
  created_at timestamptz not null
);

create index if not exists sessions_expiry_idx on public.sessions (expires_at);
create index if not exists letters_updated_idx on public.letters (updated_at);
create index if not exists audit_at_idx on public.audit (at desc);
create index if not exists syslog_at_idx on public.syslog (at desc);
create index if not exists outbox_at_idx on public.outbox (at desc);
create index if not exists file_uploads_owner_idx on public.file_uploads (fid, token, created_at);

alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.letters enable row level security;
alter table public.audit enable row level security;
alter table public.syslog enable row level security;
alter table public.outbox enable row level security;
alter table public.kv enable row level security;
alter table public.file_uploads enable row level security;

revoke all on public.users, public.sessions, public.letters, public.audit, public.syslog,
  public.outbox, public.kv, public.file_uploads from public, anon, authenticated;
grant usage on schema public to service_role;
grant all on public.users, public.sessions, public.letters, public.audit, public.syslog,
  public.outbox, public.kv, public.file_uploads to service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('letter-attachments', 'letter-attachments', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;
