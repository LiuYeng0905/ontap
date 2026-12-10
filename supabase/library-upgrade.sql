begin;
-- Upgrade existing Hoho project; preserves accounts and all nine private files.
create table if not exists public.study_subjects (
 id uuid primary key default gen_random_uuid(), title text not null unique check (char_length(btrim(title)) between 1 and 120),
 position integer not null default 0 check(position between 0 and 100000)
);
create table if not exists public.study_library (
 id uuid primary key default gen_random_uuid(), subject_id uuid not null references public.study_subjects(id),
 title text not null check(char_length(btrim(title)) between 1 and 150),
 path text not null unique check(path ~ '^[a-zA-Z0-9_-]+[.]html$'),
 position integer not null default 0 check(position between 0 and 100000), visible boolean not null default true
);
create table if not exists public.study_history (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references public.study_accounts(id) on delete cascade,
 lesson_id uuid not null references public.study_library(id), opened_at timestamptz not null default now()
);
create index if not exists study_history_user_time on public.study_history(user_id,opened_at desc);
alter table public.study_subjects enable row level security;
alter table public.study_library enable row level security;
alter table public.study_history enable row level security;
revoke all on public.study_subjects,public.study_library,public.study_history from anon,authenticated;
grant select,insert,update on public.study_subjects,public.study_library to authenticated;
grant select,insert on public.study_history to authenticated;
grant all on public.study_subjects,public.study_library,public.study_history to service_role;
create or replace function public.hoho_ready() returns boolean language sql stable security invoker set search_path='' as $$select exists(select 1 from public.study_accounts where id=(select auth.uid()) and active and not must_change)$$;
create or replace function public.hoho_admin() returns boolean language sql stable security invoker set search_path='' as $$select exists(select 1 from public.study_accounts where id=(select auth.uid()) and active and not must_change and role='admin')$$;
revoke all on function public.hoho_ready(),public.hoho_admin() from public,anon;
grant execute on function public.hoho_ready(),public.hoho_admin() to authenticated;
drop policy if exists "Subject read" on public.study_subjects;
create policy "Subject read" on public.study_subjects for select to authenticated using (public.hoho_ready());
drop policy if exists "Subject insert" on public.study_subjects;
create policy "Subject insert" on public.study_subjects for insert to authenticated with check(public.hoho_admin());
drop policy if exists "Subject update" on public.study_subjects;
create policy "Subject update" on public.study_subjects for update to authenticated using(public.hoho_admin()) with check(public.hoho_admin());
drop policy if exists "Library read" on public.study_library;
create policy "Library read" on public.study_library for select to authenticated using(public.hoho_ready() and (visible or public.hoho_admin()));
drop policy if exists "Library insert" on public.study_library;
create policy "Library insert" on public.study_library for insert to authenticated with check(public.hoho_admin());
drop policy if exists "Library update" on public.study_library;
create policy "Library update" on public.study_library for update to authenticated using(public.hoho_admin()) with check(public.hoho_admin());
drop policy if exists "Own history read" on public.study_history;
create policy "Own history read" on public.study_history for select to authenticated using(public.hoho_ready() and user_id=(select auth.uid()));
drop policy if exists "Own history insert" on public.study_history;
create policy "Own history insert" on public.study_history for insert to authenticated with check(public.hoho_ready() and user_id=(select auth.uid()) and exists(select 1 from public.study_library l where l.id=lesson_id));
insert into public.study_subjects(title,position) values ('Bào chế',10),('Dược liệu',20) on conflict(title) do nothing;
insert into public.study_library(subject_id,title,path,position)
select s.id,v.title,v.path,v.position from (values
('Bào chế','Ngày 1 · Thuốc mỡ','bao-che-1.html',10),
('Bào chế','Ngày 2 · Thuốc đặt','bao-che-2.html',20),
('Bào chế','Ngày 3 · Thuốc bột','bao-che-3.html',30),
('Bào chế','Ngày 4 · Thuốc cốm và viên nén (lý thuyết)','bao-che-4.html',40),
('Bào chế','Ngày 5 · Viên nén (điều chế) và nang cứng','bao-che-5.html',50),
('Bào chế','Ngày 6 · Nang mềm và ôn ngày 2–3','bao-che-6.html',60),
('Bào chế','Ngày 7 · Ôn tổng hợp 6 dạng thuốc','bao-che-7.html',70),
('Dược liệu','Thẻ ghi nhớ dược liệu','duoc-lieu-flashcard.html',10),
('Dược liệu','Thi định tính dược liệu','duoc-lieu-dinh-tinh.html',20)
) v(subject,title,path,position) join public.study_subjects s on s.title=v.subject on conflict(path) do nothing;
-- Replace the original broad storage read policy: hidden lessons are blocked at the file layer.
drop policy if exists "Active account reads lessons" on storage.objects;
create policy "Active account reads lessons" on storage.objects for select to authenticated using (
 bucket_id='study-lessons' and public.hoho_ready() and
 (public.hoho_admin() or exists(select 1 from public.study_library l where l.path=storage.objects.name and l.visible))
);
drop policy if exists "Admin uploads lessons" on storage.objects;
create policy "Admin uploads lessons" on storage.objects for insert to authenticated with check(
 bucket_id='study-lessons' and public.hoho_admin() and name ~ '^lesson-[a-f0-9-]{36}[.]html$'
);
drop policy if exists "Admin removes orphan uploads" on storage.objects;
create policy "Admin removes orphan uploads" on storage.objects for delete to authenticated using(
 bucket_id='study-lessons' and public.hoho_admin() and name ~ '^lesson-[a-f0-9-]{36}[.]html$' and not exists(select 1 from public.study_library l where l.path=storage.objects.name)
);
commit;
