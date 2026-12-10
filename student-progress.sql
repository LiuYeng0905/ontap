create table if not exists public.study_student_progress (
 user_id uuid not null references auth.users(id) on delete cascade,
 device_id uuid not null,
 data jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now(),
 primary key(user_id,device_id)
);
alter table public.study_student_progress enable row level security;
grant select,insert,update on public.study_student_progress to authenticated;
drop policy if exists "own study progress" on public.study_student_progress;
create policy "own study progress" on public.study_student_progress for all to authenticated using (user_id=auth.uid() and exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change)) with check (user_id=auth.uid() and exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.active and not a.must_change));
