create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.sablas(
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  kind text not null default 'عائلة' check (kind in ('عائلة','فرع','قبيلة')),
  add_policy text not null default 'fam' check (add_policy in ('fam','sup')),
  open boolean not null default true,
  public_on boolean not null default false,
  main_person uuid,
  questions jsonb not null default '[]',
  created_at timestamptz not null default now());
create table public.members(
  id uuid primary key default gen_random_uuid(),
  sabla_id uuid not null references public.sablas on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(name) between 2 and 80),
  relation text not null default '' check (length(relation) <= 120),
  role text not null default 'fam' check (role in ('own','sup','fam')),
  created_at timestamptz not null default now(),
  unique (sabla_id, user_id));
create index on public.members(user_id);
create table public.requests(
  id uuid primary key default gen_random_uuid(),
  sabla_id uuid not null references public.sablas on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(name) between 2 and 80),
  relation text not null check (length(relation) between 1 and 120),
  reference text not null check (length(reference) between 1 and 120),
  status text not null default 'wait' check (status in ('wait','ok','no')),
  created_at timestamptz not null default now());
create unique index on public.requests(sabla_id, user_id) where status = 'wait';
create index on public.requests(user_id);
create table public.people(
  id uuid primary key default gen_random_uuid(),
  sabla_id uuid not null references public.sablas on delete cascade,
  name text not null check (length(name) between 1 and 80),
  sex text not null default 'm' check (sex in ('m','f')),
  alive boolean not null default true,
  kin text check (kin in ('child','spouse','parent')),
  of_id uuid references public.people on delete set null,
  display text not null default 'full' check (display in ('full','name','rel')),
  title text not null default '' check (length(title) <= 200),
  years text not null default '' check (length(years) <= 120),
  intro text not null default '' check (length(intro) <= 2000),
  photo text,
  status text not null default 'wait' check (status in ('wait','ok','back')),
  by_user uuid references auth.users on delete set null,
  by_name text not null default '',
  created_at timestamptz not null default now());
create index on public.people(sabla_id); create index on public.people(of_id); create index on public.people(by_user); create index on public.people(photo);
alter table public.sablas add foreign key (main_person) references public.people on delete set null;
create index on public.sablas(main_person);
create table public.entries(
  id uuid primary key default gen_random_uuid(),
  sabla_id uuid not null references public.sablas on delete cascade,
  type text not null check (type in ('chapter','story','letter','dua','book','voice','text','photo','video','place')),
  person_id uuid references public.people on delete set null,
  place_id uuid references public.entries on delete set null,
  title text not null default '' check (length(title) <= 300),
  body text not null default '' check (length(body) <= 20000),
  file text,
  by_name text not null default '' check (length(by_name) <= 80),
  relation text not null default '' check (length(relation) <= 120),
  know text not null default 'lived' check (know in ('lived','heard','doc','book')),
  source text not null default '' check (length(source) <= 200),
  vis text not null default 'fam' check (vis in ('pub','fam','sup')),
  status text not null default 'wait' check (status in ('wait','ok','back')),
  ord int not null default 0,
  meta jsonb not null default '{}',
  by_user uuid references auth.users on delete set null,
  created_at timestamptz not null default now());
create index on public.entries(sabla_id, type, ord); create index on public.entries(person_id); create index on public.entries(place_id); create index on public.entries(by_user); create index on public.entries(file);
create table public.log(
  id bigint generated always as identity primary key,
  sabla_id uuid not null references public.sablas on delete cascade,
  body text not null, at timestamptz not null default now());
create index on public.log(sabla_id, at desc);
create table private.secrets(
  sabla_id uuid primary key references public.sablas on delete cascade,
  code text not null unique check (code ~ '^\d{6}$'),
  owner_hash text not null unique);
create table private.settings(key text primary key, value text not null);
create table private.attempts(user_id uuid not null, kind text not null, at timestamptz not null default now());
create index on private.attempts(user_id, kind, at);

