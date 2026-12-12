-- Shared course and semester metadata; personal scores remain in study_student_progress.
create table if not exists public.study_grade_semesters (
 id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,80}$'),
 title text not null check (char_length(btrim(title)) between 1 and 80),
 position integer not null check (position >= 0)
);
create table if not exists public.study_grade_subjects (
 id text primary key check (id ~ '^[a-zA-Z0-9_-]{1,80}$'),
 semester_id text not null references public.study_grade_semesters(id) on delete restrict,
 name text not null check (char_length(btrim(name)) between 1 and 150),
 credits integer not null check (credits between 1 and 30),
 exam_mode text not null default 'equal' check (exam_mode in ('equal','30-70')),
 position integer not null check (position >= 0),
 archived boolean not null default false
);
create index if not exists study_grade_subjects_semester_idx on public.study_grade_subjects(semester_id, position);
alter table public.study_grade_semesters enable row level security;
alter table public.study_grade_subjects enable row level security;
revoke all on public.study_grade_semesters,public.study_grade_subjects from anon;
revoke delete,truncate on public.study_grade_semesters,public.study_grade_subjects from authenticated;
grant select,insert,update on public.study_grade_semesters,public.study_grade_subjects to authenticated;
create policy "Approved accounts read grade semesters" on public.study_grade_semesters for select to authenticated
 using ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role in ('admin','student'))));
create policy "Admins insert grade semesters" on public.study_grade_semesters for insert to authenticated
 with check ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role='admin')));
create policy "Admins update grade semesters" on public.study_grade_semesters for update to authenticated
 using ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role='admin')))
 with check ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role='admin')));
create policy "Approved accounts read grade subjects" on public.study_grade_subjects for select to authenticated
 using ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role in ('admin','student'))));
create policy "Admins insert grade subjects" on public.study_grade_subjects for insert to authenticated
 with check ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role='admin')));
create policy "Admins update grade subjects" on public.study_grade_subjects for update to authenticated
 using ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role='admin')))
 with check ((select exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role='admin')));
insert into public.study_grade_semesters(id,title,position) values ('hk3','Học kỳ 3',3) on conflict (id) do nothing;
insert into public.study_grade_subjects(id,semester_id,name,credits,position) values
 ('hk3-1','hk3','Vi sinh - Ký sinh trùng',1,1),
 ('hk3-2','hk3','Tâm lý',2,2),
 ('hk3-3','hk3','Dược liệu',4,3),
 ('hk3-4','hk3','Tin học',3,4),
 ('hk3-5','hk3','Nghiên cứu khoa học',2,5),
 ('hk3-6','hk3','Hóa dược',4,6),
 ('hk3-7','hk3','Bào chế',5,7) on conflict (id) do nothing;
