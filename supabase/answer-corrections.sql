begin;
create table if not exists public.study_answer_corrections (
 lesson_id uuid not null references public.study_library(id) on delete cascade,
 lesson_path text not null,
 question text not null,
 choices jsonb not null,
 answer text not null,
 updated_at timestamptz not null default now(),
 id uuid primary key default gen_random_uuid(),
 check(jsonb_typeof(choices)='array' and jsonb_array_length(choices) between 2 and 8 and choices ? answer)
);
create unique index if not exists study_answer_corrections_key on public.study_answer_corrections(lesson_id,lesson_path,md5(question),md5(choices::text));
alter table public.study_answer_corrections enable row level security;
revoke all on public.study_answer_corrections from public,anon,authenticated;
grant select,insert,update on public.study_answer_corrections to authenticated;
drop policy if exists "Read corrections" on public.study_answer_corrections;
create policy "Read corrections" on public.study_answer_corrections for select to authenticated using(public.hoho_ready() and exists(select 1 from public.study_library l where l.id=lesson_id and l.path=lesson_path));
drop policy if exists "Admin insert corrections" on public.study_answer_corrections;
create policy "Admin insert corrections" on public.study_answer_corrections for insert to authenticated with check(public.hoho_admin());
drop policy if exists "Admin update corrections" on public.study_answer_corrections;
create policy "Admin update corrections" on public.study_answer_corrections for update to authenticated using(public.hoho_admin()) with check(public.hoho_admin());
create or replace function public.hoho_resolve_answer(p_report uuid,p_path text,p_question text,p_choices jsonb,p_answer text,p_response text)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.study_question_reports%rowtype;
begin
 if not public.hoho_admin() then raise exception 'Forbidden'; end if;
 select * into r from public.study_question_reports where id=p_report for update;
 if not found or r.reason<>'answer' or r.status<>'pending' then raise exception 'Report not pending'; end if;
 if not exists(select 1 from public.study_library where id=r.lesson_id and path=p_path) then raise exception 'Lesson changed'; end if;
 insert into public.study_answer_corrections(lesson_id,lesson_path,question,choices,answer) values(r.lesson_id,p_path,p_question,p_choices,p_answer)
 on conflict(lesson_id,lesson_path,md5(question),md5(choices::text)) do update set answer=excluded.answer,updated_at=now();
 update public.study_question_reports set status='resolved',response=p_response,handled_at=now() where id=p_report;
end $$;
revoke all on function public.hoho_resolve_answer(uuid,text,text,jsonb,text,text) from public,anon;
grant execute on function public.hoho_resolve_answer(uuid,text,text,jsonb,text,text) to authenticated;
commit;
