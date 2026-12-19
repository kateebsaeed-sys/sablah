-- The log is for the admin alone.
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
    'log', case when l >= 3 then (select coalesce(jsonb_agg(x), '[]') from (select body, at from public.log where sabla_id = p_sabla order by at desc, id desc limit 30) x) else '[]' end,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'sex', p.sex, 'alive', p.alive, 'kin', case when p.of_id = any(hid) then null else p.kin end, 'of', case when p.of_id = any(hid) then null else p.of_id end, 'display', p.display, 'secret', p.secret, 'status', p.status, 'by', p.by_name, 'mine', coalesce(p.by_user = u, false), 'at', p.created_at,
        'name', case when v.full_ok then p.name end, 'title', case when v.full_ok then p.title else '' end, 'years', case when v.full_ok then p.years else '' end, 'intro', case when v.full_ok then p.intro else '' end,
        'photo', case when p.display = 'full' or l >= 2 or p.by_user = u then p.photo end) order by p.created_at, p.id), '[]')
      from public.people p cross join lateral (select coalesce(p.display <> 'rel' or l >= 2 or p.by_user = u, false) full_ok) v where p.sabla_id = p_sabla and not (p.id = any(hid)) and (l >= 2 or p.status = 'ok' or p.by_user = u)),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'person', case when e.person_id = any(hid) then null else e.person_id end, 'place', e.place_id, 'title', e.title, 'body', e.body, 'file', e.file, 'by', e.by_name,
        'relation', e.relation, 'know', e.know, 'source', e.source, 'vis', e.vis, 'status', e.status, 'ord', e.ord, 'meta', e.meta, 'mine', coalesce(e.by_user = u, false), 'at', e.created_at) order by e.ord, e.created_at desc), '[]')
      from public.entries e where e.sabla_id = p_sabla and (l >= 2 or (e.status = 'ok' and e.vis in ('fam', 'pub')) or e.by_user = u)));
end $$;
