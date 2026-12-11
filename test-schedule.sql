-- Run once in Supabase SQL Editor to enable review schedules for tests.
begin;
create table if not exists public.study_test_schedule (
 subject_id uuid primary key references public.study_subjects(id) on delete cascade,
 exam_date date not null,
 start_date date not null,
 check (exam_date > start_date)
);
alter table public.study_test_schedule enable row level security;
revoke all on public.study_test_schedule from anon;
grant select, insert, update, delete on public.study_test_schedule to authenticated;
drop policy if exists "test schedule read active members" on public.study_test_schedule;
create policy "test schedule read active members" on public.study_test_schedule for select to authenticated using (exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change));
drop policy if exists "test schedule admin write" on public.study_test_schedule;
create policy "test schedule admin write" on public.study_test_schedule for all to authenticated using (exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change and a.role='admin')) with check (exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change and a.role='admin'));
commit;
