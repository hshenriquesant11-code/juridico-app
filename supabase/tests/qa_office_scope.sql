-- Laboratório PGlite. Apenas dados sintéticos e metadados de arquivos em memória.
begin;
do $$
declare
  holder uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  teammate uuid := gen_random_uuid();
  office_a uuid;
  office_b uuid;
  client_id_a uuid;
  revision_a timestamptz;
  upload_id uuid := gen_random_uuid();
  cleanup_id uuid := gen_random_uuid();
  prefix text;
  attempt int;
  form constant jsonb := '{"full_name":"Ficha de teste","rg":"TESTE"}';
begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    select id, id::text || '@example.test', now(), '{}'::jsonb
      from unnest(array[holder, other_user, teammate]) id;
  insert into auth.mfa_factors (user_id, status) values (holder, 'verified');
  perform set_config('neka.qa.aal', 'aal2', true);
  perform set_config('request.jwt.claim.sub', other_user::text, true);
  office_b := public.create_organization('Escritório de teste B');
  perform set_config('request.jwt.claim.sub', holder::text, true);
  office_a := public.create_organization('Escritório de teste A');
  insert into public.organization_members (organization_id, user_id, role)
    values (office_a, teammate, 'lawyer');

  set local role authenticated;
  if public.office_trial(office_a, true)->>'state' is distinct from 'trial'
  then raise exception 'Teste não ativado'; end if;
  if public.has_active_organization_subscription(office_a) is not true
  then raise exception 'Acesso autorizado ao teste indisponível'; end if;
  client_id_a := public.save_client_profile(office_a, null, form);
  select updated_at into strict revision_a from public.clients where id = client_id_a;
  prefix := office_a::text || '/' || client_id_a::text || '/';
  insert into public.case_documents
    (id, organization_id, client_id, storage_path, original_name, mime_type, size_bytes)
    select doc, office_a, client_id_a, prefix || doc::text || '.pdf', 'teste.pdf', 'application/pdf', 128
    from unnest(array[upload_id, cleanup_id]) doc;
  insert into storage.objects (bucket_id, name, metadata)
    values ('neka-case-documents', prefix || upload_id::text || '.pdf', '{"mimetype":"application/pdf","size":128}');

  -- Mesmo titular sem o segundo fator e outro titular de escritório com sessão completa.
  for attempt in 1..2 loop
    if attempt = 1 then
      perform set_config('neka.qa.aal', 'aal1', true);
    else
      perform set_config('neka.qa.aal', 'aal2', true);
      perform set_config('request.jwt.claim.sub', other_user::text, true);
      perform public.office_trial(office_b, true);
      if public.has_active_organization_subscription(office_b) is not true
      then raise exception 'Escritório B indisponível'; end if;
    end if;
    if public.has_active_organization_subscription(office_a) is not false
    then raise exception 'Consulta de acesso indevida (%)', attempt; end if;
    begin
      perform public.office_trial(office_a, true);
      raise exception 'Consulta de teste indevida (%)', attempt;
    exception when insufficient_privilege then null; end;
    begin
      perform public.office_sections(office_a, teammate, array['clientes']);
      raise exception 'Alteração de permissões indevida (%)', attempt;
    exception when insufficient_privilege then null; end;
    begin
      perform public.client_identity(office_a, client_id_a);
      raise exception 'Leitura de identificação indevida (%)', attempt;
    exception when insufficient_privilege then null; end;
    begin
      perform public.save_client_profile(office_a, client_id_a, form, revision_a);
      raise exception 'Edição de ficha indevida (%)', attempt;
    exception when insufficient_privilege then null; end;
    begin
      perform public.publish_case_document_upload(upload_id);
      raise exception 'Publicação de documento indevida (%)', attempt;
    exception when insufficient_privilege then null; end;
    begin
      perform public.finalize_case_document_deletion(cleanup_id);
      raise exception 'Limpeza de metadados indevida (%)', attempt;
    exception when insufficient_privilege then null; end;
  end loop;

  -- O titular pode concluir o envio e limpar a pendência após confirmar o segundo fator.
  perform set_config('request.jwt.claim.sub', holder::text, true);
  perform public.publish_case_document_upload(upload_id);
  perform public.finalize_case_document_deletion(cleanup_id);
  perform public.finalize_case_document_deletion(cleanup_id);
  if (select status from public.case_documents where id = upload_id) is distinct from 'available'
     or exists(select from public.case_documents where id = cleanup_id)
  then raise exception 'Ciclo de documentos incorreto'; end if;

  begin
    perform public.office_sections(office_a, teammate, array['identidade']);
    raise exception 'Identificação sem acesso a clientes';
  exception when insufficient_privilege then null; end;
  begin
    perform public.office_sections(office_a, teammate, array['financeiro']);
    raise exception 'Acesso ao financeiro sem função administrativa';
  exception when insufficient_privilege then null; end;
  perform public.office_sections(office_a, teammate, array['clientes','identidade']);
  perform set_config('request.jwt.claim.sub', teammate::text, true);
  if (public.client_identity(office_a, client_id_a)->>'rg') is distinct from 'TESTE'
  then raise exception 'Identificação indisponível para membro autorizado'; end if;
  perform set_config('request.jwt.claim.sub', holder::text, true);
  perform public.office_sections(office_a, teammate, array['clientes']);
  perform set_config('request.jwt.claim.sub', teammate::text, true);
  begin
    perform public.client_identity(office_a, client_id_a);
    raise exception 'Leitura mantida após revogação de identificação';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_client_profile(office_a, client_id_a, form, revision_a);
    raise exception 'Gravação mantida após revogação de identificação';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
