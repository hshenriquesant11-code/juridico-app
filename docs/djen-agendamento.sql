-- Substituir PROJECT_REF pelo projeto confirmado e configurar o Vault antes do uso.
select cron.schedule('neka-djen-pilot','* * * * *',$job$
select net.http_post(
 url:='https://PROJECT_REF.supabase.co/functions/v1/sync-djen',
 headers:=jsonb_build_object('Content-Type','application/json','x-neka-djen',t.decrypted_secret),
 body:='{}'::jsonb,timeout_milliseconds:=44000)
from vault.decrypted_secrets t
where t.name='neka_djen_worker_token' and length(t.decrypted_secret)>=32
and exists(select from private.djen_gate where available_at<=now())
and exists(select from public.djen_watches w join public.billing_subscriptions b using(organization_id)
 where w.enabled and w.due_at<=now() and b.current_period_start<=now() and b.current_period_end>now()
 and (b.status in ('active','past_due') or (b.status='canceled' and b.cancel_at_period_end)));
$job$) as id;
