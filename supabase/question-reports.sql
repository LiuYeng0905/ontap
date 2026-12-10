begin;
create table if not exists public.study_question_reports (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references public.study_accounts(id) on delete cascade,
 lesson_id uuid not null references public.study_library(id),
 question text not null check(char_length(btrim(question)) between 1 and 5000),
 reason text not null check(reason in ('answer','content','typo','display','other')),
 detail text not null default '' check(char_length(detail)<=2000),
 status text not null default 'pending' check(status in ('pending','resolved','no_issue')),
 response text not null default '' check(char_length(response)<=2000),
 created_at timestamptz not null default now(),
 handled_at timestamptz
);
create index if not exists study_question_reports_user on public.study_question_reports(user_id,created_at desc);
alter table public.study_question_reports enable row level security;
revoke all on public.study_question_reports from anon,authenticated;
grant select on public.study_question_reports to authenticated;
grant insert(user_id,lesson_id,question,reason,detail) on public.study_question_reports to authenticated;
grant update(status,response,handled_at) on public.study_question_reports to authenticated;
grant all on public.study_question_reports to service_role;
drop policy if exists "Report own or admin" on public.study_question_reports;
create policy "Report own or admin" on public.study_question_reports for select to authenticated using(public.hoho_ready() and (user_id=(select auth.uid()) or public.hoho_admin()));
drop policy if exists "File own report" on public.study_question_reports;
create policy "File own report" on public.study_question_reports for insert to authenticated with check(public.hoho_ready() and user_id=(select auth.uid()) and exists(select 1 from public.study_library l where l.id=lesson_id and (l.visible or public.hoho_admin())));
drop policy if exists "Admin handles report" on public.study_question_reports;
create policy "Admin handles report" on public.study_question_reports for update to authenticated using(public.hoho_admin()) with check(public.hoho_admin());
commit;
