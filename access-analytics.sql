-- Run once in Supabase SQL Editor. Safe to rerun.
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

create or replace function public.hoho_record_access(p_feature text, p_device text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ts timestamptz := now();
  d date := (ts at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if not exists (select 1 from public.study_accounts a where a.id=uid and a.role='student' and a.active and not a.must_change) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_feature is null or p_feature not in ('study','wrong','exam','history','reports','account') or
     p_device is null or p_device not in ('mobile','desktop') then
    raise exception 'Invalid analytics value';
  end if;
  insert into public.study_access_daily as s(user_id, day, last_seen, features, devices)
  values(uid,d,ts,array[p_feature],array[p_device])
  on conflict(user_id,day) do update set
    sessions=s.sessions + case when s.last_seen <= ts - interval '30 minutes' then 1 else 0 end,
    last_seen=greatest(s.last_seen,ts),
    features=case when p_feature=any(s.features) then s.features else array_append(s.features,p_feature) end,
    devices=case when p_device=any(s.devices) then s.devices else array_append(s.devices,p_device) end
  where s.last_seen <= ts - interval '5 minutes'
     or not(p_feature=any(s.features)) or not(p_device=any(s.devices));
end;
$$;
revoke all on function public.hoho_record_access(text,text) from public,anon,authenticated;
grant execute on function public.hoho_record_access(text,text) to authenticated;

create or replace function public.hoho_access_summary(p_days integer default 7)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if not exists(select 1 from public.study_accounts a where a.id=auth.uid() and a.role='admin' and a.active and not a.must_change) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_days is null or p_days not in (7,30) then raise exception 'Invalid period'; end if;
  return jsonb_build_object(
    'today', (select coalesce(sum(sessions),0) from public.study_access_daily where day=d),
    'yesterday', (select coalesce(sum(sessions),0) from public.study_access_daily where day=d-1),
    'active', (select count(*) from public.study_access_daily where day=d),
    'students', (select count(*) from public.study_accounts where role='student' and active and not must_change),
    'total', (select coalesce(sum(sessions),0) from public.study_access_daily),
    'online', (select count(distinct user_id) from public.study_access_daily where day>=d-1 and last_seen>=now()-interval '10 minutes'),
    'unique', (select count(distinct user_id) from public.study_access_daily where day>=d-p_days+1),
    'daily', (select jsonb_agg(jsonb_build_object('day',g.day::date,'visits',coalesce(t.visits,0)) order by g.day)
      from generate_series((d-p_days+1)::timestamp,d::timestamp,interval '1 day') g(day)
      left join (select day,sum(sessions) visits from public.study_access_daily where day>=d-p_days+1 group by day) t on t.day=g.day::date),
    'features', (select coalesce(jsonb_object_agg(k,n),'{}'::jsonb) from
      (select k,count(*) n from public.study_access_daily cross join lateral unnest(features) f(k) where day>=d-p_days+1 group by k) x),
    'devices', (select coalesce(jsonb_object_agg(k,n),'{}'::jsonb) from
      (select k,count(*) n from public.study_access_daily cross join lateral unnest(devices) f(k) where day>=d-p_days+1 group by k) x)
  );
end;
$$;
revoke all on function public.hoho_access_summary(integer) from public,anon,authenticated;
grant execute on function public.hoho_access_summary(integer) to authenticated;
commit;
