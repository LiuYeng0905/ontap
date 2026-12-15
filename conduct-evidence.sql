create table if not exists public.study_conduct_evidence (
 semester smallint not null check (semester between 1 and 6),
 sort_order smallint not null check (sort_order > 0),
 full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
 folder_url text not null check (folder_url ~ '^https://drive[.]google[.]com/drive/folders/[A-Za-z0-9_-]+$'),
 primary key (semester, full_name), unique (semester, sort_order)
);
alter table public.study_conduct_evidence enable row level security;
revoke all on public.study_conduct_evidence from public, anon, authenticated;
grant select on public.study_conduct_evidence to authenticated;
drop policy if exists "approved accounts read conduct evidence" on public.study_conduct_evidence;
create policy "approved accounts read conduct evidence" on public.study_conduct_evidence for select to authenticated
 using (exists(select 1 from public.study_accounts a where a.id=(select auth.uid()) and a.active and not a.must_change and a.role in ('student','admin')));
-- Import verified class links privately, never commit student names and URLs.
