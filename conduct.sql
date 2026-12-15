create table if not exists public.study_conduct_entries (
 user_id uuid not null references auth.users(id) on delete cascade,
 semester smallint not null check (semester between 1 and 6),
 criterion text not null check (criterion in ('I.1','I.2','II.1','II.2','II.3','II.4','III.1','III.2','IV.1','IV.2','IV.3','V.1','V.2','V.3')),
 entry_key text not null check (char_length(entry_key) between 1 and 36),
 title text not null default '' check (char_length(title)<=160),
 points smallint not null check (points between 0 and 100),
 primary key(user_id,semester,criterion,entry_key),
 check ((entry_key='score' and title='') or (entry_key<>'score' and length(trim(title))>0))
);
alter table public.study_conduct_entries enable row level security;
revoke all on public.study_conduct_entries from anon;
grant select, insert, update, delete on public.study_conduct_entries to authenticated;
create policy "own conduct entries" on public.study_conduct_entries for all to authenticated
using (user_id=(select auth.uid()) and exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role in ('student','admin')))
with check (user_id=(select auth.uid()) and exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role in ('student','admin')));
