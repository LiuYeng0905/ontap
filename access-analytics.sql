-- Run in Supabase SQL Editor, even if the previous version was installed.
-- Existing student records are retained; browser totals start with this version.
begin;
create table if not exists public.study_access_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  sessions integer not null default 1,
  last_seen timestamptz not null,
  features text[] not null default '{}',
  devices text[] not null default '{}',
  primary key (user_id, day)
);
create index if not exists study_access_daily_day on public.study_access_daily(day);
alter table public.study_access_daily enable row level security;
revoke all on public.study_access_daily from public, anon, authenticated;

create table if not exists public.study_browser_access_daily (
  browser_id uuid not null,
  day date not null,
  sessions smallint not null default 1 check (sessions between 1 and 48),
  last_seen timestamptz not null,
  primary key (browser_id, day)
);
create index if not exists study_browser_access_daily_day on public.study_browser_access_daily(day);
alter table public.study_browser_access_daily enable row level security;
revoke all on public.study_browser_access_daily from public, anon, authenticated;

-- Public, write-only RPC. Never accepts a URL, IP, timestamp, or arbitrary count.
create or replace function public.hoho_record_browser(p_browser uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare ts timestamptz := now(); d date := (ts at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if p_browser is null or p_browser = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Invalid browser id';
  end if;
  insert into public.study_browser_access_daily as s(browser_id,day,last_seen)
  values(p_browser,d,ts)
  on conflict(browser_id,day) do update
    set sessions=s.sessions+1,last_seen=ts
    where s.last_seen <= ts-interval '30 minutes' and s.sessions<48;
end;
$$;
revoke all on function public.hoho_record_browser(uuid) from public,anon,authenticated;
grant execute on function public.hoho_record_browser(uuid) to anon,authenticated;

-- At most one record per approved student per Vietnam calendar day.
create or replace function public.hoho_record_student()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); ts timestamptz := now();
begin
  if not exists(select 1 from public.study_accounts a where a.id=uid and a.role='student' and a.active and not a.must_change) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  insert into public.study_access_daily(user_id,day,last_seen)
  values(uid,(ts at time zone 'Asia/Ho_Chi_Minh')::date,ts)
  on conflict(user_id,day) do nothing;
end;
$$;
revoke all on function public.hoho_record_student() from public,anon,authenticated;
grant execute on function public.hoho_record_student() to authenticated;

-- Stop obsolete clients from writing periodic heartbeats.
do $$ begin
  if to_regprocedure('public.hoho_record_access(text,text)') is not null then
    execute 'revoke all on function public.hoho_record_access(text,text) from public,anon,authenticated';
  end if;
end $$;

create or replace function public.hoho_access_summary(p_days integer default 7)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if not exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.role='admin' and a.active and not a.must_change) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_days is null or p_days not in (1,7,30) then raise exception 'Invalid period'; end if;
  return jsonb_build_object(
    'visits', (select coalesce(sum(sessions),0) from public.study_browser_access_daily where day between d-p_days+1 and d),
    'browsers', (select count(distinct browser_id) from public.study_browser_access_daily where day between d-p_days+1 and d),
    'students', (select count(distinct user_id) from public.study_access_daily where day between d-p_days+1 and d)
  );
end;
$$;
revoke all on function public.hoho_access_summary(integer) from public,anon,authenticated;
grant execute on function public.hoho_access_summary(integer) to authenticated;
commit;
