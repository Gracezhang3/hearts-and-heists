-- Hearts & Heists: database setup.
-- Paste this whole file into Supabase -> SQL Editor -> New query -> Run.
-- Built for a fresh project. Re-running it is safe.

create extension if not exists pgcrypto;

-- =========================================================
-- Players
-- =========================================================
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  name        text not null default 'Player',
  partner_id  uuid references public.profiles(id) on delete set null,
  pair_code   text unique not null default upper(substr(md5(random()::text), 1, 6)),
  tokens      integer not null default 0 check (tokens >= 0),
  wishlist    jsonb not null default '[]'::jsonb,
  avatar      text not null default '😎',
  color       text not null default '#ff4f9a',
  tagline     text,
  avatar_path text,
  intro_note  text,
  created_at  timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data->>'name', ''), 'Player'))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_partner() returns uuid
language sql stable security definer set search_path = public as $$
  select partner_id from public.profiles where id = auth.uid()
$$;

create or replace function public.pair_with(code text) returns void
language plpgsql security definer set search_path = public as $$
declare other uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into other from public.profiles where pair_code = upper(trim(code));
  if other is null then raise exception 'No player has that code'; end if;
  if other = auth.uid() then raise exception 'That is your own code'; end if;
  if exists (select 1 from public.profiles where id = other and partner_id is not null and partner_id <> auth.uid()) then
    raise exception 'That player is already paired with someone';
  end if;
  update public.profiles set partner_id = other where id = auth.uid();
  update public.profiles set partner_id = auth.uid() where id = other;
end $$;

alter table public.profiles enable row level security;
drop policy if exists "see me and my partner" on public.profiles;
create policy "see me and my partner" on public.profiles for select
  using (id = auth.uid() or id = public.my_partner());
drop policy if exists "edit myself" on public.profiles;
create policy "edit myself" on public.profiles for update using (id = auth.uid());
-- Tokens and pairing can only change through the game functions below.
revoke update on public.profiles from authenticated, anon;
grant update (name, wishlist, avatar, color, tagline, avatar_path, intro_note) on public.profiles to authenticated;

-- =========================================================
-- Missions
-- =========================================================
create table if not exists public.missions (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  from_id       uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  to_id         uuid not null references public.profiles(id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 120),
  briefing      text,
  stars         integer not null default 1 check (stars between 1 and 5),
  tokens        integer not null default 100 check (tokens between 0 and 100000),
  place_name    text,
  lat           double precision,
  lng           double precision,
  radius_m      integer not null default 150,
  due_at        timestamptz,
  reward_title  text,
  status        text not null default 'active' check (status in ('active', 'submitted', 'completed')),
  evidence_note text,
  evidence_path text,
  evidence_lat  double precision,
  evidence_lng  double precision,
  gps_verified  boolean not null default false,
  submitted_at  timestamptz,
  completed_at  timestamptz,
  feedback      text
);
alter table public.missions enable row level security;
drop policy if exists "players see their missions" on public.missions;
create policy "players see their missions" on public.missions for select using (auth.uid() in (from_id, to_id));
drop policy if exists "send to partner" on public.missions;
create policy "send to partner" on public.missions for insert with check (from_id = auth.uid() and to_id = public.my_partner());
drop policy if exists "players update their missions" on public.missions;
create policy "players update their missions" on public.missions for update using (auth.uid() in (from_id, to_id));
drop policy if exists "sender cancels" on public.missions;
create policy "sender cancels" on public.missions for delete using (from_id = auth.uid() and status <> 'completed');

create or replace function public.missions_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.from_id <> old.from_id or new.to_id <> old.to_id or new.tokens <> old.tokens then
    raise exception 'That part of a mission cannot be changed';
  end if;
  if old.status = 'completed' then raise exception 'This mission is already complete'; end if;
  if new.status is distinct from old.status then
    if new.status = 'submitted' and auth.uid() <> old.to_id then
      raise exception 'Only the player on the mission can submit evidence';
    end if;
    if new.status = 'completed' and (auth.uid() <> old.from_id or old.status <> 'submitted') then
      raise exception 'Only the sender can approve, after evidence is in';
    end if;
    if new.status = 'active' and auth.uid() <> old.from_id then
      raise exception 'Only the sender can send a mission back';
    end if;
    if new.status = 'completed' then
      update public.profiles set tokens = tokens + coalesce(new.tokens, 0) where id = new.to_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists missions_rules on public.missions;
create trigger missions_rules before update on public.missions for each row execute function public.missions_rules();

create table if not exists public.mission_secrets (
  mission_id uuid primary key references public.missions(id) on delete cascade,
  secret     text not null
);
alter table public.mission_secrets enable row level security;
drop policy if exists "read mission secret" on public.mission_secrets;
create policy "read mission secret" on public.mission_secrets for select using (
  exists (select 1 from public.missions m where m.id = mission_id
          and (m.from_id = auth.uid() or (m.to_id = auth.uid() and m.status = 'completed'))));
