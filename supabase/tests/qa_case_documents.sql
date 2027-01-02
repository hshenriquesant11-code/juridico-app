-- Somente no laboratório em memória de scripts/qa-team-mfa.mjs.
-- Metadados de teste, sem bytes de arquivos nem chamadas ao serviço Storage.
begin;
do $$
declare
  u uuid := gen_random_uuid(); v uuid := gen_random_uuid();
  w uuid := gen_random_uuid(); a uuid; b uuid;
begin
  insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
    select id, id::text || '@example.test', now(), '{}'::jsonb
      from unnest(array[u,v,w]) id;
  perform set_config('request.jwt.claim.sub', u::text, true);
  a := public.create_organization('Documentos A');
  perform set_config('request.jwt.claim.sub', v::text, true);
  b := public.create_organization('Documentos B');
  insert into private.internal_offices(organization_id, owner_id) values(a,u), (b,v);
  insert into public.organization_members(organization_id, user_id, role)
    values (a,w,'collaborator');
  perform set_config('qa.owners', array[u,v]::text, true);
  perform set_config('qa.offices', array[a,b]::text, true);
  perform set_config('qa.member', w::text, true);
end $$;

set local role authenticated;
do $$
declare
  owners uuid[] := current_setting('qa.owners')::uuid[];
  offices uuid[] := current_setting('qa.offices')::uuid[];
  member_id uuid := current_setting('qa.member')::uuid;
  docs uuid[] := array[gen_random_uuid(), gen_random_uuid()];
  paths text[] := array[]::text[];
  cid uuid;
begin
  for i in 1..2 loop
    perform set_config('request.jwt.claim.sub', owners[i]::text, true);
    cid := public.save_client_profile(offices[i], null, '{"full_name":"Pessoa fictícia"}');
    paths[i] := offices[i]::text || '/' || cid::text || '/' || docs[i]::text || '.pdf';
    insert into public.case_documents
      (id,organization_id,client_id,storage_path,original_name,mime_type,size_bytes)
      values(docs[i],offices[i],cid,paths[i],'anexo.pdf','application/pdf',128);
    insert into storage.objects(bucket_id,name,metadata)
      values('neka-case-documents', paths[i], '{"mimetype":"application/pdf","size":128}');
    if exists(select from storage.objects where name=paths[i]) then
      raise exception 'Objeto pendente disponível';
    end if;
    perform public.publish_case_document_upload(docs[i]);
  end loop;

  for i in 1..2 loop
    perform set_config('request.jwt.claim.sub', owners[i]::text, true);
    if exists(select from storage.objects where name=paths[i]) then
      raise exception 'Leitura antes do registro';
    end if;
    begin
      perform public.request_document(offices[i],docs[3-i],'nia');
      raise exception 'Documento externo';
    exception when insufficient_privilege then null;end;
    if public.request_document(offices[i],docs[i],'nia') is distinct from paths[i] then
      raise exception 'Caminho incorreto';
    end if;
    if (select array_agg(id) from public.case_documents where id=any(docs) and status='available')
         is distinct from array[docs[i]] or
       (select array_agg(name) from storage.objects where name=any(paths)) is distinct from array[paths[i]] then
      raise exception 'Isolamento ou leitura do próprio anexo incorretos';
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub', owners[1]::text, true);
  perform public.office_sections(offices[1],member_id,array['documentos']);
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  if exists(select from storage.objects where name=paths[1]) then raise exception 'Reutilizou autorização do proprietário';end if;
  perform public.request_document(offices[1],docs[1],'download');
  if (select array_agg(name) from storage.objects where name=any(paths)) is distinct from array[paths[1]] then
    raise exception 'Acesso autorizado do colaborador incorreto';
  end if;
  delete from storage.objects where name=paths[1];
  if found then raise exception 'Colaborador excluiu documento publicado'; end if;

  perform set_config('request.jwt.claim.sub', owners[1]::text, true);
  perform public.office_sections(offices[1],member_id,'{}');
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  begin
    perform public.request_document(offices[1],docs[1],'download');
    raise exception 'Seção revogada ainda aceita autorização';
  exception when insufficient_privilege then null;end;
  if exists(select from public.case_documents where id=any(docs)) or
     exists(select from storage.objects where name=any(paths)) then
    raise exception 'Revogação de Documentos não aplicada';
  end if;
  perform set_config('request.jwt.claim.sub', owners[1]::text, true);
  delete from storage.objects where name=paths[1];
  if not found then raise exception 'Exclusão pelo titular indisponível'; end if;
  perform public.finalize_case_document_deletion(docs[1]);
  if exists(select from public.case_documents where id=docs[1]) then
    raise exception 'Metadados restantes após exclusão';
  end if;
end $$;
reset role;
rollback;
