-- Admin-only deletion of a lesson subject and all lesson-linked records.
-- Lesson HTML/PDF files are removed by the client after this transaction succeeds.
create or replace function public.hoho_delete_subject(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_title text;
  v_paths text[];
  v_lesson_count integer;
begin
  if not public.hoho_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select s.title
    into v_title
    from public.study_subjects s
   where s.id = p_id
   for update;

  if not found then
    raise exception 'SUBJECT_CHANGED';
  end if;

  select coalesce(array_agg(l.path), array[]::text[]), count(*)::integer
    into v_paths, v_lesson_count
    from public.study_library l
   where l.subject_id = p_id;

  delete from public.study_history h
   where h.lesson_id in (select l.id from public.study_library l where l.subject_id = p_id);
  delete from public.study_wrong_answers w
   where w.lesson_id in (select l.id from public.study_library l where l.subject_id = p_id);
  delete from public.study_question_reports r
   where r.lesson_id in (select l.id from public.study_library l where l.subject_id = p_id);

  -- Answer corrections/history and lesson-notice reads use ON DELETE CASCADE.
  delete from public.study_library l where l.subject_id = p_id;

  -- Exam and test schedules use ON DELETE CASCADE from study_subjects.
  delete from public.study_subjects s where s.id = p_id;

  return jsonb_build_object(
    'title', v_title,
    'lesson_count', v_lesson_count,
    'paths', to_jsonb(v_paths)
  );
end;
$fn$;

revoke all on function public.hoho_delete_subject(uuid) from public, anon;
grant execute on function public.hoho_delete_subject(uuid) to authenticated;
