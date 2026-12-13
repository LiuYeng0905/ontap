create or replace function public.hoho_record_student(p_browser uuid)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); ts timestamptz:=now(); d date:=(ts at time zone 'Asia/Ho_Chi_Minh')::date;
begin
 if exists(select 1 from hoho_private.analytics_exclusions e where e.user_id=uid) then return; end if;
 if not exists(select 1 from public.study_accounts a where a.id=uid and a.role='student' and a.active and not a.must_change) then raise exception 'Access denied' using errcode='42501'; end if;
 perform public.hoho_record_browser(p_browser);
 insert into public.study_access_daily as s(user_id,day,last_seen,devices) values(uid,d,ts,array[p_browser::text])
 on conflict(user_id,day) do update set sessions=s.sessions+case when s.last_seen<=ts-interval '30 minutes' then 1 else 0 end,
 last_seen=case when s.last_seen<=ts-interval '30 minutes' then ts else s.last_seen end,
 devices=case when p_browser::text=any(s.devices) then s.devices else array_append(s.devices,p_browser::text) end
 where s.last_seen<=ts-interval '30 minutes' or not (p_browser::text=any(s.devices));
end;$$;
revoke all on function public.hoho_record_student(uuid) from public,anon,authenticated;
grant execute on function public.hoho_record_student(uuid) to authenticated;