-- Run in a NEW dedicated Supabase project. No passwords or secret keys belong here.
create table if not exists public.study_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  student_code text unique,
  role text not null default 'student' check (role in ('student','admin')),
  active boolean not null default false,
  must_change boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.study_accounts enable row level security;
revoke all on public.study_accounts from anon, authenticated;
grant select on public.study_accounts to authenticated;
grant all on public.study_accounts to service_role;
drop policy if exists "Read own account" on public.study_accounts;
create policy "Read own account" on public.study_accounts for select to authenticated
using (id = (select auth.uid()));
insert into storage.buckets (id,name,public) values ('study-lessons','study-lessons',false)
on conflict (id) do update set public=false;
drop policy if exists "Active account reads lessons" on storage.objects;
create policy "Active account reads lessons" on storage.objects for select to authenticated
using (bucket_id = 'study-lessons' and exists (
  select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change
));
-- After creating the first admin in Authentication > Users, run manually:
-- insert into public.study_accounts(id,email,full_name,role,active,must_change)
-- select id,email,'Quản trị viên','admin',true,false from auth.users where email='YOUR_ADMIN_EMAIL';
