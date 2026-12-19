-- Following in secret: a member, a request or a name in the tree that only the admin can see.
alter table public.members add column hidden boolean not null default false;
alter table public.requests add column hidden boolean not null default false;
alter table public.people add column secret boolean not null default false;
alter table public.log add column secret boolean not null default false;

create function private.note_own(s uuid, t text) returns void language sql security definer set search_path = '' as $$ insert into public.log(sabla_id, body, secret) values (s, t, true) $$;
-- Name shown under what a secret member adds.
create function private.shown_by(s uuid, b text) returns text language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.members where sabla_id = s and user_id = auth.uid() and hidden and trim(name) = trim(b)) then 'أحد أفراد العائلة' else coalesce(b, '') end $$;
revoke execute on function private.note_own(uuid, text), private.shown_by(uuid, text) from public, anon, authenticated;

create or replace function private.can_read_file(f text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.entries e where (e.file = f or coalesce(e.meta->'files', '[]'::jsonb) ? f)
      and (private.lv(e.sabla_id) >= 2 or (private.lv(e.sabla_id) = 1 and ((e.status = 'ok' and e.vis in ('fam','pub')) or e.by_user = (select auth.uid())))
        or (e.status = 'ok' and e.vis = 'pub' and exists (select 1 from public.sablas s where s.id = e.sabla_id and s.public_on))))
    or exists (select 1 from public.people p where p.photo = f
      and (private.lv(p.sabla_id) >= 3 or (private.lv(p.sabla_id) = 2 and not p.secret) or (private.lv(p.sabla_id) >= 1 and ((p.status = 'ok' and p.display = 'full' and not p.secret) or p.by_user = (select auth.uid()))))) $$;

create or replace function public.load_sabla(p_sabla uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l int := private.lv(p_sabla); u uuid := auth.uid(); hid uuid[];
begin
  if l < 1 then raise exception 'denied' using errcode = '42501'; end if;
  select coalesce(array_agg(id), '{}') into hid from public.people where sabla_id = p_sabla and secret and l < 3 and by_user is distinct from u;
  return jsonb_build_object('lv', l,
    'sabla', (select to_jsonb(s) || jsonb_build_object('main_person', case when s.main_person = any(hid) then null else s.main_person end) from public.sablas s where id = p_sabla),
    'me', (select jsonb_build_object('id', id, 'name', name, 'relation', relation, 'hidden', hidden) from public.members where sabla_id = p_sabla and user_id = u),
    'code', case when l >= 2 then (select code from private.secrets where sabla_id = p_sabla) end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'relation', relation, 'role', role, 'hidden', hidden) order by created_at), '[]') from public.members where sabla_id = p_sabla and (not hidden or l >= 3 or user_id = u)),
    'requests', case when l >= 2 then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'relation', relation, 'reference', reference, 'hidden', hidden, 'at', created_at) order by created_at), '[]') from public.requests where sabla_id = p_sabla and status = 'wait' and (not hidden or l >= 3)) else '[]' end,
    'log', case when l >= 2 then (select coalesce(jsonb_agg(x), '[]') from (select body, at from public.log where sabla_id = p_sabla and (not secret or l >= 3) order by at desc, id desc limit 30) x) else '[]' end,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'sex', p.sex, 'alive', p.alive, 'kin', case when p.of_id = any(hid) then null else p.kin end, 'of', case when p.of_id = any(hid) then null else p.of_id end, 'display', p.display, 'secret', p.secret, 'status', p.status, 'by', p.by_name, 'mine', coalesce(p.by_user = u, false), 'at', p.created_at,
        'name', case when v.full_ok then p.name end, 'title', case when v.full_ok then p.title else '' end, 'years', case when v.full_ok then p.years else '' end, 'intro', case when v.full_ok then p.intro else '' end,
        'photo', case when p.display = 'full' or l >= 2 or p.by_user = u then p.photo end) order by p.created_at, p.id), '[]')
      from public.people p cross join lateral (select coalesce(p.display <> 'rel' or l >= 2 or p.by_user = u, false) full_ok) v where p.sabla_id = p_sabla and not (p.id = any(hid)) and (l >= 2 or p.status = 'ok' or p.by_user = u)),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'person', case when e.person_id = any(hid) then null else e.person_id end, 'place', e.place_id, 'title', e.title, 'body', e.body, 'file', e.file, 'by', e.by_name,
        'relation', e.relation, 'know', e.know, 'source', e.source, 'vis', e.vis, 'status', e.status, 'ord', e.ord, 'meta', e.meta, 'mine', coalesce(e.by_user = u, false), 'at', e.created_at) order by e.ord, e.created_at desc), '[]')
      from public.entries e where e.sabla_id = p_sabla and (l >= 2 or (e.status = 'ok' and e.vis in ('fam', 'pub')) or e.by_user = u)));
