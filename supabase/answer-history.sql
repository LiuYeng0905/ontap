-- Run once in Supabase SQL Editor after answer-corrections.sql.
begin;
create table if not exists public.study_answer_history (
 id uuid primary key default gen_random_uuid(),
 lesson_id uuid not null references public.study_library(id) on delete cascade,
 lesson_path text not null,
 question text not null,
 choices jsonb not null,
 report_id uuid,
 original_answer text not null,
 previous_answer text not null,
 new_answer text not null,
 reason text not null check(length(trim(reason)) between 1 and 2000),
 changed_at timestamptz not null default now(),
 changed_by uuid not null default auth.uid(),
 check(choices ? original_answer and choices ? previous_answer and choices ? new_answer)
);
create index if not exists study_answer_history_lookup on public.study_answer_history(lesson_id,lesson_path,md5(question),md5(choices::text),changed_at);
alter table public.study_answer_history enable row level security;
revoke all on public.study_answer_history from public,anon,authenticated;
grant select,insert on public.study_answer_history to authenticated;
drop policy if exists "Admin read history" on public.study_answer_history;
create policy "Admin read history" on public.study_answer_history for select to authenticated using(public.hoho_admin());
drop policy if exists "Admin append history" on public.study_answer_history;
create policy "Admin append history" on public.study_answer_history for insert to authenticated with check(public.hoho_admin() and changed_by=auth.uid());
create or replace function public.hoho_revise_answer(p_report uuid,p_path text,p_question text,p_choices jsonb,p_original text,p_expected text,p_answer text,p_reason text,p_response text)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.study_question_reports%rowtype; prior text; baseline text;
begin
 if not public.hoho_admin() then raise exception 'Forbidden'; end if;
 select * into r from public.study_question_reports where id=p_report for update;
 if not found or r.reason<>'answer' then raise exception 'Invalid report'; end if;
 if not exists(select 1 from public.study_library where id=r.lesson_id and path=p_path) then raise exception 'Lesson changed'; end if;
 if jsonb_typeof(p_choices)<>'array' or not (p_choices ? p_original and p_choices ? p_expected and p_choices ? p_answer) or coalesce(length(trim(p_reason)),0) not between 1 and 2000 then raise exception 'Invalid answer or reason'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(r.lesson_id::text||p_path||p_question||p_choices::text,0));
 select answer into prior from public.study_answer_corrections where lesson_id=r.lesson_id and lesson_path=p_path and question=p_question and choices=p_choices;
 prior:=coalesce(prior,p_original);
 if prior<>p_expected then raise exception 'Answer changed; reload'; end if;
 select original_answer into baseline from public.study_answer_history where lesson_id=r.lesson_id and lesson_path=p_path and question=p_question and choices=p_choices order by changed_at,id limit 1;
 baseline:=coalesce(baseline,p_original);
 if baseline<>p_original then raise exception 'Original answer changed; verify lesson'; end if;
 insert into public.study_answer_history(lesson_id,lesson_path,question,choices,report_id,original_answer,previous_answer,new_answer,reason)
 values(r.lesson_id,p_path,p_question,p_choices,p_report,baseline,prior,p_answer,trim(p_reason));
 insert into public.study_answer_corrections(lesson_id,lesson_path,question,choices,answer) values(r.lesson_id,p_path,p_question,p_choices,p_answer)
 on conflict(lesson_id,lesson_path,md5(question),md5(choices::text)) do update set answer=excluded.answer,updated_at=now();
 update public.study_question_reports set status='resolved',response=p_response,handled_at=now() where id=p_report;
end $$;
revoke all on function public.hoho_revise_answer(uuid,text,text,jsonb,text,text,text,text,text) from public,anon;
grant execute on function public.hoho_revise_answer(uuid,text,text,jsonb,text,text,text,text,text) to authenticated;
commit;
