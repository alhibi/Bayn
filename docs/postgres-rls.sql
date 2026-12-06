-- BAYN — PostgreSQL reference schema policies.
--
-- This file is NOT executed by the running application. The shipped server uses
-- SQLite (node:sqlite) with server-side authorization plus the two-seat trigger.
-- It is provided for a PostgreSQL port where RLS should be the last line of
-- defence. The application must still scope every query by the home resolved
-- from the session; RLS alone is not a substitute for route authorization.
--
-- Pattern: the API opens a transaction per request and runs
--   SELECT set_config('app.user_id', $1, true);
-- before touching tenant tables. Policies read that setting.

create extension if not exists pgcrypto;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text not null,
  password_hash text not null,
  locale text not null default 'en' check (locale in ('en', 'ar')),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table homes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table home_members (
  home_id uuid not null references homes(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (home_id, user_id),
  unique (user_id) -- one home per account
);

create table invitations (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references homes(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references users(id)
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references homes(id) on delete cascade,
  sender_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('text', 'voice', 'system')),
  body text,
  client_id text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (home_id, client_id)
);

create table gifts (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references homes(id) on delete cascade,
  from_id uuid not null references users(id) on delete cascade,
  to_id uuid not null references users(id) on delete cascade,
  kind text not null,
  note text,
  room text not null,
  nav text not null,
  created_at timestamptz not null default now(),
  opened_at timestamptz
);

create table memories (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references homes(id) on delete cascade,
  created_by uuid not null references users(id) on delete cascade,
  title text not null,
  body text,
  room text,
  message_id uuid,
  created_at timestamptz not null default now()
);

create table wishlist (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references homes(id) on delete cascade,
  created_by uuid not null references users(id) on delete cascade,
  title text not null,
  category text not null,
  notes text,
  status text not null default 'open' check (status in ('open', 'done', 'archived')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table rituals (
  id uuid primary key default gen_random_uuid(),
  home_id uuid not null references homes(id) on delete cascade,
  kind text not null,
  period_key text not null,
  prompt text not null,
  created_at timestamptz not null default now(),
  unique (home_id, kind, period_key)
);

create table ritual_entries (
  ritual_id uuid not null references rituals(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  text text not null,
  at timestamptz not null default now(),
  primary key (ritual_id, user_id)
);

create table member_activity (
  user_id uuid primary key references users(id) on delete cascade,
  home_id uuid not null references homes(id) on delete cascade,
  key text,
  label text,
  minutes integer,
  visibility text not null default 'shared',
  started_at timestamptz
);

-- The database-level two-seat rule, mirroring the SQLite trigger.
create or replace function enforce_two_members() returns trigger
language plpgsql as $$
begin
  if (select count(*) from home_members where home_id = new.home_id) >= 2 then
    raise exception 'home_full' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger home_members_max_two
before insert on home_members
for each row execute function enforce_two_members();

-- Membership helper. SECURITY DEFINER so policies can check without exposing rows.
create or replace function is_home_member(target_home uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from home_members
    where home_id = target_home
      and user_id = nullif(current_setting('app.user_id', true), '')::uuid
  );
$$;

alter table users enable row level security;
alter table homes enable row level security;
alter table home_members enable row level security;
alter table invitations enable row level security;
alter table messages enable row level security;
alter table gifts enable row level security;
alter table memories enable row level security;
alter table wishlist enable row level security;
alter table rituals enable row level security;
alter table ritual_entries enable row level security;
alter table member_activity enable row level security;

create policy users_self on users
  using (id = nullif(current_setting('app.user_id', true), '')::uuid)
  with check (id = nullif(current_setting('app.user_id', true), '')::uuid);

create policy homes_member_read on homes
  for select using (is_home_member(id));
create policy homes_member_update on homes
  for update using (is_home_member(id)) with check (is_home_member(id));

create policy members_read on home_members
  for select using (is_home_member(home_id));

create policy messages_member_all on messages
  for all using (is_home_member(home_id)) with check (is_home_member(home_id));
create policy gifts_member_all on gifts
  for all using (is_home_member(home_id)) with check (is_home_member(home_id));
create policy memories_member_all on memories
  for all using (is_home_member(home_id)) with check (is_home_member(home_id));
create policy wishlist_member_all on wishlist
  for all using (is_home_member(home_id)) with check (is_home_member(home_id));
create policy rituals_member_all on rituals
  for all using (is_home_member(home_id)) with check (is_home_member(home_id));
create policy ritual_entries_member_all on ritual_entries
  for all using (
    exists (select 1 from rituals r where r.id = ritual_id and is_home_member(r.home_id))
  ) with check (
    exists (select 1 from rituals r where r.id = ritual_id and is_home_member(r.home_id))
  );
create policy activity_member_all on member_activity
  for all using (is_home_member(home_id)) with check (is_home_member(home_id));

-- Invitations are intentionally service-role only: browser clients preview them
-- through a rate-limited endpoint that returns only home name + inviter name.
-- Do not grant select on token_hash to anon/authenticated roles.

-- Defense in depth: users may not change their own home membership directly.
revoke insert, update, delete on home_members from authenticated;