alter table public.sablas enable row level security; alter table public.members enable row level security;
alter table public.requests enable row level security; alter table public.people enable row level security;
alter table public.entries enable row level security; alter table public.log enable row level security;
alter table private.secrets enable row level security; alter table private.settings enable row level security; alter table private.attempts enable row level security;
revoke all on public.sablas, public.members, public.requests, public.people, public.entries, public.log from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

create function private.lv(s uuid) returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select case role when 'own' then 3 when 'sup' then 2 else 1 end from public.members where sabla_id = s and user_id = (select auth.uid())), 0) $$;
create function private.need(s uuid, n int) returns void language plpgsql stable security definer set search_path = '' as $$
begin if private.lv(s) < n then raise exception 'denied' using errcode = '42501'; end if; end $$;
create function private.may_add(s uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select private.lv(s) >= 2 or (private.lv(s) = 1 and exists (select 1 from public.sablas where id = s and add_policy = 'fam')) $$;
create function private.throttle(k text, n int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'signin' using errcode = '42501'; end if;
  delete from private.attempts where at < now() - interval '1 day';
  if (select count(*) from private.attempts where user_id = auth.uid() and kind = k and at > now() - interval '1 hour') >= n then raise exception 'slow' using errcode = 'P0001'; end if;
  insert into private.attempts(user_id, kind) values (auth.uid(), k);
end $$;
create function private.note(s uuid, t text) returns void language sql security definer set search_path = '' as $$ insert into public.log(sabla_id, body) values (s, t) $$;
create function private.fresh_code() returns text language plpgsql volatile security definer set search_path = '' as $$
declare c text; b bytea; begin loop b := extensions.gen_random_bytes(4);
  c := (100000 + ((get_byte(b,0)::bigint*16777216 + get_byte(b,1)*65536 + get_byte(b,2)*256 + get_byte(b,3)) % 900000))::text;
  exit when not exists (select 1 from private.secrets where code = c); end loop; return c; end $$;
create function private.fresh_key() returns text language plpgsql volatile security definer set search_path = '' as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(32); r text := ''; i int := 0; n int := 0; v int;
begin while n < 16 loop if i > 31 then b := extensions.gen_random_bytes(32); i := 0; end if; v := get_byte(b, i); i := i + 1;
  if v < 248 then r := r || substr(a, v % 31 + 1, 1); n := n + 1; end if; end loop; return r; end $$;
create function private.h(t text) returns text language sql immutable set search_path = '' as $$ select encode(extensions.digest(upper(regexp_replace(t, '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex') $$;
create function private.can_read_file(f text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.entries e where (e.file = f or coalesce(e.meta->'files', '[]'::jsonb) ? f)
      and (private.lv(e.sabla_id) >= 2 or (private.lv(e.sabla_id) = 1 and ((e.status = 'ok' and e.vis in ('fam','pub')) or e.by_user = (select auth.uid())))
        or (e.status = 'ok' and e.vis = 'pub' and exists (select 1 from public.sablas s where s.id = e.sabla_id and s.public_on))))
    or exists (select 1 from public.people p where p.photo = f
      and (private.lv(p.sabla_id) >= 2 or (private.lv(p.sabla_id) = 1 and ((p.status = 'ok' and p.display = 'full') or p.by_user = (select auth.uid()))))) $$;
create function private.folder(n text) returns uuid language plpgsql immutable set search_path = '' as $$ begin return split_part(n, '/', 1)::uuid; exception when others then return null; end $$;
grant usage on schema private to anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.can_read_file(text), private.folder(text), private.lv(uuid), private.may_add(uuid) to anon, authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('media','media',false,52428800,array['image/jpeg','image/png','image/webp','audio/*','video/*']);
create policy "media read" on storage.objects for select to anon, authenticated using (bucket_id = 'media' and private.can_read_file(name));
create policy "media add" on storage.objects for insert to authenticated with check (bucket_id = 'media' and private.may_add(private.folder(name)));
create policy "media delete" on storage.objects for delete to authenticated using (bucket_id = 'media' and (private.lv(private.folder(name)) >= 2 or (owner_id = (select auth.uid())::text and private.lv(private.folder(name)) = 1)));
