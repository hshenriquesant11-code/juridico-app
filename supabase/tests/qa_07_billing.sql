-- Read-only. No customer IDs, raw provider errors or webhook bodies.
select status, event_type, count(*) as events,
  count(*) filter (where attempts >= 12 and status='failed') as exhausted,
  count(*) filter (where status='processing' and locked_at < now()-interval '30 minutes') as stale,
  count(*) filter (where status='failed' and external_reference is null) as missing_reference,
  min(received_at) as oldest, max(received_at) as newest
from public.billing_webhook_events
where status in ('failed','processing','pending')
group by status,event_type order by status,event_type;
