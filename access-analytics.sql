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
  if exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.role='admin') then return; end if;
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


create table if not exists public.study_feature_daily (
 browser_id uuid not null, day date not null, feature text not null,
 opens integer not null default 1 check (opens between 1 and 2880),
 last_seen timestamptz not null,
 primary key(browser_id,day,feature)
);
create index if not exists study_feature_daily_day on public.study_feature_daily(day);
alter table public.study_feature_daily enable row level security;
revoke all on public.study_feature_daily from public,anon,authenticated;
create or replace function public.hoho_record_feature(p_browser uuid,p_feature text)
returns void language plpgsql security definer set search_path='' as $$ 
declare ts timestamptz:=now(); d date:=(ts at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.role='admin') then return; end if;
 if p_browser is null or p_browser='00000000-0000-0000-0000-000000000000'::uuid or p_feature is null or p_feature not in ('study','grade_calc','attendance','timetable','grade_lookup','wrong','history','reports','exam','exam_schedule','goals','conduct','support','lesson_notice') then
 raise exception 'Invalid feature';
 end if;
 insert into public.study_feature_daily as s(browser_id,day,feature,last_seen) values(p_browser,d,p_feature,ts)
 on conflict(browser_id,day,feature) do update set opens=s.opens+1,last_seen=ts
 where s.last_seen<=ts-interval '30 seconds' and s.opens<2880;
end;
$$;
revoke all on function public.hoho_record_feature(uuid,text) from public,anon,authenticated;
grant execute on function public.hoho_record_feature(uuid,text) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.hoho_access_summary(p_days integer DEFAULT 7)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
 if not exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.role='admin' and a.active and not a.must_change) then raise exception 'Access denied' using errcode='42501'; end if;
 if p_days is null or p_days not in (1,7,30) then raise exception 'Invalid period'; end if;
 return jsonb_build_object(
 'visits',(select coalesce(sum(sessions),0) from public.study_browser_access_daily where day between d-p_days+1 and d),
 'browsers',(select count(distinct browser_id) from public.study_browser_access_daily where day between d-p_days+1 and d),
 'students',(select count(distinct v.user_id) from public.study_access_daily v where v.day between d-p_days+1 and d and not exists(select 1 from hoho_private.analytics_exclusions e where e.user_id=v.user_id)),
 'features',(select coalesce(jsonb_agg(to_jsonb(f)),'[]'::jsonb) from (select feature,sum(browser_opens) as opens,count(*) as browsers,jsonb_agg(browser_opens order by browser_opens desc,browser_id) as browser_counts from (select feature,browser_id,sum(opens) as browser_opens from public.study_feature_daily where day between d-p_days+1 and d group by feature,browser_id) b group by feature) f),
 'student_ranking',(select coalesce(jsonb_agg(to_jsonb(r) order by r.last_seen desc nulls last,r.full_name),'[]'::jsonb) from (select a.full_name,a.student_code,coalesce(sum(v.sessions),0) sessions,count(v.day) days,max(v.last_seen) last_seen from public.study_accounts a left join public.study_access_daily v on v.user_id=a.id and v.day between d-p_days+1 and d where a.role='student' and a.active and not a.must_change and not exists(select 1 from hoho_private.analytics_exclusions e where e.user_id=a.id) group by a.id,a.full_name,a.student_code order by max(v.last_seen) desc nulls last,a.full_name limit 10) r));
end; $function$
;
revoke all on function public.hoho_access_summary(integer) from public,anon,authenticated;
grant execute on function public.hoho_access_summary(integer) to authenticated;
commit;
