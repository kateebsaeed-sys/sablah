-- The only doors into the data. Every function checks the caller's role itself.
create function public.my_sablas() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'in', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'role', m.role, 'me', m.name) order by m.created_at) from public.members m join public.sablas s on s.id = m.sabla_id where m.user_id = auth.uid()), '[]'),
    'asked', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'name', r.name) order by r.created_at desc) from public.requests r where r.user_id = auth.uid() and not exists (select 1 from public.members m where m.user_id = r.user_id and m.sabla_id = r.sabla_id)), '[]')) $$;

create function public.load_sabla(p_sabla uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l int := private.lv(p_sabla); u uuid := auth.uid();
begin
  if l < 1 then raise exception 'denied' using errcode = '42501'; end if;
  return jsonb_build_object('lv', l,
    'sabla', (select to_jsonb(s) from public.sablas s where id = p_sabla),
    'me', (select jsonb_build_object('id', id, 'name', name, 'relation', relation) from public.members where sabla_id = p_sabla and user_id = u),
    'code', case when l >= 2 then (select code from private.secrets where sabla_id = p_sabla) end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'relation', relation, 'role', role) order by created_at), '[]') from public.members where sabla_id = p_sabla),
    'requests', case when l >= 2 then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'relation', relation, 'reference', reference, 'at', created_at) order by created_at), '[]') from public.requests where sabla_id = p_sabla and status = 'wait') else '[]' end,
    'log', case when l >= 2 then (select coalesce(jsonb_agg(x), '[]') from (select body, at from public.log where sabla_id = p_sabla order by at desc, id desc limit 30) x) else '[]' end,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'sex', p.sex, 'alive', p.alive, 'kin', p.kin, 'of', p.of_id, 'display', p.display, 'status', p.status, 'by', p.by_name, 'mine', coalesce(p.by_user = u, false), 'at', p.created_at,
        'name', case when v.full_ok then p.name end, 'title', case when v.full_ok then p.title else '' end, 'years', case when v.full_ok then p.years else '' end, 'intro', case when v.full_ok then p.intro else '' end,
        'photo', case when p.display = 'full' or l >= 2 or p.by_user = u then p.photo end) order by p.created_at, p.id), '[]')
      from public.people p cross join lateral (select coalesce(p.display <> 'rel' or l >= 2 or p.by_user = u, false) full_ok) v where p.sabla_id = p_sabla and (l >= 2 or p.status = 'ok' or p.by_user = u)),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'person', e.person_id, 'place', e.place_id, 'title', e.title, 'body', e.body, 'file', e.file, 'by', e.by_name,
        'relation', e.relation, 'know', e.know, 'source', e.source, 'vis', e.vis, 'status', e.status, 'ord', e.ord, 'meta', e.meta, 'mine', coalesce(e.by_user = u, false), 'at', e.created_at) order by e.ord, e.created_at desc), '[]')
      from public.entries e where e.sabla_id = p_sabla and (l >= 2 or (e.status = 'ok' and e.vis in ('fam', 'pub')) or e.by_user = u)));
end $$;