drop policy if exists "write mission secret" on public.mission_secrets;
create policy "write mission secret" on public.mission_secrets for insert with check (
  exists (select 1 from public.missions m where m.id = mission_id and m.from_id = auth.uid()));

-- =========================================================
-- Memory Lane: hidden spots with photos + a note
-- =========================================================
create table if not exists public.memories (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  from_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  to_id      uuid not null references public.profiles(id) on delete cascade,
  hint       text not null,                -- what they see before finding it
  date_label text,
  lat        double precision not null,
  lng        double precision not null,
  radius_m   integer not null default 200,
  question   text,                         -- optional: answer it to unlock from home
  tokens     integer not null default 100 check (tokens between 0 and 100000),
  found_at   timestamptz,
  found_via  text
);
alter table public.memories enable row level security;
drop policy if exists "players see their memories" on public.memories;
create policy "players see their memories" on public.memories for select using (auth.uid() in (from_id, to_id));
drop policy if exists "hide memory for partner" on public.memories;
create policy "hide memory for partner" on public.memories for insert with check (from_id = auth.uid() and to_id = public.my_partner());
drop policy if exists "remove own memory" on public.memories;
create policy "remove own memory" on public.memories for delete using (from_id = auth.uid());

create table if not exists public.memory_secrets (
  memory_id   uuid primary key references public.memories(id) on delete cascade,
  title       text not null,
  note        text,
  answer      text,
  photo_paths text[] not null default '{}'
);
alter table public.memory_secrets enable row level security;
drop policy if exists "read memory when found" on public.memory_secrets;
create policy "read memory when found" on public.memory_secrets for select using (
  exists (select 1 from public.memories m where m.id = memory_id
          and (m.from_id = auth.uid() or (m.to_id = auth.uid() and m.found_at is not null))));
drop policy if exists "write memory secret" on public.memory_secrets;
create policy "write memory secret" on public.memory_secrets for insert with check (
  exists (select 1 from public.memories m where m.id = memory_id and m.from_id = auth.uid()));

create or replace function public.norm_txt(t text) returns text language sql immutable as $$
  select regexp_replace(lower(coalesce(t, '')), '[[:space:][:punct:]]', '', 'g')
$$;

-- Unlock by being there (GPS), by answering the question, or by just opening it if there's no question.
create or replace function public.unlock_memory(mid uuid, guess text, lat double precision, lng double precision) returns text
language plpgsql security definer set search_path = public as $$
declare m public.memories; s public.memory_secrets; d double precision; via text;
begin
  select * into m from public.memories where id = mid and to_id = auth.uid() for update;
  if not found then raise exception 'Memory not found'; end if;
  if m.found_at is not null then return 'already'; end if;
  select * into s from public.memory_secrets where memory_id = mid;
  if lat is not null and lng is not null then
    d := 2 * 6371000 * asin(sqrt(power(sin(radians(lat - m.lat) / 2), 2)
         + cos(radians(m.lat)) * cos(radians(lat)) * power(sin(radians(lng - m.lng) / 2), 2)));
    if d <= m.radius_m + 30 then via := 'gps'; end if;
  end if;
  if via is null and s.answer is not null and guess is not null and exists (
       select 1 from unnest(string_to_array(s.answer, '/')) a
       where public.norm_txt(a) <> '' and position(public.norm_txt(a) in public.norm_txt(guess)) > 0) then
    via := 'answer';
  end if;
  if via is null and s.answer is null and lat is null then via := 'open'; end if;
  if via is null then
    if s.answer is not null then raise exception 'Not quite! Try again 💭'; end if;
    raise exception 'Get closer to unlock this one';
  end if;
  update public.memories set found_at = now(), found_via = via where id = mid;
  update public.profiles set tokens = tokens + m.tokens where id = auth.uid();
  return via;
end $$;

-- =========================================================
-- Gift shop: IOUs, treats, dates, gift cards, locked surprises
-- =========================================================
create table if not exists public.rewards (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  from_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  to_id       uuid not null references public.profiles(id) on delete cascade,
  kind        text not null default 'custom' check (kind in ('iou', 'food', 'date', 'giftcard', 'locked', 'custom')),
  title       text not null check (char_length(title) between 1 and 120),
  description text,
  cost        integer not null default 0 check (cost between 0 and 100000),
  status      text not null default 'available' check (status in ('available', 'bought', 'used')),
  bought_at   timestamptz,
  used_at     timestamptz
);
alter table public.rewards enable row level security;
drop policy if exists "players see their gifts" on public.rewards;
create policy "players see their gifts" on public.rewards for select using (auth.uid() in (from_id, to_id));
drop policy if exists "stock partner shop" on public.rewards;
create policy "stock partner shop" on public.rewards for insert with check (from_id = auth.uid() and to_id = public.my_partner());
drop policy if exists "remove unsold gift" on public.rewards;
create policy "remove unsold gift" on public.rewards for delete using (from_id = auth.uid() and status = 'available');