end $$;

create function public.ask_join(p_code text, p_name text, p_relation text, p_reference text, p_hidden boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s uuid; r uuid; h boolean := coalesce(p_hidden, false);
begin
  perform private.throttle('join', 12);
  select x.sabla_id into s from private.secrets x join public.sablas b on b.id = x.sabla_id where x.code = regexp_replace(p_code, '\D', '', 'g') and b.open;
  if s is null then return jsonb_build_object('error', 'code'); end if;
  if p_name is null then return jsonb_build_object('ok', true); end if;
  if private.lv(s) > 0 then return jsonb_build_object('ok', true, 'member', true); end if;
  if (select count(*) from public.requests where sabla_id = s and status = 'wait') >= 200 then return jsonb_build_object('error', 'full'); end if;
  insert into public.requests(sabla_id, user_id, name, relation, reference, hidden) values (s, auth.uid(), trim(p_name), trim(p_relation), trim(p_reference), h)
    on conflict (sabla_id, user_id) where status = 'wait' do update set name = excluded.name, relation = excluded.relation, reference = excluded.reference, hidden = excluded.hidden returning id into r;
  if h then perform private.note_own(s, trim(p_name) || ' طلب الدخول بسرية'); else perform private.note(s, trim(p_name) || ' طلب الدخول'); end if;
  return jsonb_build_object('ok', true, 'id', r);
end $$;
create or replace function public.request_join(p_code text, p_name text, p_relation text, p_reference text) returns jsonb language sql security definer set search_path = '' as $$ select public.ask_join(p_code, p_name, p_relation, p_reference, false) $$;

create or replace function public.decide_request(p_id uuid, p_ok boolean, p_same uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.requests; m public.members; h boolean;
begin
  select * into r from public.requests where id = p_id for update; perform private.need(r.sabla_id, case when r.hidden then 3 else 2 end);
  if r.status <> 'wait' then return; end if; h := r.hidden;
  if p_ok and p_same is not null then
    select * into m from public.members where id = p_same and sabla_id = r.sabla_id;
    if m.id is null or m.role = 'own' or ((m.role = 'sup' or m.hidden) and private.lv(r.sabla_id) < 3) then raise exception 'denied' using errcode = '42501'; end if;
    h := h or m.hidden;
  end if;
  update public.requests set status = case when p_ok then 'ok' else 'no' end where id = p_id;
  if p_ok and p_same is not null then
    update public.members set user_id = r.user_id, hidden = h where id = m.id;
    update public.entries set by_user = r.user_id where sabla_id = r.sabla_id and by_user = m.user_id;
    update public.people set by_user = r.user_id where sabla_id = r.sabla_id and by_user = m.user_id;
  elsif p_ok then
    insert into public.members(sabla_id, user_id, name, relation, hidden) values (r.sabla_id, r.user_id, r.name, r.relation, h) on conflict do nothing;
  end if;
  insert into public.log(sabla_id, body, secret) values (r.sabla_id, case when not p_ok then 'رُفض طلب ' || r.name when p_same is not null then 'عاد ' || m.name || ' من جهاز جديد' else 'دخل ' || r.name end, h);
end $$;

-- A member chooses for himself; the admin can also do it for someone who asks.
create function public.set_hidden(p_member uuid, p_hidden boolean) returns void language plpgsql security definer set search_path = '' as $$
declare m public.members;
begin
  select * into m from public.members where id = p_member;
  if m.id is null or m.role = 'own' or p_hidden is null then raise exception 'denied' using errcode = '42501'; end if;
  if m.user_id is distinct from auth.uid() then
    perform private.need(m.sabla_id, 3);
    if not p_hidden then raise exception 'denied' using errcode = '42501'; end if; -- only she may show herself again
  end if;
  update public.members set hidden = p_hidden where id = m.id;
  if p_hidden then
    update public.entries set by_name = 'أحد أفراد العائلة', relation = '' where sabla_id = m.sabla_id and by_user = m.user_id and trim(by_name) = trim(m.name);
    update public.people set by_name = 'أحد أفراد العائلة' where sabla_id = m.sabla_id and by_user = m.user_id and trim(by_name) = trim(m.name);
    update public.log set secret = true where sabla_id = m.sabla_id and position(m.name in body) > 0;
  end if;
end $$;

create or replace function public.set_role(p_member uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare m public.members; begin select * into m from public.members where id = p_member; perform private.need(m.sabla_id, 3);
  if m.role = 'own' or p_role is null or p_role not in ('sup', 'fam') then raise exception 'denied' using errcode = '42501'; end if;
  update public.members set role = p_role where id = p_member;
  insert into public.log(sabla_id, body, secret) values (m.sabla_id, m.name || case p_role when 'sup' then ' صار مشرفاً' else ' صار عضواً' end, m.hidden); end $$;

create or replace function public.remove_member(p_member uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.members; begin select * into m from public.members where id = p_member;
  if m.id is null or m.role = 'own' then raise exception 'denied' using errcode = '42501'; end if;
  if m.user_id is distinct from auth.uid() then perform private.need(m.sabla_id, 3); end if;
  delete from public.members where id = p_member; delete from public.requests where sabla_id = m.sabla_id and user_id = m.user_id;
  insert into public.log(sabla_id, body, secret) values (m.sabla_id, 'خرج ' || m.name, m.hidden); end $$;

create or replace function public.add_entry(p_sabla uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare l int := private.lv(p_sabla); r uuid; pe uuid := nullif(p->>'person', '')::uuid; pl uuid := nullif(p->>'place', '')::uuid; mt jsonb := '{}'; nm text := private.shown_by(p_sabla, p->>'by');
begin
  if not private.may_add(p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  perform private.throttle('add', 120);
  if coalesce(p->>'type', '') not in ('voice','text','photo','video','place') then raise exception 'denied' using errcode = '42501'; end if;
  if pe is not null and not exists (select 1 from public.people where id = pe and sabla_id = p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  if pl is not null and not exists (select 1 from public.entries where id = pl and sabla_id = p_sabla and type = 'place') then raise exception 'denied' using errcode = '42501'; end if;
  if p->>'type' = 'place' then mt := jsonb_build_object('lon', (p->'meta'->>'lon')::float8, 'lat', (p->'meta'->>'lat')::float8); end if;
  insert into public.entries(sabla_id, type, person_id, place_id, title, body, file, by_name, relation, know, vis, status, meta, by_user, ord)
  values (p_sabla, p->>'type', pe, pl, coalesce(p->>'title', ''), coalesce(p->>'body', ''), private.own_file(p_sabla, p->>'file'), nm, case when nm is distinct from coalesce(p->>'by', '') then '' else coalesce(p->>'relation', '') end,
    case when p->>'know' in ('lived','heard','doc') then p->>'know' else 'heard' end, case when p->>'vis' in ('pub','fam','sup') then p->>'vis' else 'fam' end, case when l >= 2 then 'ok' else 'wait' end, mt, auth.uid(), 1000)
  returning id into r; return r;
end $$;

create or replace function public.add_person(p_sabla uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare r uuid; o uuid := nullif(p->>'of', '')::uuid;
begin
  if not private.may_add(p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  perform private.throttle('add', 120);
  if o is not null and not exists (select 1 from public.people where id = o and sabla_id = p_sabla) then raise exception 'denied' using errcode = '42501'; end if;
  insert into public.people(sabla_id, name, sex, alive, kin, of_id, display, secret, years, photo, status, by_user, by_name)
  values (p_sabla, trim(p->>'name'), p->>'sex', (p->>'alive')::boolean, case when o is null then null else p->>'kin' end, o, p->>'display', coalesce((p->>'secret')::boolean, false), coalesce(p->>'years', ''), private.own_file(p_sabla, p->>'photo'),
    case when private.lv(p_sabla) >= 2 then 'ok' else 'wait' end, auth.uid(), private.shown_by(p_sabla, p->>'by')) returning id into r;
  return r;
end $$;

create or replace function public.decide(p_kind text, p_id uuid, p_status text, p_vis text default null) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid; h boolean := false;
begin
  if p_kind = 'person' then select sabla_id, secret into s, h from public.people where id = p_id; perform private.need(s, case when h then 3 else 2 end); update public.people set status = p_status where id = p_id;
  else select sabla_id into s from public.entries where id = p_id; perform private.need(s, 2); update public.entries set status = p_status, vis = coalesce(p_vis, vis) where id = p_id; end if;
  insert into public.log(sabla_id, body, secret) values (s, case p_status when 'ok' then 'نُشرت مشاركة' when 'back' then 'أُعيدت مشاركة لصاحبها' else 'عادت مشاركة إلى المراجعة' end, h);
end $$;

create or replace function public.edit_item(p_kind text, p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s uuid; h boolean := false;
begin
  if p_kind = 'person' then select sabla_id, secret into s, h from public.people where id = p_id; perform private.need(s, case when h then 3 else 2 end);
    update public.people set name = coalesce(nullif(trim(p->>'name'), ''), name), years = coalesce(p->>'years', years), intro = coalesce(p->>'intro', intro), display = coalesce(p->>'display', display), secret = coalesce((p->>'secret')::boolean, secret), alive = coalesce((p->>'alive')::boolean, alive) where id = p_id;
  else select sabla_id into s from public.entries where id = p_id; perform private.need(s, 2);
    update public.entries set title = coalesce(p->>'title', title), body = coalesce(p->>'body', body), vis = coalesce(p->>'vis', vis) where id = p_id; end if;
  insert into public.log(sabla_id, body, secret) values (s, 'عُدّل نص في الأرشيف', h);
end $$;

create or replace function public.remove_item(p_kind text, p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare s uuid; o uuid; f text; h boolean := false;
begin
  if p_kind = 'person' then select sabla_id, by_user, photo, secret into s, o, f, h from public.people where id = p_id; else select sabla_id, by_user, file into s, o, f from public.entries where id = p_id; end if;
  if private.lv(s) < (case when h then 3 else 2 end) and (private.lv(s) < 1 or o is distinct from auth.uid()) then raise exception 'denied' using errcode = '42501'; end if;
  if p_kind = 'person' then delete from public.people where id = p_id; else delete from public.entries where id = p_id; end if;
  insert into public.log(sabla_id, body, secret) values (s, 'حُذفت مشاركة', h); return f;
end $$;

revoke execute on function public.ask_join(text,text,text,text,boolean), public.set_hidden(uuid,boolean) from public, anon;
grant execute on function public.ask_join(text,text,text,text,boolean), public.set_hidden(uuid,boolean) to authenticated;
