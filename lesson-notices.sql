-- Existing visible lessons predate notifications. Hidden drafts qualify on first publication.
alter table public.study_library add column first_published_at timestamptz;
update public.study_library set first_published_at='epoch' where visible;
create function hoho_private.stamp_lesson_publication() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then new.first_published_at:=null;
 else new.first_published_at:=old.first_published_at; end if;
 if new.visible and new.first_published_at is null then new.first_published_at:=now(); end if;
 return new;
end;
$$;
create trigger stamp_lesson_publication before insert or update on public.study_library
for each row execute function hoho_private.stamp_lesson_publication();

create view public.hoho_new_lessons with (security_invoker=true) as
select l.id,l.path,l.first_published_at from public.study_library l
where l.visible and l.first_published_at > 'epoch'
and not exists (select 1 from public.study_history h where h.user_id=(select auth.uid()) and h.lesson_id=l.id);
revoke all on public.hoho_new_lessons from public,anon,authenticated;
grant select on public.hoho_new_lessons to authenticated;

-- Extend the deployed allowlist without replacing its exclusions or dedup logic.
do $migration$
declare src text:=pg_get_functiondef('public.hoho_record_feature(uuid,text)'::regprocedure);
begin
 if position('''lesson_notice''' in src)=0 then
   if position('''conduct'',''support'')' in src)=0 then raise exception 'Unexpected analytics definition'; end if;
   execute replace(src,'''conduct'',''support'')','''conduct'',''support'',''lesson_notice'')');
 end if;
end;
$migration$;
