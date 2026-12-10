begin;
create table if not exists public.study_google_requests (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null, full_name text not null check(char_length(btrim(full_name)) between 1 and 120),
 student_code text not null check(char_length(btrim(student_code)) between 1 and 50),
 created_at timestamptz not null default now()
);
alter table public.study_google_requests enable row level security;
revoke all on public.study_google_requests from anon,authenticated;
grant select on public.study_google_requests to authenticated;
drop policy if exists "Google request own or admin" on public.study_google_requests;
create policy "Google request own or admin" on public.study_google_requests for select to authenticated
using(user_id=(select auth.uid()) or public.hoho_admin());
create or replace function public.hoho_request_google(p_name text,p_code text)
returns void language plpgsql security definer set search_path='' as $hoho$
declare u uuid:=auth.uid(); e text;
begin
 if u is null or not exists(select 1 from auth.identities where user_id=u and provider='google') then raise exception 'Google sign-in required'; end if;
 select email into e from auth.users where id=u and email_confirmed_at is not null;
 if e is null or exists(select 1 from public.study_accounts where id=u) then raise exception 'Account unavailable'; end if;
 if p_name is null or p_code is null or char_length(btrim(p_name)) not between 1 and 120 or char_length(btrim(p_code)) not between 1 and 50 then raise exception 'Invalid profile'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lower(btrim(p_code)),0));
 if exists(select 1 from public.study_accounts where lower(btrim(student_code))=lower(btrim(p_code))) then raise exception 'MSSV_ALREADY_USED'; end if;
 if exists(select 1 from public.study_google_requests where user_id<>u and lower(btrim(student_code))=lower(btrim(p_code))) then raise exception 'MSSV_PENDING'; end if;
 insert into public.study_google_requests(user_id,email,full_name,student_code) values(u,e,btrim(p_name),btrim(p_code)) on conflict(user_id) do nothing;
end $hoho$;
create or replace function public.hoho_approve_google(p_user uuid)
returns void language plpgsql security definer set search_path='' as $hoho$
declare r public.study_google_requests%rowtype;
begin
 if not public.hoho_admin() then raise exception 'Admin only'; end if;
 select * into r from public.study_google_requests where user_id=p_user for update;
 if not found then raise exception 'Request not found'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(lower(btrim(r.student_code)),0));
 if exists(select 1 from public.study_accounts where lower(btrim(student_code))=lower(btrim(r.student_code))) then raise exception 'MSSV_ALREADY_USED'; end if;
 insert into public.study_accounts(id,email,full_name,student_code,role,active,must_change)
 values(r.user_id,r.email,r.full_name,r.student_code,'student',true,false);
 delete from public.study_google_requests where user_id=p_user;
end $hoho$;
revoke all on function public.hoho_request_google(text,text),public.hoho_approve_google(uuid) from public,anon;
grant execute on function public.hoho_request_google(text,text),public.hoho_approve_google(uuid) to authenticated;
create or replace function public.hoho_cancel_google()
returns void language plpgsql security definer set search_path='' as $hoho$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 delete from public.study_google_requests where user_id=auth.uid();
 if not found then raise exception 'Request not found'; end if;
end $hoho$;
create or replace function public.hoho_reject_google(p_user uuid)
returns void language plpgsql security definer set search_path='' as $hoho$
begin
 if not public.hoho_admin() then raise exception 'Admin only'; end if;
 delete from public.study_google_requests where user_id=p_user;
 if not found then raise exception 'Request not found'; end if;
end $hoho$;
revoke all on function public.hoho_cancel_google(),public.hoho_reject_google(uuid) from public,anon;
grant execute on function public.hoho_cancel_google(),public.hoho_reject_google(uuid) to authenticated;
commit;
