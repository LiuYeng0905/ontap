begin;
-- Only active admins may replace/delete lessons. No direct storage SQL deletes.
create or replace function public.hoho_replace_lesson(p_id uuid,p_old text,p_new text)
returns void language plpgsql security definer set search_path='' as $fn$
begin
 if not public.hoho_admin() then raise exception 'FORBIDDEN'; end if;
 if p_new !~ '^lesson-[a-f0-9-]{36}[.]html$' or not exists(select 1 from storage.objects where bucket_id='study-lessons' and name=p_new) then raise exception 'INVALID_FILE'; end if;
 update public.study_library set path=p_new where id=p_id and path=p_old;
 if not found then raise exception 'LESSON_CHANGED'; end if;
 delete from public.study_wrong_answers where lesson_id=p_id;
end;
$fn$;
create or replace function public.hoho_delete_lesson(p_id uuid,p_old text)
returns void language plpgsql security definer set search_path='' as $fn$
begin
 if not public.hoho_admin() then raise exception 'FORBIDDEN'; end if;
 perform 1 from public.study_library where id=p_id and path=p_old for update;
 if not found then raise exception 'LESSON_CHANGED'; end if;
 delete from public.study_history where lesson_id=p_id;
 delete from public.study_wrong_answers where lesson_id=p_id;
 delete from public.study_question_reports where lesson_id=p_id;
 delete from public.study_library where id=p_id;
end;
$fn$;
revoke all on function public.hoho_replace_lesson(uuid,text,text),public.hoho_delete_lesson(uuid,text) from public,anon;
grant execute on function public.hoho_replace_lesson(uuid,text,text),public.hoho_delete_lesson(uuid,text) to authenticated;
drop policy if exists "Admin removes orphan uploads" on storage.objects;
create policy "Admin removes orphan uploads" on storage.objects for delete to authenticated using (
 bucket_id='study-lessons' and public.hoho_admin() and name ~ '^[a-zA-Z0-9_-]+[.]html$' and not exists(select 1 from public.study_library l where l.path=storage.objects.name)
);
commit;