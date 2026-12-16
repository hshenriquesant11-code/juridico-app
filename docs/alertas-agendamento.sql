-- 1. Lembretes internos, sem envio.
select cron.schedule('neka-personal-deadlines','*/15 * * * *','select public.prepare_personal_deadlines()');

-- 2. Opcional. Após autorização, substituir PROJECT_REF e conferir os canais ativos.
do $setup$
begin
 if 'PROJECT_REF' !~ '^[a-z0-9]{20}$' then raise notice 'Entrega externa desativada';return;end if;
 perform cron.schedule('neka-personal-delivery','* * * * *',$job$
  select net.http_post(
   url:='https://PROJECT_REF.supabase.co/functions/v1/send-judicial-alert',
   headers:=jsonb_build_object('Content-Type','application/json','x-neka-djen',t.decrypted_secret),
   body:='{}'::jsonb,timeout_milliseconds:=20000)
  from vault.decrypted_secrets t
  where t.name='neka_djen_worker_token' and length(t.decrypted_secret)>=32
  and exists(select from private.judicial_outbox where (state='pending' and created_at>now()-interval '24 hours')
    or (state='sending' and updated_at<now()-interval '10 minutes'));
 $job$);
end $setup$;
