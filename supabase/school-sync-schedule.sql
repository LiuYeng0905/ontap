-- Run in the existing Hoho project (requires hoho_tkb.refresh and pg_cron).
-- Main refresh hourly; conditional retries if the last successful snapshot is old.
select cron.schedule('hoho-school-sync','0 * * * *','select hoho_tkb.refresh()');
select cron.schedule('hoho-school-sync-retry','10,25 * * * *', $job$
 select hoho_tkb.refresh() where exists (
  select 1 from hoho_tkb.state where id=1
  and coalesce((data->>'updated')::timestamptz,'-infinity'::timestamptz)<now()-interval '65 minutes'
 )
$job$);
