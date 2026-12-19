-- A supervisor puts, replaces or removes the round picture of a name already in the tree.
create function public.set_person_photo(p_id uuid, p_file text) returns text language plpgsql security definer set search_path = '' as $$
declare s uuid; h boolean; old text;
begin
  select sabla_id, secret, photo into s, h, old from public.people where id = p_id;
  perform private.need(s, case when h then 3 else 2 end);
  update public.people set photo = private.own_file(s, p_file) where id = p_id;
  insert into public.log(sabla_id, body, secret) values (s, 'تغيّرت صورة في الشجرة', h);
  return old;
end $$;
revoke execute on function public.set_person_photo(uuid, text) from public, anon;
grant execute on function public.set_person_photo(uuid, text) to authenticated;

-- A deleted picture must really leave the store: whoever may delete a file can see it once nothing shows it any more.
create function private.orphan(f text) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.people where photo = f) and not exists (select 1 from public.entries where file = f or coalesce(meta->'files', '[]'::jsonb) ? f) $$;
revoke execute on function private.orphan(text) from public, anon;
grant execute on function private.orphan(text) to authenticated;
create policy "media tidy" on storage.objects for select to authenticated using (bucket_id = 'media' and private.orphan(name) and (private.lv(private.folder(name)) >= 2 or (owner_id = (select auth.uid())::text and private.lv(private.folder(name)) = 1)));

-- Grandchildren whose parent is not in the tree yet. gap: 1 grandchild, 2 child of a grandson, 3 child of a granddaughter.
alter table public.people add column gap int not null default 0 check (gap between 0 and 3);
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.load_sabla(uuid)'::regprocedure);
  n := replace(d, $q$'kin', case when p.of_id = any(hid)$q$, $q$'gap', p.gap, 'kin', case when p.of_id = any(hid)$q$);
  if n = d then raise exception 'load_sabla not changed'; end if; execute n;
  d := pg_get_functiondef('public.add_person(uuid,jsonb)'::regprocedure);
  n := replace(replace(d, 'alive, kin, of_id, display', 'alive, kin, of_id, gap, display'), $q$else p->>'kin' end, o, p->>'display'$q$, $q$else p->>'kin' end, o, case when o is null or p->>'kin' <> 'child' then 0 else coalesce((p->>'gap')::int, 0) end, p->>'display'$q$);
  if n = d or position('(p->>''gap'')' in n) = 0 then raise exception 'add_person not changed'; end if; execute n;
end $do$;

-- Once the missing parent is in the tree, join the grandchild to him.
create function public.link_person(p_id uuid, p_of uuid) returns void language plpgsql security definer set search_path = '' as $$
declare x public.people; y public.people; up uuid := p_of; i int := 0;
begin
  select * into x from public.people where id = p_id; select * into y from public.people where id = p_of;
  perform private.need(x.sabla_id, case when x.secret or y.secret then 3 else 2 end);
  if y.id is null or y.sabla_id <> x.sabla_id or x.gap = 0 then raise exception 'denied' using errcode = '42501'; end if;
  while up is not null and i < 60 loop
    if up = p_id then raise exception 'denied' using errcode = '42501'; end if;
    select of_id into up from public.people where id = up; i := i + 1;
  end loop;
  update public.people set of_id = p_of, kin = 'child', gap = 0 where id = p_id;
  insert into public.log(sabla_id, body, secret) values (x.sabla_id, 'وُصل ' || x.name || ' بوالده في الشجرة', x.secret or y.secret);
end $$;
revoke execute on function public.link_person(uuid, uuid) from public, anon;
grant execute on function public.link_person(uuid, uuid) to authenticated;

-- Card colour in the tree. Supervisors colour any card; a member colours the living and whoever he added.
alter table public.people add column color text not null default '' check (color in ('','white','green','blue','wine','brown','purple','gold','sky','rose'));
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.load_sabla(uuid)'::regprocedure);
  n := replace(d, $q$'gap', p.gap,$q$, $q$'gap', p.gap, 'color', p.color,$q$); if n = d then raise exception 'load_sabla not changed'; end if; execute n;
  d := pg_get_functiondef('public.add_person(uuid,jsonb)'::regprocedure);
  n := replace(replace(d, 'of_id, gap, display', 'of_id, gap, color, display'), $q$, 0) end, p->>'display'$q$, $q$, 0) end, coalesce(p->>'color', ''), p->>'display'$q$);
  if n = d or position('''color''' in n) = 0 then raise exception 'add_person not changed'; end if; execute n;
end $do$;
create function public.set_color(p_id uuid, p_color text) returns void language plpgsql security definer set search_path = '' as $$
declare x public.people; l int; who text;
begin
  select * into x from public.people where id = p_id; l := private.lv(x.sabla_id);
  if l < 1 or not (l >= 3 or (l = 2 and not x.secret) or x.by_user = auth.uid() or (x.alive and x.status = 'ok' and not x.secret)) is true then raise exception 'denied' using errcode = '42501'; end if;
  update public.people set color = p_color where id = p_id;
  select name into who from public.members where sabla_id = x.sabla_id and user_id = auth.uid();
  insert into public.log(sabla_id, body, secret) values (x.sabla_id, who || ' غيّر لون بطاقة ' || x.name, true);
end $$;
revoke execute on function public.set_color(uuid, text) from public, anon;
grant execute on function public.set_color(uuid, text) to authenticated;
