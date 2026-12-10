-- Run in Supabase SQL Editor before using the exam schedule.
create table if not exists public.study_exam_schedule (
 subject_id uuid primary key references public.study_subjects(id) on delete cascade,
 exam_date date not null,
 start_date date not null,
 check (exam_date > start_date)
);
alter table public.study_exam_schedule enable row level security;
grant select, insert, update, delete on public.study_exam_schedule to authenticated;
create policy "schedule read active members" on public.study_exam_schedule for select to authenticated using (exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change));
create policy "schedule admin write" on public.study_exam_schedule for all to authenticated using (exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change and a.role='admin')) with check (exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change and a.role='admin'));
