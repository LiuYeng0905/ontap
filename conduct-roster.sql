create table public.study_conduct_roster (
 sort_order smallint primary key check (sort_order > 0),
 full_name text not null unique check (char_length(btrim(full_name)) between 1 and 120)
);
alter table public.study_conduct_roster enable row level security;
revoke all on public.study_conduct_roster from public, anon, authenticated;
grant select on public.study_conduct_roster to authenticated;
create policy "approved accounts read conduct roster" on public.study_conduct_roster
 for select to authenticated
 using (exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role in ('student','admin')));
-- Seed class names separately from the private class roster; do not commit personal data.
