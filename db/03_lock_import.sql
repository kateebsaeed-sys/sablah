-- Visitors without a session may call public_feed only.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.public_feed() to anon;
alter default privileges revoke execute on functions from public;

-- Admin only: brings a prepared book (people, chapters, stories, photos, places) into his own sabla.
create function public.import_book(p_sabla uuid, p jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare x jsonb; n int := 0; ids jsonb := '{}'; i uuid; m uuid;
begin
  perform private.need(p_sabla, 3); perform private.throttle('import', 10);
  if jsonb_array_length(coalesce(p->'people', '[]')) + jsonb_array_length(coalesce(p->'entries', '[]')) > 500 then raise exception 'denied' using errcode = '42501'; end if;
  for x in select * from jsonb_array_elements(coalesce(p->'people', '[]')) loop
    insert into public.people(sabla_id, name, sex, alive, kin, of_id, display, title, years, intro, photo, status, by_user, by_name, created_at)
    values (p_sabla, x->>'name', x->>'sex', (x->>'alive')::boolean, x->>'kin', (ids->>(x->>'of'))::uuid, 'full', coalesce(x->>'title', ''), coalesce(x->>'years', ''), coalesce(x->>'intro', ''),
      private.own_file(p_sabla, x->>'photo'), 'ok', auth.uid(), coalesce(x->>'by', ''), now() + n * interval '1 millisecond') returning id into i;
    ids := ids || jsonb_build_object(x->>'k', i); n := n + 1;
  end loop;
  m := (ids->>(p->>'main'))::uuid;
  for x in select * from jsonb_array_elements(coalesce(p->'entries', '[]')) loop
    insert into public.entries(sabla_id, type, person_id, title, body, file, know, source, vis, status, ord, meta, by_user)
    values (p_sabla, x->>'type', m, coalesce(x->>'title', ''), coalesce(x->>'body', ''), private.own_file(p_sabla, x->>'file'), 'book', coalesce(x->>'source', ''), 'fam', 'ok', coalesce((x->>'ord')::int, 0), coalesce(x->'meta', '{}') - 'files', auth.uid());
    n := n + 1;
  end loop;
  update public.sablas set main_person = coalesce(m, main_person), questions = coalesce(p->'questions', questions) where id = p_sabla;
  perform private.note(p_sabla, 'أُدخل كتاب إلى الأرشيف'); return n;
end $$;
revoke execute on function public.import_book(uuid, jsonb) from public, anon;
grant execute on function public.import_book(uuid, jsonb) to authenticated;