create function public.create_sabla(p_setup text, p_name text, p_kind text, p_me text, p_add text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s uuid; c text; k text;
begin
  perform private.throttle('create', 5);
  if private.h(p_setup) is distinct from (select value from private.settings where key = 'setup') then return jsonb_build_object('error', 'setup'); end if;
  insert into public.sablas(name, kind, add_policy) values (trim(p_name), p_kind, p_add) returning id into s;
  c := private.fresh_code(); k := private.fresh_key();
  insert into private.secrets values (s, c, private.h(k));
  insert into public.members(sabla_id, user_id, name, relation, role) values (s, auth.uid(), trim(p_me), 'منشئ السبلة', 'own');
  perform private.note(s, 'أُنشئت السبلة');
  return jsonb_build_object('id', s, 'code', c, 'key', k);
end $$;

create function public.request_join(p_code text, p_name text, p_relation text, p_reference text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s uuid; r uuid;
begin
  perform private.throttle('join', 12);
  select x.sabla_id into s from private.secrets x join public.sablas b on b.id = x.sabla_id where x.code = regexp_replace(p_code, '\D', '', 'g') and b.open;
  if s is null then return jsonb_build_object('error', 'code'); end if;
  if p_name is null then return jsonb_build_object('ok', true); end if;
  if private.lv(s) > 0 then return jsonb_build_object('ok', true, 'member', true); end if;
  if (select count(*) from public.requests where sabla_id = s and status = 'wait') >= 200 then return jsonb_build_object('error', 'full'); end if;
  insert into public.requests(sabla_id, user_id, name, relation, reference) values (s, auth.uid(), trim(p_name), trim(p_relation), trim(p_reference))
    on conflict (sabla_id, user_id) where status = 'wait' do update set name = excluded.name, relation = excluded.relation, reference = excluded.reference returning id into r;
  perform private.note(s, trim(p_name) || ' طلب الدخول');
  return jsonb_build_object('ok', true, 'id', r);
end $$;

create function public.decide_request(p_id uuid, p_ok boolean, p_same uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.requests; m public.members;
begin
  select * into r from public.requests where id = p_id for update; perform private.need(r.sabla_id, 2);
  if r.status <> 'wait' then return; end if;
  if not p_ok then update public.requests set status = 'no' where id = p_id; perform private.note(r.sabla_id, 'رُفض طلب ' || r.name); return; end if;
  update public.requests set status = 'ok' where id = p_id;
  if p_same is not null then
    select * into m from public.members where id = p_same and sabla_id = r.sabla_id;
    if m.id is null or m.role = 'own' or (m.role = 'sup' and private.lv(r.sabla_id) < 3) then raise exception 'denied' using errcode = '42501'; end if;
    update public.members set user_id = r.user_id where id = m.id;
    update public.entries set by_user = r.user_id where sabla_id = r.sabla_id and by_user = m.user_id;
    update public.people set by_user = r.user_id where sabla_id = r.sabla_id and by_user = m.user_id;
    perform private.note(r.sabla_id, 'عاد ' || m.name || ' من جهاز جديد'); return;
  end if;
  insert into public.members(sabla_id, user_id, name, relation) values (r.sabla_id, r.user_id, r.name, r.relation) on conflict do nothing;
  perform private.note(r.sabla_id, 'دخل ' || r.name);
end $$;

create function public.set_role(p_member uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare m public.members; begin select * into m from public.members where id = p_member; perform private.need(m.sabla_id, 3);
  if m.role = 'own' or p_role is null or p_role not in ('sup', 'fam') then raise exception 'denied' using errcode = '42501'; end if;
  update public.members set role = p_role where id = p_member; perform private.note(m.sabla_id, m.name || case p_role when 'sup' then ' صار مشرفاً' else ' صار عضواً' end); end $$;

create function public.remove_member(p_member uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.members; begin select * into m from public.members where id = p_member;
  if m.id is null or m.role = 'own' then raise exception 'denied' using errcode = '42501'; end if;
  if m.user_id is distinct from auth.uid() then perform private.need(m.sabla_id, 3); end if;
  delete from public.members where id = p_member; delete from public.requests where sabla_id = m.sabla_id and user_id = m.user_id; perform private.note(m.sabla_id, 'خرج ' || m.name); end $$;

create function public.set_rules(p_sabla uuid, p_add text, p_open boolean, p_public boolean) returns void language plpgsql security definer set search_path = '' as $$
begin perform private.need(p_sabla, 3); update public.sablas set add_policy = p_add, open = p_open, public_on = p_public where id = p_sabla; perform private.note(p_sabla, 'تغيّرت قواعد السبلة'); end $$;

create function public.set_main(p_person uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid; begin select sabla_id into s from public.people where id = p_person; perform private.need(s, 3); update public.sablas set main_person = p_person where id = s; perform private.note(s, 'تغيّر صاحب الصفحة الأولى'); end $$;

create function public.new_code(p_sabla uuid) returns text language plpgsql security definer set search_path = '' as $$
declare c text := private.fresh_code(); begin perform private.need(p_sabla, 3); update private.secrets set code = c where sabla_id = p_sabla; perform private.note(p_sabla, 'تغيّر رمز السبلة'); return c; end $$;
create function public.new_key(p_sabla uuid) returns text language plpgsql security definer set search_path = '' as $$
declare k text := private.fresh_key(); begin perform private.need(p_sabla, 3); update private.secrets set owner_hash = private.h(k) where sabla_id = p_sabla; perform private.note(p_sabla, 'تغيّر مفتاح الأدمن'); return k; end $$;

-- The admin key works once: using it moves ownership to this device and returns a new key.
create function public.claim_owner(p_key text, p_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s uuid; k text := private.fresh_key(); old uuid;
begin
  perform private.throttle('key', 6);
  select sabla_id into s from private.secrets where owner_hash = private.h(p_key) for update;
  if s is null then return jsonb_build_object('error', 'key'); end if;
  if coalesce(trim(p_name), '') = '' then return jsonb_build_object('ok', true); end if;
  select user_id into old from public.members where sabla_id = s and role = 'own' and user_id <> auth.uid();
  delete from public.members where sabla_id = s and role = 'own' and user_id <> auth.uid();
  insert into public.members(sabla_id, user_id, name, relation, role) values (s, auth.uid(), trim(p_name), 'الأدمن', 'own') on conflict (sabla_id, user_id) do update set role = 'own';
  update public.entries set by_user = auth.uid() where sabla_id = s and by_user = old; update public.people set by_user = auth.uid() where sabla_id = s and by_user = old;
  update private.secrets set owner_hash = private.h(k) where sabla_id = s;
  perform private.note(s, 'دخل الأدمن بمفتاحه من جهاز جديد');
  return jsonb_build_object('id', s, 'key', k);
end $$;

create function private.own_file(s uuid, f text) returns text language plpgsql stable security definer set search_path = '' as $$
begin if f is null or f = '' then return null; end if;
  if private.folder(f) is distinct from s or not exists (select 1 from storage.objects where bucket_id = 'media' and name = f and owner_id = auth.uid()::text) then raise exception 'denied' using errcode = '42501'; end if; return f; end $$;
revoke execute on function private.own_file(uuid, text) from public, anon, authenticated;

create function public.add_entry(p_sabla uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare l int := private.lv(p_sabla); r uuid; pe uuid := nullif(p->>'person', '')::uuid; pl uuid := nullif(p->>'place', '')::uuid; mt jsonb := '{}';
begin
  if not private.may_add(p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  perform private.throttle('add', 120);
  if coalesce(p->>'type', '') not in ('voice','text','photo','video','place') then raise exception 'denied' using errcode = '42501'; end if;
  if pe is not null and not exists (select 1 from public.people where id = pe and sabla_id = p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  if pl is not null and not exists (select 1 from public.entries where id = pl and sabla_id = p_sabla and type = 'place') then raise exception 'denied' using errcode = '42501'; end if;
  if p->>'type' = 'place' then mt := jsonb_build_object('lon', (p->'meta'->>'lon')::float8, 'lat', (p->'meta'->>'lat')::float8); end if;
  insert into public.entries(sabla_id, type, person_id, place_id, title, body, file, by_name, relation, know, vis, status, meta, by_user, ord)
  values (p_sabla, p->>'type', pe, pl, coalesce(p->>'title', ''), coalesce(p->>'body', ''), private.own_file(p_sabla, p->>'file'), coalesce(p->>'by', ''), coalesce(p->>'relation', ''),
    case when p->>'know' in ('lived','heard','doc') then p->>'know' else 'heard' end, case when p->>'vis' in ('pub','fam','sup') then p->>'vis' else 'fam' end, case when l >= 2 then 'ok' else 'wait' end, mt, auth.uid(), 1000)
  returning id into r; return r;
end $$;

create function public.add_person(p_sabla uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare r uuid; o uuid := nullif(p->>'of', '')::uuid;
begin
  if not private.may_add(p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  perform private.throttle('add', 120);
  if o is not null and not exists (select 1 from public.people where id = o and sabla_id = p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  insert into public.people(sabla_id, name, sex, alive, kin, of_id, display, years, photo, status, by_user, by_name)
  values (p_sabla, trim(p->>'name'), p->>'sex', (p->>'alive')::boolean, case when o is null then null else p->>'kin' end, o, p->>'display', coalesce(p->>'years', ''), private.own_file(p_sabla, p->>'photo'),
    case when private.lv(p_sabla) >= 2 then 'ok' else 'wait' end, auth.uid(), coalesce(p->>'by', '')) returning id into r;
  return r;
end $$;

create function public.decide(p_kind text, p_id uuid, p_status text, p_vis text default null) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  if p_kind = 'person' then select sabla_id into s from public.people where id = p_id; perform private.need(s, 2); update public.people set status = p_status where id = p_id;
  else select sabla_id into s from public.entries where id = p_id; perform private.need(s, 2); update public.entries set status = p_status, vis = coalesce(p_vis, vis) where id = p_id; end if;
  perform private.note(s, case p_status when 'ok' then 'نُشرت مشاركة' when 'back' then 'أُعيدت مشاركة لصاحبها' else 'عادت مشاركة إلى المراجعة' end);
end $$;

create function public.edit_item(p_kind text, p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  if p_kind = 'person' then select sabla_id into s from public.people where id = p_id; perform private.need(s, 2);
    update public.people set name = coalesce(nullif(trim(p->>'name'), ''), name), years = coalesce(p->>'years', years), intro = coalesce(p->>'intro', intro), display = coalesce(p->>'display', display), alive = coalesce((p->>'alive')::boolean, alive) where id = p_id;
  else select sabla_id into s from public.entries where id = p_id; perform private.need(s, 2);
    update public.entries set title = coalesce(p->>'title', title), body = coalesce(p->>'body', body), vis = coalesce(p->>'vis', vis) where id = p_id; end if;
  perform private.note(s, 'عُدّل نص في الأرشيف');
end $$;

create function public.remove_item(p_kind text, p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare s uuid; o uuid; f text;
begin
  if p_kind = 'person' then select sabla_id, by_user, photo into s, o, f from public.people where id = p_id; else select sabla_id, by_user, file into s, o, f from public.entries where id = p_id; end if;
  if private.lv(s) < 2 and (private.lv(s) < 1 or o is distinct from auth.uid()) then raise exception 'denied' using errcode = '42501'; end if;
  if p_kind = 'person' then delete from public.people where id = p_id; else delete from public.entries where id = p_id; end if;
  perform private.note(s, 'حُذفت مشاركة'); return f;
end $$;

create function public.public_feed() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]') from (select e.type, e.title, e.body, e.file, e.by_name as by, e.created_at as at, s.name as sabla from public.entries e join public.sablas s on s.id = e.sabla_id
    where s.public_on and e.status = 'ok' and e.vis = 'pub' and e.type in ('voice','text','photo','video','chapter','story') order by e.ord, e.created_at desc limit 60) x $$;

grant execute on function public.my_sablas(), public.load_sabla(uuid), public.create_sabla(text,text,text,text,text), public.request_join(text,text,text,text), public.decide_request(uuid,boolean,uuid),
  public.set_role(uuid,text), public.remove_member(uuid), public.set_rules(uuid,text,boolean,boolean), public.set_main(uuid), public.new_code(uuid), public.new_key(uuid), public.claim_owner(text,text),
  public.add_entry(uuid,jsonb), public.add_person(uuid,jsonb), public.decide(text,uuid,text,text), public.edit_item(text,uuid,jsonb), public.remove_item(text,uuid) to authenticated;
grant execute on function public.public_feed() to anon, authenticated;
