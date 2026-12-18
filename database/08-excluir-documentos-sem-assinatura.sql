-- Exclusão DEFINITIVA de documentos ainda sem assinatura (Geane,
-- 17/12/2026, caso Maria Eduarda em teste: apagar os documentos
-- gerados errados e deixar só a anamnese — "não quero que arquiva,
-- quero que sumaa", só nesse caso).
--
-- A API só tem SELECT/INSERT nas tabelas da ficha; esta função
-- SECURITY DEFINER é quem apaga, no padrão de remove_chart_budget.
-- Regras duras aqui dentro, mesmo se a tela mandar errado:
--   * anamnese nunca é excluída por aqui;
--   * documento assinado, parcialmente assinado ou com qualquer
--     assinatura registrada nunca é excluído;
--   * a versão precisa ser a mesma que a tela viu (ninguém exclui
--     documento alterado depois de abrir o modal);
--   * junto somem o registro de autorização de imagem ainda pendente
--     vinculado, as sessões de assinatura que só reuniam esses
--     documentos e os eventos do histórico que guardavam cópia do
--     documento (before/after) — some de verdade, não fica no
--     histórico;
--   * sessão que também reúne documento mantido (ex.: anamnese)
--     continua existindo, só perde os documentos excluídos da lista;
--   * nenhum evento novo com o conteúdo excluído é gravado; fica só
--     o recibo de idempotência com os IDs apagados.
-- A chave de exclusão e o papel de administradora são conferidos no
-- servidor (lib/patient-chart.js) antes de chamar esta função.

CREATE OR REPLACE FUNCTION geane_sheet.remove_unsigned_patient_documents(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE
 person uuid:=(b->>'personId')::uuid;
 request_id uuid:=(b->>'requestId')::uuid;
 docs jsonb:=b->'documents';
 doc_ids uuid[];
 found_count integer;
 linked_ids uuid[]:='{}';
 session_row record;
 remaining_ids jsonb;
 answer jsonb;
BEGIN
 IF person IS NULL OR request_id IS NULL OR jsonb_typeof(docs)<>'array'
    OR jsonb_array_length(docs)<1 OR jsonb_array_length(docs)>100
    OR coalesce(b->>'fingerprint','')='' THEN
  RAISE EXCEPTION 'Confira os documentos sem assinatura que serão excluídos.' USING ERRCODE='22023';
 END IF;
 SELECT array_agg((item->>'id')::uuid) INTO doc_ids FROM jsonb_array_elements(docs) item;
 IF (SELECT count(DISTINCT x) FROM unnest(doc_ids) x)<>cardinality(doc_ids) THEN
  RAISE EXCEPTION 'Confira os documentos sem assinatura que serão excluídos.' USING ERRCODE='22023';
 END IF;

 PERFORM 1 FROM people WHERE id=person FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente não encontrada.' USING ERRCODE='P0002'; END IF;

 -- Reenvio do mesmo pedido devolve o recibo, sem apagar de novo.
 SELECT result INTO answer FROM patient_chart_requests
  WHERE id=request_id AND person_id=person
    AND operation='patient-document-delete-unsigned'
    AND fingerprint=b->>'fingerprint';
 IF answer IS NOT NULL THEN RETURN answer; END IF;
 IF EXISTS(SELECT 1 FROM patient_chart_requests WHERE id=request_id) THEN
  RAISE EXCEPTION 'Este envio já foi usado em outra alteração. Reabra a ficha.' USING ERRCODE='22023';
 END IF;

 -- Trava os documentos e confere um a um.
 PERFORM 1 FROM patient_chart_entries
  WHERE person_id=person AND kind='patient-document' AND id=ANY(doc_ids)
  FOR UPDATE;
 SELECT count(*) INTO found_count FROM patient_chart_entries
  WHERE person_id=person AND kind='patient-document' AND id=ANY(doc_ids);
 IF found_count<>cardinality(doc_ids) THEN
  RAISE EXCEPTION 'Documento não encontrado nesta ficha. Atualize a ficha antes de excluir.' USING ERRCODE='P0002';
 END IF;
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(docs) item
  JOIN patient_chart_entries e ON e.id=(item->>'id')::uuid
  WHERE e.version<>(item->>'version')::integer
 ) THEN
  RAISE EXCEPTION 'Um documento mudou em outra janela. Atualize a ficha antes de excluir.' USING ERRCODE='40001';
 END IF;
 IF EXISTS(
  SELECT 1 FROM patient_chart_entries e
  WHERE e.id=ANY(doc_ids) AND e.data->>'category'='anamnesis'
 ) THEN
  RAISE EXCEPTION 'A anamnese não é excluída por aqui.' USING ERRCODE='22023';
 END IF;
 IF EXISTS(
  SELECT 1 FROM patient_chart_entries e
  WHERE e.id=ANY(doc_ids) AND (
   e.data->>'status' NOT IN ('draft','awaiting-review','awaiting-fill','filled','reviewed','awaiting-signature','sent','needs-update','refused','cancelled','superseded','archived')
   OR (jsonb_typeof(e.data->'signatures')='array' AND jsonb_array_length(e.data->'signatures')>0)
  )
 ) THEN
  RAISE EXCEPTION 'Só documento ainda sem nenhuma assinatura pode ser excluído definitivamente. Documento assinado fica no prontuário.' USING ERRCODE='22023';
 END IF;

 -- Autorização de imagem ainda pendente vinculada ao termo excluído
 -- some junto. Autorização já decidida (ativa/recusada/revogada) é
 -- registro da paciente: nesse caso nada é apagado.
 IF EXISTS(
  SELECT 1 FROM patient_chart_entries e
  WHERE e.person_id=person AND e.kind='image-authorization'
    AND e.data->>'documentId'=ANY(SELECT x::text FROM unnest(doc_ids) x)
    AND coalesce(e.data->>'status','pending')<>'pending'
 ) THEN
  RAISE EXCEPTION 'Há uma autorização de imagem já decidida vinculada a um desses documentos. Confira a ficha antes de excluir.' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(array_agg(e.id),'{}') INTO linked_ids
  FROM patient_chart_entries e
  WHERE e.person_id=person AND e.kind='image-authorization'
    AND e.data->>'documentId'=ANY(SELECT x::text FROM unnest(doc_ids) x);

 -- Outro registro mantido apontando para o documento (aditivo,
 -- nota fiscal etc.) impede a exclusão: nada some deixando vínculo
 -- quebrado.
 IF EXISTS(
  SELECT 1 FROM patient_chart_entries e
  WHERE e.person_id=person AND NOT (e.id=ANY(doc_ids)) AND NOT (e.id=ANY(linked_ids))
    AND e.kind NOT IN ('signature-session')
    AND (e.data->>'documentId'=ANY(SELECT x::text FROM unnest(doc_ids) x)
      OR e.data->>'originalDocumentId'=ANY(SELECT x::text FROM unnest(doc_ids) x))
 ) THEN
  RAISE EXCEPTION 'Outro registro da ficha está vinculado a um desses documentos. Confira a ficha antes de excluir.' USING ERRCODE='22023';
 END IF;

 -- Sessões de assinatura: as que só reuniam documentos excluídos
 -- somem junto; as que também reúnem documento mantido continuam,
 -- só sem os excluídos na lista.
 FOR session_row IN
  SELECT e.id,e.data FROM patient_chart_entries e
  WHERE e.person_id=person AND e.kind='signature-session'
    AND EXISTS(
     SELECT 1 FROM jsonb_array_elements_text(coalesce(e.data->'documentIds','[]'::jsonb)) d
     WHERE d=ANY(SELECT x::text FROM unnest(doc_ids) x))
  FOR UPDATE
 LOOP
  SELECT coalesce(jsonb_agg(d),'[]'::jsonb) INTO remaining_ids
   FROM jsonb_array_elements_text(coalesce(session_row.data->'documentIds','[]'::jsonb)) d
   WHERE NOT (d=ANY(SELECT x::text FROM unnest(doc_ids) x));
  IF jsonb_array_length(remaining_ids)=0 THEN
   linked_ids:=linked_ids||session_row.id;
  ELSE
   UPDATE patient_chart_entries
    SET data=jsonb_set(data,'{documentIds}',remaining_ids),version=version+1,updated_at=now()
    WHERE id=session_row.id;
  END IF;
 END LOOP;

 -- Histórico: eventos que guardavam cópia do documento (ou dos
 -- registros vinculados apagados) somem junto.
 DELETE FROM relationship_events e
  WHERE e.person_id=person AND e.kind LIKE 'chart:%'
    AND (e.payload->'before'->>'id'=ANY(SELECT x::text FROM unnest(doc_ids||linked_ids) x)
      OR e.payload->'after'->>'id'=ANY(SELECT x::text FROM unnest(doc_ids||linked_ids) x));
 -- Recibos antigos que apontavam para o documento excluído.
 DELETE FROM patient_chart_requests r
  WHERE r.person_id=person AND r.id<>request_id
    AND r.result->>'id'=ANY(SELECT x::text FROM unnest(doc_ids||linked_ids) x);

 DELETE FROM patient_chart_entries WHERE id=ANY(doc_ids||linked_ids);

 answer:=jsonb_build_object(
  'deleted',cardinality(doc_ids),
  'deletedIds',to_jsonb(doc_ids),
  'linkedDeleted',coalesce(cardinality(linked_ids),0));
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result)
  VALUES(request_id,person,'patient-document-delete-unsigned',b->>'fingerprint',answer);
 RETURN answer;
END $$;

REVOKE ALL ON FUNCTION geane_sheet.remove_unsigned_patient_documents(jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.remove_unsigned_patient_documents(jsonb) TO geane_backend;
