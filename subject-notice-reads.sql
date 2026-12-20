create table public.study_notice_reads (
 user_id uuid not null references public.study_accounts(id) on delete cascade,
 lesson_id uuid not null references public.study_library(id) on delete cascade,
 primary key(user_id,lesson_id)
);
alter table public.study_notice_reads enable row level security;
revoke all on public.study_notice_reads from public,anon,authenticated;
grant select,insert on public.study_notice_reads to authenticated;
create policy own_notice_reads on public.study_notice_reads for select to authenticated
 using (user_id=(select auth.uid()) and (select public.hoho_ready()));
create policy acknowledge_visible on public.study_notice_reads for insert to authenticated
 with check (user_id=(select auth.uid()) and (select public.hoho_ready()) and exists
 (select 1 from public.study_library l where l.id=lesson_id and l.visible and l.first_published_at>'epoch'));
create or replace view public.hoho_new_lessons with (security_invoker=true) as
select l.id,l.path,l.first_published_at from public.study_library l
where l.visible and l.first_published_at > 'epoch'
and not exists (select 1 from public.study_history h where h.user_id=(select auth.uid()) and h.lesson_id=l.id)
and not exists (select 1 from public.study_notice_reads r where r.user_id=(select auth.uid()) and r.lesson_id=l.id);
