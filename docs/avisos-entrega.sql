-- Only after configuring the provider, testing a controlled destination and checking the queue.
-- Replace PROJECT_REF with the current Supabase project. Never insert a token in this file.
select cron.schedule('neka-personal-delivery','* * * * *',$job$
 select net.http_post(
  url:='https://PROJECT_REF.supabase.co/functions/v1/send-judicial-alert',
  headers:=jsonb_build_object('Content-Type','application/json','x-neka-djen',t.decrypted_secret),
  body:='{}'::jsonb,timeout_milliseconds:=58000)
 from vault.decrypted_secrets t where t.name='neka_djen_worker_token' and length(t.decrypted_secret)>=32
 and exists(select from private.judicial_outbox where state='pending' or
 (state='sending' and updated_at<now()-interval '10 minutes'));
$job$);
