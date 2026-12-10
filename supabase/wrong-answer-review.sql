begin;
create table if not exists public.study_wrong_answers (
 user_id uuid not null default auth.uid() references public.study_accounts(id) on delete cascade,
 lesson_id uuid not null references public.study_library(id),
 question_key text not null check(question_key ~ '^[0-9a-f]{64}$'),
 question text not null check(char_length(question) between 1 and 5000),
 choices jsonb not null check(jsonb_typeof(choices)='array' and jsonb_array_length(choices) between 2 and 8 and octet_length(choices::text)<=20000),
 correct_index integer not null check(correct_index>=0 and correct_index<jsonb_array_length(choices)),
 wrong_index integer not null check(wrong_index>=0 and wrong_index<jsonb_array_length(choices) and wrong_index<>correct_index),
 resolved boolean not null default false,
 updated_at timestamptz not null default now(),
 primary key(user_id,lesson_id,question_key)
);
alter table public.study_wrong_answers enable row level security;
revoke all on public.study_wrong_answers from anon,authenticated;
grant select,insert,update on public.study_wrong_answers to authenticated;
grant all on public.study_wrong_answers to service_role;
drop policy if exists "Own wrong answers read" on public.study_wrong_answers;
create policy "Own wrong answers read" on public.study_wrong_answers for select to authenticated using (
 user_id=(select auth.uid()) and public.hoho_ready() and exists(select 1 from public.study_library l where l.id=lesson_id and (l.visible or public.hoho_admin()))
);
drop policy if exists "Own wrong answers insert" on public.study_wrong_answers;
create policy "Own wrong answers insert" on public.study_wrong_answers for insert to authenticated with check (
 user_id=(select auth.uid()) and public.hoho_ready() and exists(select 1 from public.study_library l where l.id=lesson_id and (l.visible or public.hoho_admin()))
);
drop policy if exists "Own wrong answers update" on public.study_wrong_answers;
create policy "Own wrong answers update" on public.study_wrong_answers for update to authenticated using (
 user_id=(select auth.uid()) and public.hoho_ready() and exists(select 1 from public.study_library l where l.id=lesson_id and (l.visible or public.hoho_admin()))
) with check (
 user_id=(select auth.uid()) and public.hoho_ready() and exists(select 1 from public.study_library l where l.id=lesson_id and (l.visible or public.hoho_admin()))
);
commit;
