-- Match historical rows by lesson, stem and the multiset of options.
-- Reuse their primary keys so changing the answer never discards history.
create or replace function public.hoho_sync_answers(p_user uuid, p_answers jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  item jsonb; lesson uuid; stem text; options jsonb; sorted jsonb;
  correct integer; chosen integer; k text; keys jsonb:='[]';
begin
  if p_user is null or p_user is distinct from auth.uid() or not public.hoho_ready() then
    raise exception 'Account unavailable';
  end if;
  if p_answers is null or jsonb_typeof(p_answers)<>'array' or jsonb_array_length(p_answers) not between 1 and 60 then
    raise exception 'Invalid batch';
  end if;
  -- Serialize simultaneous submissions for this account only.
  perform pg_advisory_xact_lock(hashtextextended('hoho.answers:'||p_user::text,0));
  for item in select value from jsonb_array_elements(p_answers) loop
    lesson:=(item->>'lesson_id')::uuid;
    stem:=item->>'question'; options:=item->'choices';
    correct:=(item->>'correctIndex')::int; chosen:=(item->>'selectedIndex')::int;
    if stem is null or length(stem) not between 1 and 5000 or options is null
       or jsonb_typeof(options)<>'array' or jsonb_array_length(options) not between 2 and 8
       or correct is null or chosen is null or least(correct,chosen)<0
       or greatest(correct,chosen)>=jsonb_array_length(options)
       or not exists (select 1 from public.study_library where id=lesson) then
      raise exception 'Unavailable question';
    end if;
    select jsonb_agg(value order by value) into sorted from jsonb_array_elements(options);
    select w.question_key into k from public.study_wrong_answers w
      where w.user_id=p_user and w.lesson_id=lesson and w.question=stem
      and (select jsonb_agg(value order by value) from jsonb_array_elements(w.choices))=sorted
      order by w.updated_at desc limit 1;
    if k is null then
      k:=encode(sha256(convert_to(jsonb_build_array(stem,sorted)::text,'UTF8')),'hex');
    end if;
    if chosen=correct then
      update public.study_wrong_answers set resolved=true, updated_at=clock_timestamp()
        where user_id=p_user and lesson_id=lesson and question_key=k;
    else
      insert into public.study_wrong_answers(user_id,lesson_id,question_key,question,choices,correct_index,wrong_index,resolved,updated_at)
      values(p_user,lesson,k,stem,options,correct,chosen,false,clock_timestamp())
      on conflict(user_id,lesson_id,question_key) do update set
        choices=excluded.choices,correct_index=excluded.correct_index,wrong_index=excluded.wrong_index,
        resolved=false,updated_at=excluded.updated_at;
    end if;
    keys:=keys||jsonb_build_array(k);
  end loop;
  return keys;
end;
$$;
revoke all on function public.hoho_sync_answers(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hoho_sync_answers(uuid,jsonb) to authenticated;