create table if not exists public.reward_secrets (
  reward_id   uuid primary key references public.rewards(id) on delete cascade,
  secret      text,
  photo_paths text[] not null default '{}'
);
alter table public.reward_secrets enable row level security;
drop policy if exists "read gift when unlocked" on public.reward_secrets;
create policy "read gift when unlocked" on public.reward_secrets for select using (
  exists (select 1 from public.rewards r where r.id = reward_id
          and (r.from_id = auth.uid() or (r.to_id = auth.uid() and r.status <> 'available'))));
drop policy if exists "write gift secret" on public.reward_secrets;
create policy "write gift secret" on public.reward_secrets for insert with check (
  exists (select 1 from public.rewards r where r.id = reward_id and r.from_id = auth.uid()));

create or replace function public.buy_reward(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rewards; bal integer;
begin
  select * into r from public.rewards where id = rid and to_id = auth.uid() for update;
  if not found then raise exception 'Gift not found'; end if;
  if r.status <> 'available' then raise exception 'You already have this one'; end if;
  select tokens into bal from public.profiles where id = auth.uid() for update;
  if bal < r.cost then raise exception 'Not enough tokens yet. Finish more missions!'; end if;
  update public.profiles set tokens = tokens - r.cost where id = auth.uid();
  update public.rewards set status = 'bought', bought_at = now() where id = rid;
end $$;

create or replace function public.use_reward(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.rewards set status = 'used', used_at = now()
  where id = rid and to_id = auth.uid() and status = 'bought';
  if not found then raise exception 'This gift cannot be redeemed'; end if;
end $$;

-- =========================================================
-- Photo storage
--   evidence: mission proof + avatars (visible to both of you)
--   vault:    memory + gift photos (only visible once unlocked)
-- =========================================================
insert into storage.buckets (id, name, public) values ('evidence', 'evidence', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('vault', 'vault', false) on conflict (id) do nothing;

drop policy if exists "upload own photos" on storage.objects;
create policy "upload own photos" on storage.objects for insert to authenticated
  with check (bucket_id in ('evidence', 'vault') and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "view couple evidence" on storage.objects;
create policy "view couple evidence" on storage.objects for select to authenticated using (
  bucket_id = 'evidence' and (storage.foldername(name))[1] in (auth.uid()::text, public.my_partner()::text));

-- The secret tables' own rules decide visibility: a photo is readable once its memory/gift is.
drop policy if exists "view unlocked vault" on storage.objects;
create policy "view unlocked vault" on storage.objects for select to authenticated using (
  bucket_id = 'vault' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.memory_secrets s where ('vault/' || name) = any (s.photo_paths))
    or exists (select 1 from public.reward_secrets s where ('vault/' || name) = any (s.photo_paths))
  ));

-- =========================================================
-- Push notifications: one row per phone/browser that said yes
-- =========================================================
create table if not exists public.push_subscriptions (
  endpoint     text primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  subscription jsonb not null,
  created_at   timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "manage own devices" on public.push_subscriptions;
create policy "manage own devices" on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- =========================================================
-- Live sync
-- =========================================================
do $$ declare t text; begin
  foreach t in array array['missions', 'memories', 'rewards', 'profiles'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

-- =========================================================
-- Access for signed-in players
-- =========================================================
-- Lets signed-in players use the game tables. The privacy rules (row-level security)
-- in schema.sql still decide which rows each player can see. Safe to re-run.
grant usage on schema public to authenticated, service_role;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.missions to authenticated;
grant select, insert, delete on public.memories, public.rewards to authenticated;
grant select, insert on public.mission_secrets, public.memory_secrets, public.reward_secrets to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant execute on function public.my_partner(), public.pair_with(text), public.norm_txt(text),
  public.unlock_memory(uuid, text, double precision, double precision),
  public.buy_reward(uuid), public.use_reward(uuid) to authenticated;
-- For the notification sender.
grant select on public.profiles to service_role;
grant select, delete on public.push_subscriptions to service_role;

select bool_and(has_table_privilege('authenticated', 'public.' || t, 'select'))
   and bool_and(relrowsecurity) as ready
from unnest(array['profiles','missions','mission_secrets','memories','memory_secrets',
                  'rewards','reward_secrets','push_subscriptions']) t
join pg_class c on c.oid = ('public.' || t)::regclass;
