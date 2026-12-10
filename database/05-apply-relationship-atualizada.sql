-- RASCUNHO — NÃO APLICADO EM PRODUÇÃO.
-- Só a função geane_sheet.apply_relationship atualizada (Lote 1: novos
-- resultados "no_response", "satisfied" e "clinical_complaint" e o ramo
-- ELSIF para tarefas de procedimento). Extraída de database/geane_sheet.sql
-- (linhas 577–787) com CREATE OR REPLACE, para aplicar sozinha no SQL
-- Editor do Supabase sem rodar o arquivo inteiro. Não altera nenhum
-- dado existente; só amplia os resultados aceitos.
--

CREATE OR REPLACE FUNCTION geane_sheet.apply_relationship(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p relationship_profiles%ROWTYPE;t relationship_tasks%ROWTYPE;c relationship_cadences%ROWTYPE;pr relationship_procedures%ROWTYPE;q relationship_quotes%ROWTYPE;
 old_record records%ROWTYPE;prior relationship_requests%ROWTYPE;step jsonb;cid uuid;tid uuid;eid uuid;answer jsonb:='{}';before_value jsonb;after_value jsonb;day date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;
 outcome text;actor text:=coalesce(nullif(b->>'actorName',''),'Acesso aberto');
BEGIN
 IF NOT EXISTS(SELECT 1 FROM geane_sheet.people WHERE id=(b->>'personId')::uuid) THEN RAISE EXCEPTION 'Paciente n�o encontrado' USING ERRCODE='P0002';END IF;
 IF b->>'requestId' IS NOT NULL THEN
  SELECT * INTO prior FROM relationship_requests WHERE id=(b->>'requestId')::uuid;
  IF FOUND THEN IF prior.person_id<>(b->>'personId')::uuid OR prior.operation<>op OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Identificador j� usado em outra altera��o. Atualize a ficha' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 END IF;
 INSERT INTO relationship_profiles(id,person_id,contact_preference) VALUES((b->>'personId')::uuid,(b->>'personId')::uuid,CASE WHEN EXISTS(SELECT 1 FROM people WHERE id=(b->>'personId')::uuid AND patient_pause->>'outcome'='no_interest') THEN 'no_interest' ELSE coalesce(b->>'initialContactPreference','allowed') END) ON CONFLICT(id) DO NOTHING;
 SELECT * INTO p FROM relationship_profiles WHERE id=(b->>'personId')::uuid FOR UPDATE;
 IF b->>'requestId' IS NOT NULL THEN
  SELECT * INTO prior FROM relationship_requests WHERE id=(b->>'requestId')::uuid;
  IF FOUND THEN IF prior.person_id<>(b->>'personId')::uuid OR prior.operation<>op OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Identificador j� usado em outra altera��o. Atualize a ficha' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 END IF;
 IF p.version<>coalesce((b->>'personVersion')::integer,0) THEN RAISE EXCEPTION 'O relacionamento mudou em outra janela. Atualize a ficha antes de salvar' USING ERRCODE='40001';END IF;
 before_value:=to_jsonb(p);
 IF op='profile' THEN
  -- relationship-manual-workflow-v1: old category-only Lost is not a consent decision.
  IF b->'specialOfferOnly'='true'::jsonb THEN
   IF b->>'contactPreference' IS DISTINCT FROM 'no_interest' OR b->>'categoryOverride'='lost' THEN
    RAISE EXCEPTION 'Escolha a preferência de condição especial sem reativar o contato geral' USING ERRCODE='22023';
   END IF;
   IF (SELECT is_opt_out FROM (
    SELECT (e.kind='task:respond' OR (e.payload->'request'->>'contactPreference')='do_not_contact') AS is_opt_out
    FROM relationship_events e WHERE e.person_id=p.id AND (
     (e.kind='task:respond' AND e.payload->'request'->>'outcome'='do_not_contact')
     OR (e.kind='profile' AND e.payload->'request'->>'contactPreference' IN ('do_not_contact','allowed'))
    ) ORDER BY e.created_at DESC,e.id DESC LIMIT 1
   ) AS contact_choice) IS TRUE THEN
    RAISE EXCEPTION 'Existe um pedido registrado de não receber mensagens. A condição especial não altera esse bloqueio' USING ERRCODE='22023';
   END IF;
  END IF;
  UPDATE relationship_profiles SET
   category_override=CASE WHEN b ? 'categoryOverride' THEN b->>'categoryOverride' WHEN b->'specialOfferOnly'='true'::jsonb AND category_override='lost' THEN NULL ELSE category_override END,
   lost=CASE WHEN b->>'categoryOverride'='lost' OR b->>'contactPreference'='do_not_contact' THEN true WHEN b->>'contactPreference'='allowed' OR b->'specialOfferOnly'='true'::jsonb THEN false ELSE lost END,
   contact_preference=CASE WHEN b->>'categoryOverride'='lost' THEN 'do_not_contact' WHEN b ? 'contactPreference' THEN b->>'contactPreference' ELSE contact_preference END,
   club_botox=CASE WHEN b ? 'clubBotox' THEN (b->>'clubBotox')::boolean ELSE club_botox END,
   club_skin=CASE WHEN b ? 'clubSkin' THEN (b->>'clubSkin')::boolean ELSE club_skin END,
   total_spent=CASE WHEN b ? 'totalSpent' THEN (b->>'totalSpent')::numeric ELSE total_spent END,
   spent_procedure_total_at_override=CASE WHEN b ? 'totalSpent' THEN coalesce((SELECT sum(amount) FROM relationship_procedures WHERE person_id=p.id AND status<>'cancelled'),0) ELSE spent_procedure_total_at_override END
  WHERE id=p.id RETURNING * INTO p;
  IF p.lost OR p.contact_preference='do_not_contact' THEN
   UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE person_id=p.id AND status='pending';
   UPDATE relationship_cadences SET status='cancelled',version=version+1,updated_at=now() WHERE person_id=p.id AND status IN('active','paused');
  ELSIF p.contact_preference='no_interest' THEN
   UPDATE relationship_tasks x SET status='cancelled',version=x.version+1,updated_at=now() FROM relationship_cadences y WHERE x.cadence_id=y.id AND x.person_id=p.id AND x.status='pending' AND y.kind<>'procedure' AND NOT coalesce((y.payload->>'campaign')::boolean,false);
   UPDATE relationship_cadences SET status='cancelled',response='no_interest',version=version+1,updated_at=now() WHERE person_id=p.id AND kind<>'procedure' AND status IN('active','paused') AND NOT coalesce((payload->>'campaign')::boolean,false);
  END IF;
  answer:=jsonb_build_object('id',p.id);
 ELSIF op='procedure' THEN
  IF b->>'id' IS NOT NULL THEN
   SELECT * INTO pr FROM relationship_procedures WHERE id=(b->>'id')::uuid AND person_id=p.id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Procedimento n�o encontrado' USING ERRCODE='P0002';END IF;
   IF pr.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Procedimento alterado em outra janela' USING ERRCODE='40001';END IF;
   IF pr.procedure_key<>b->>'procedureKey' AND EXISTS(SELECT 1 FROM relationship_tasks WHERE procedure_id=pr.id AND status='sent') THEN RAISE EXCEPTION 'Este procedimento j� tem contatos enviados. Registre outro procedimento para mudar o tipo' USING ERRCODE='22023';END IF;
   before_value:=to_jsonb(pr);
   UPDATE relationship_procedures SET procedure_key=b->>'procedureKey',performed_on=(b->>'performedOn')::date,maintenance_on=(b->>'maintenanceOn')::date,amount=(b->>'amount')::numeric,notes=coalesce(b->>'notes',''),manual_steps=coalesce(b->'manualSteps','[]'),status=coalesce(b->>'status','active'),version=version+1,updated_at=now() WHERE id=pr.id RETURNING * INTO pr;
  ELSE
   INSERT INTO relationship_procedures(id,person_id,procedure_key,performed_on,maintenance_on,amount,notes,manual_steps,status) VALUES((b->>'entityId')::uuid,p.id,b->>'procedureKey',(b->>'performedOn')::date,(b->>'maintenanceOn')::date,(b->>'amount')::numeric,coalesce(b->>'notes',''),coalesce(b->'manualSteps','[]'),coalesce(b->>'status','active')) RETURNING * INTO pr;
  END IF;
  SELECT id INTO cid FROM relationship_cadences WHERE procedure_id=pr.id AND kind='procedure';
  IF cid IS NULL THEN cid:=(b->>'cadenceId')::uuid;INSERT INTO relationship_cadences(id,person_id,kind,procedure_id,started_on) VALUES(cid,p.id,'procedure',pr.id,pr.performed_on);END IF;
  UPDATE relationship_cadences SET status=CASE WHEN pr.status='cancelled' OR p.lost THEN 'cancelled' WHEN status='paused' THEN 'paused' ELSE 'active' END,started_on=pr.performed_on,version=version+1,updated_at=now() WHERE id=cid;
  UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE cadence_id=cid AND status='pending' AND (pr.status='cancelled' OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(b->'steps','[]')) s WHERE s->>'step_key'=relationship_tasks.step_key));
  IF pr.status<>'cancelled' AND NOT p.lost AND p.contact_preference<>'do_not_contact' THEN FOR step IN SELECT value FROM jsonb_array_elements(coalesce(b->'steps','[]')) LOOP PERFORM relationship_insert_task(step||jsonb_build_object('person_id',p.id,'cadence_id',cid,'procedure_id',pr.id));END LOOP;END IF;
  after_value:=to_jsonb(pr);answer:=jsonb_build_object('id',pr.id,'cadenceId',cid);
 ELSIF op='quote' THEN
  IF b->>'id' IS NOT NULL THEN
   SELECT * INTO q FROM relationship_quotes WHERE id=(b->>'id')::uuid AND person_id=p.id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Or�amento n�o encontrado' USING ERRCODE='P0002';END IF;
   IF q.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Or�amento alterado em outra janela' USING ERRCODE='40001';END IF;
   before_value:=to_jsonb(q);
   UPDATE relationship_quotes SET procedure_key=b->>'procedureKey',procedure_name=b->>'procedureName',amount=(b->>'amount')::numeric,presented_on=(b->>'presentedOn')::date,presented_at=(b->>'presentedAt')::timestamptz,notes=coalesce(b->>'notes',''),status=b->>'status',version=version+1,updated_at=now() WHERE id=q.id RETURNING * INTO q;
  ELSE INSERT INTO relationship_quotes(id,person_id,procedure_key,procedure_name,amount,presented_on,presented_at,notes,status) VALUES((b->>'entityId')::uuid,p.id,b->>'procedureKey',b->>'procedureName',(b->>'amount')::numeric,(b->>'presentedOn')::date,(b->>'presentedAt')::timestamptz,coalesce(b->>'notes',''),b->>'status') RETURNING * INTO q;END IF;
  SELECT id INTO cid FROM relationship_cadences WHERE quote_id=q.id AND kind='quote';
  IF cid IS NULL THEN cid:=(b->>'cadenceId')::uuid;INSERT INTO relationship_cadences(id,person_id,kind,quote_id,started_on,payload) VALUES(cid,p.id,'quote',q.id,q.presented_on,jsonb_build_object('presented_on',q.presented_on));END IF;
  UPDATE relationship_cadences SET status=CASE WHEN q.status<>'open' OR p.lost OR p.contact_preference<>'allowed' THEN 'completed' WHEN status='paused' THEN 'paused' ELSE 'active' END,payload=payload||jsonb_build_object('presented_on',q.presented_on,'presented_at',q.presented_at),version=version+1,updated_at=now() WHERE id=cid;
  IF q.status<>'open' OR p.lost OR p.contact_preference<>'allowed' THEN UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE cadence_id=cid AND status='pending';
  ELSIF b->'nextTask' IS NOT NULL AND b->'nextTask'<>'null'::jsonb THEN PERFORM relationship_insert_task(b->'nextTask'||jsonb_build_object('person_id',p.id,'cadence_id',cid,'quote_id',q.id));END IF;
  after_value:=to_jsonb(q);answer:=jsonb_build_object('id',q.id,'cadenceId',cid);
 ELSIF op='start' THEN
  IF p.lost OR p.contact_preference='do_not_contact' THEN RAISE EXCEPTION 'Paciente perdido n�o recebe novas tarefas de mensagens' USING ERRCODE='22023';END IF;
  IF p.contact_preference='no_interest' AND NOT coalesce((b->>'campaign')::boolean,false) THEN RAISE EXCEPTION 'Sem interesse: somente uma campanha espec�fica pode ser escolhida' USING ERRCODE='22023';END IF;
  IF b->>'kind' IN('interested','reactivation') AND EXISTS(SELECT 1 FROM relationship_cadences WHERE person_id=p.id AND kind=b->>'kind' AND coalesce(payload->>'offer_key','')=coalesce(b->'cadencePayload'->>'offer_key','') AND status IN('active','paused')) THEN RAISE EXCEPTION 'J� existe uma cad�ncia em andamento para esta oferta' USING ERRCODE='22023';END IF;
  cid:=(b->>'cadenceId')::uuid;
  INSERT INTO relationship_cadences(id,person_id,kind,started_on,payload) VALUES(cid,p.id,b->>'kind',(b->>'startedOn')::date,jsonb_build_object('campaign',coalesce((b->>'campaign')::boolean,false),'reason',b->>'reason'));
  tid:=relationship_insert_task(b->'nextTask'||jsonb_build_object('person_id',p.id,'cadence_id',cid));answer:=jsonb_build_object('id',tid,'cadenceId',cid);
 ELSIF op='task' THEN
  -- cadence-alignment-existing-stage-v1
  IF b->>'virtualType'='aligned' THEN
   -- Materialize one genuinely upcoming stage in its existing cadence. Do not
   -- create a new cadence or mark any assumed historical stage as sent.
   cid:=(b->>'cadenceId')::uuid;
   SELECT * INTO c FROM relationship_cadences WHERE id=cid AND person_id=p.id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'A cad�ncia mudou. Atualize a ficha antes de salvar' USING ERRCODE='40001';END IF;
   IF b->>'cadenceVersion' IS NULL OR c.version<>(b->>'cadenceVersion')::integer THEN RAISE EXCEPTION 'A cad�ncia mudou em outra janela. Atualize a ficha antes de salvar' USING ERRCODE='40001';END IF;
   IF p.lost OR p.contact_preference='do_not_contact' THEN RAISE EXCEPTION 'Paciente perdido n�o recebe tarefas de mensagens' USING ERRCODE='22023';END IF;
   IF p.contact_preference='no_interest' AND c.kind<>'procedure' AND NOT coalesce((c.payload->>'campaign')::boolean,false) THEN RAISE EXCEPTION 'Paciente sem interesse n�o recebe reativa��o peri�dica' USING ERRCODE='22023';END IF;
   step:=b->'virtualTask';
   IF jsonb_typeof(step) IS DISTINCT FROM 'object' OR nullif(trim(step->>'step_key'),'') IS NULL THEN RAISE EXCEPTION 'Etapa de acompanhamento inv�lida. Atualize a ficha' USING ERRCODE='22023';END IF;
   IF (step->>'person_id')::uuid IS DISTINCT FROM p.id OR (step->>'cadence_id')::uuid IS DISTINCT FROM c.id OR (step->>'procedure_id')::uuid IS DISTINCT FROM c.procedure_id OR (step->>'quote_id')::uuid IS DISTINCT FROM c.quote_id THEN RAISE EXCEPTION 'A etapa n�o pertence a este acompanhamento' USING ERRCODE='22023';END IF;
   IF step->>'kind' IS DISTINCT FROM c.kind AND NOT (step->>'kind'='reactivation' AND c.kind IN('interested','lead','quote')) THEN RAISE EXCEPTION 'Tipo de acompanhamento inv�lido' USING ERRCODE='22023';END IF;
   IF c.status IN('cancelled','completed','closed') OR (c.status='paused' AND step->>'step_key' !~ '^(manual_resume_|resume_)') THEN RAISE EXCEPTION 'Essa cad�ncia foi suspensa ou encerrada. Atualize a ficha' USING ERRCODE='22023';END IF;
   IF c.procedure_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM relationship_procedures WHERE id=c.procedure_id AND person_id=p.id AND status<>'cancelled') THEN RAISE EXCEPTION 'O procedimento foi cancelado ou alterado. Atualize a ficha' USING ERRCODE='40001';END IF;
   IF c.quote_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM relationship_quotes WHERE id=c.quote_id AND person_id=p.id AND status='open') THEN RAISE EXCEPTION 'O or�amento foi encerrado ou alterado. Atualize a ficha' USING ERRCODE='40001';END IF;
   SELECT * INTO t FROM relationship_tasks WHERE cadence_id=c.id AND step_key=step->>'step_key' FOR UPDATE;
   IF FOUND THEN
    -- aligned-refusal-on-cancelled-slot-v1
    -- A historical cancelled row is not a reason to discard an actual
    -- response to this currently displayed offer. Keep the old task intact.
    IF t.status='cancelled' AND b->>'action'='respond' AND b->>'outcome'='no_interest' THEN
     step:=jsonb_set(step,'{step_key}',to_jsonb('manual_response_'||(b->>'entityId')))
      ||jsonb_build_object('payload',coalesce(step->'payload','{}'::jsonb)||jsonb_build_object('original_step_key',t.step_key));
    ELSE
     RAISE EXCEPTION 'Essa etapa já foi organizada ou concluída. Atualize a ficha' USING ERRCODE='40001';
    END IF;
   END IF;
   tid:=(b->>'entityId')::uuid;
   INSERT INTO relationship_tasks(id,cadence_id,person_id,procedure_id,quote_id,step_key,step_index,scheduled_on,scheduled_at,message,reason,payload)
   VALUES(tid,c.id,p.id,c.procedure_id,c.quote_id,step->>'step_key',coalesce((step->>'step_index')::integer,0),(step->>'scheduled_on')::date,(step->>'scheduled_at')::timestamptz,coalesce(step->>'message',''),coalesce(step->>'reason',''),coalesce(step->'payload','{}'));
  ELSIF b->>'virtualType' IS NOT NULL THEN
   IF p.lost OR p.contact_preference='do_not_contact' THEN RAISE EXCEPTION 'Paciente perdido n�o recebe tarefas de mensagens' USING ERRCODE='22023';END IF;
   IF p.contact_preference='no_interest' THEN RAISE EXCEPTION 'Paciente sem interesse est� fora da reativa��o peri�dica' USING ERRCODE='22023';END IF;
   IF b->>'virtualType'='legacy' THEN
    SELECT * INTO old_record FROM records WHERE id=(b->>'legacyRecordId')::uuid AND person_id=p.id AND merged_into IS NULL FOR UPDATE;
    IF NOT FOUND OR old_record.version<>(b->>'taskVersion')::integer THEN RAISE EXCEPTION 'A ficha mudou enquanto voc� organizava o contato. Atualize antes de salvar' USING ERRCODE='40001';END IF;
    IF old_record.archived OR old_record.next_action_done OR trim(old_record.next_action)='' THEN RAISE EXCEPTION 'Essa a��o n�o est� mais pendente na ficha' USING ERRCODE='22023';END IF;
   END IF;
   cid:=(b->>'cadenceId')::uuid;tid:=(b->>'entityId')::uuid;
   INSERT INTO relationship_cadences(id,person_id,kind,started_on,payload) VALUES(cid,p.id,CASE WHEN b->>'virtualType'='initial' THEN 'interested' WHEN b->>'virtualType'='reactivation' THEN 'reactivation' ELSE 'manual' END,(b->>'startedOn')::date,coalesce(b->'cadencePayload','{}'));
   INSERT INTO relationship_tasks(id,cadence_id,person_id,step_key,step_index,scheduled_on,message,reason,legacy_record_id,legacy_signature,payload) VALUES(tid,cid,p.id,b->'virtualTask'->>'step_key',coalesce((b->'virtualTask'->>'step_index')::integer,0),(b->'virtualTask'->>'scheduled_on')::date,coalesce(b->'virtualTask'->>'message',''),coalesce(b->'virtualTask'->>'reason',''),(b->>'legacyRecordId')::uuid,b->>'legacySignature',coalesce(b->'virtualTask'->'payload','{}'));
  ELSE tid:=(b->>'id')::uuid;END IF;
  SELECT * INTO t FROM relationship_tasks WHERE id=tid AND person_id=p.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tarefa n�o encontrada' USING ERRCODE='P0002';END IF;
  IF b->>'virtualType' IS NULL AND t.version<>(b->>'taskVersion')::integer THEN RAISE EXCEPTION 'A tarefa mudou em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
  SELECT * INTO c FROM relationship_cadences WHERE id=t.cadence_id FOR UPDATE;cid:=c.id;before_value:=to_jsonb(t);
  IF t.legacy_record_id IS NOT NULL AND b->>'action'<>'cancel' THEN
   SELECT * INTO old_record FROM records WHERE id=t.legacy_record_id AND person_id=p.id FOR UPDATE;
   IF NOT FOUND OR old_record.archived OR old_record.next_action_done OR old_record.version<>(b->>'latestLegacyVersion')::integer OR t.legacy_signature<>b->>'latestLegacySignature' THEN RAISE EXCEPTION 'A a��o anterior foi alterada na ficha. Atualize antes de salvar' USING ERRCODE='40001';END IF;
  END IF;
  IF b->>'action' NOT IN('cancel') AND (p.lost OR p.contact_preference='do_not_contact') THEN RAISE EXCEPTION 'Paciente perdido n�o recebe tarefas de mensagens' USING ERRCODE='22023';END IF;
  IF b->>'action'='sent' THEN
   IF t.status<>'pending' THEN RAISE EXCEPTION 'Essa tarefa n�o est� pendente' USING ERRCODE='22023';END IF;
   IF c.status IN('cancelled','completed') THEN RAISE EXCEPTION 'Essa cad�ncia foi encerrada. Atualize antes de enviar' USING ERRCODE='22023';END IF;
   IF b->'manualRecord' IS DISTINCT FROM 'true'::jsonb AND t.scheduled_at IS NOT NULL AND t.scheduled_at>now() THEN RAISE EXCEPTION 'O prazo desta etapa ainda n�o chegou. Ajuste a data manualmente se houver outro combinado' USING ERRCODE='22023';END IF;
   IF p.contact_preference='no_interest' AND c.kind<>'procedure' AND NOT coalesce((c.payload->>'campaign')::boolean,false) THEN RAISE EXCEPTION 'Paciente sem interesse n�o recebe reativa��o peri�dica' USING ERRCODE='22023';END IF;
   IF b->>'date' IS NULL OR (b->>'date')::date>day OR (b->'manualRecord' IS DISTINCT FROM 'true'::jsonb AND c.last_sent_on IS NOT NULL AND (b->>'date')::date<c.last_sent_on) THEN RAISE EXCEPTION 'Data de envio inv�lida ou anterior ao �ltimo envio desta cad�ncia' USING ERRCODE='22023';END IF;
   UPDATE relationship_tasks SET status='sent',sent_on=(b->>'date')::date,sent_at=(b->>'sentAt')::timestamptz,message=coalesce(b->>'message',message),next_scheduled_on=(b->'nextTask'->>'scheduled_on')::date,version=version+1,updated_at=now() WHERE id=t.id;
   UPDATE relationship_cadences SET first_sent_on=least(first_sent_on,(b->>'date')::date),first_sent_at=CASE WHEN first_sent_on IS NULL OR (b->>'date')::date<first_sent_on THEN (b->>'sentAt')::timestamptz WHEN (b->>'date')::date=first_sent_on THEN least(first_sent_at,(b->>'sentAt')::timestamptz) ELSE first_sent_at END,last_sent_on=greatest(last_sent_on,(b->>'date')::date),last_sent_at=CASE WHEN last_sent_on IS NULL OR (b->>'date')::date>last_sent_on THEN (b->>'sentAt')::timestamptz WHEN (b->>'date')::date=last_sent_on THEN greatest(last_sent_at,(b->>'sentAt')::timestamptz) ELSE last_sent_at END,initial_completed_on=CASE WHEN coalesce((b->>'initialCompleted')::boolean,false) THEN (b->>'date')::date ELSE initial_completed_on END,status=CASE WHEN t.step_key LIKE 'manual_resume_%' THEN 'active' ELSE status END,manual_resume_on=CASE WHEN t.step_key LIKE 'manual_resume_%' THEN NULL ELSE manual_resume_on END,response=CASE WHEN t.step_key LIKE 'manual_resume_%' THEN NULL ELSE response END,version=version+1,updated_at=now() WHERE id=c.id;
   IF t.legacy_record_id IS NOT NULL THEN PERFORM set_config('geane.actor_id',coalesce(b->>'actorId',''),true);PERFORM set_config('geane.actor_name',actor,true);UPDATE records SET next_action_done=true,version=version+1,updated_at=now() WHERE id=t.legacy_record_id AND next_action_done=false;END IF;
   UPDATE relationship_profiles SET last_contact_on=greatest(last_contact_on,(b->>'date')::date) WHERE id=p.id;
   IF b->'nextTask' IS NOT NULL AND b->'nextTask'<>'null'::jsonb THEN PERFORM relationship_insert_task(b->'nextTask'||jsonb_build_object('person_id',p.id,'cadence_id',c.id,'procedure_id',c.procedure_id,'quote_id',c.quote_id));END IF;
  ELSIF b->>'action'='respond' THEN
   outcome:=b->>'outcome';
   IF outcome NOT IN('scheduled','interested','wait','no_interest','do_not_contact','no_response','satisfied','clinical_complaint') THEN RAISE EXCEPTION 'Escolha um resultado v�lido' USING ERRCODE='22023';END IF;
   UPDATE relationship_tasks SET response=outcome,response_on=day,response_notes=coalesce(b->>'notes',''),version=version+1,updated_at=now() WHERE id=t.id;
   UPDATE relationship_profiles SET last_response_on=day,category_override=CASE WHEN category_override='inactive' AND outcome IN('scheduled','interested') THEN NULL ELSE category_override END WHERE id=p.id;
   UPDATE relationship_cadences SET response=outcome,last_response_on=day,version=version+1,updated_at=now() WHERE id=c.id;
   IF outcome='do_not_contact' THEN
    UPDATE relationship_profiles SET lost=true,category_override='lost',contact_preference='do_not_contact' WHERE id=p.id;
    UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE person_id=p.id AND status='pending';
    UPDATE relationship_cadences SET status='cancelled',version=version+1,updated_at=now() WHERE person_id=p.id AND status IN('active','paused');
   ELSIF outcome='no_interest' THEN
    -- relationship-offer-scope-v1: a refusal belongs to this negotiation only.
    UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE cadence_id=c.id AND status='pending';
    UPDATE relationship_cadences SET status='completed',response='no_interest',version=version+1,updated_at=now() WHERE id=c.id;
    IF c.quote_id IS NOT NULL THEN UPDATE relationship_quotes SET status='lost',version=version+1,updated_at=now() WHERE id=c.quote_id;END IF;
   ELSE
    UPDATE relationship_profiles SET contact_preference='allowed' WHERE id=p.id;
    IF c.kind<>'procedure' OR outcome='wait' OR (outcome='interested' AND b->>'date' IS NOT NULL) THEN
     UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE cadence_id=c.id AND status='pending' AND (c.kind<>'procedure' OR scheduled_on IS NULL OR scheduled_on<=(b->>'date')::date);
     UPDATE relationship_cadences SET status=CASE WHEN outcome='scheduled' THEN 'completed' ELSE 'paused' END,manual_resume_on=CASE WHEN outcome='wait' OR b->>'date' IS NOT NULL THEN (b->>'date')::date ELSE NULL END,appointment_on=CASE WHEN outcome='scheduled' THEN (b->>'appointmentOn')::date ELSE appointment_on END,version=version+1,updated_at=now() WHERE id=c.id;
    ELSIF c.kind='procedure' AND (outcome IN('no_response','satisfied','clinical_complaint') OR (outcome='interested' AND b->>'date' IS NULL)) THEN
     -- A etapa respondida sai da fila e o proximo passo do plano do procedimento e projetado, sem pausar a cadencia.
     UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE cadence_id=c.id AND status='pending' AND (scheduled_on IS NULL OR scheduled_on<=t.scheduled_on);
     IF b->'nextTask' IS NOT NULL AND b->'nextTask'<>'null'::jsonb THEN PERFORM relationship_insert_task(b->'nextTask'||jsonb_build_object('person_id',p.id,'cadence_id',c.id,'procedure_id',c.procedure_id,'quote_id',c.quote_id));END IF;
    END IF;
    IF outcome='scheduled' THEN
     INSERT INTO relationship_appointments(id,person_id,quote_id,procedure_id,scheduled_on,procedure_name,notes) VALUES((b->>'appointmentId')::uuid,p.id,c.quote_id,c.procedure_id,(b->>'appointmentOn')::date,coalesce(b->>'procedureName',''),coalesce(b->>'notes',''));
     IF c.quote_id IS NOT NULL THEN UPDATE relationship_quotes SET status='scheduled',version=version+1,updated_at=now() WHERE id=c.quote_id;END IF;
     -- Scheduling this offer does not cancel other offers.
     -- Only the current cadence was paused/completed above.
    ELSIF b->'resumeTask' IS NOT NULL AND b->'resumeTask'<>'null'::jsonb THEN PERFORM relationship_insert_task(b->'resumeTask'||jsonb_build_object('person_id',p.id,'cadence_id',c.id,'procedure_id',c.procedure_id,'quote_id',c.quote_id));END IF;
   END IF;
  ELSIF b->>'action'='later' THEN
   IF t.status<>'pending' THEN RAISE EXCEPTION 'Retome pela �ltima mensagem ou uma tarefa pendente' USING ERRCODE='22023';END IF;
   UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE cadence_id=c.id AND status='pending' AND (c.kind<>'procedure' OR scheduled_on IS NULL OR scheduled_on<=(b->>'date')::date);
   UPDATE relationship_cadences SET status='paused',response='wait',manual_resume_on=(b->>'date')::date,version=version+1,updated_at=now() WHERE id=c.id;
   PERFORM relationship_insert_task(b->'resumeTask'||jsonb_build_object('person_id',p.id,'cadence_id',c.id,'procedure_id',c.procedure_id,'quote_id',c.quote_id));
  ELSIF b->>'action'='edit' THEN
   IF t.status<>'pending' THEN RAISE EXCEPTION 'Somente tarefas pendentes podem ser alteradas' USING ERRCODE='22023';END IF;
   UPDATE relationship_tasks SET scheduled_on=CASE WHEN b ? 'scheduledOn' THEN (b->>'scheduledOn')::date ELSE scheduled_on END,scheduled_at=CASE WHEN b ? 'scheduledOn' THEN NULL ELSE scheduled_at END,message=CASE WHEN b ? 'message' THEN b->>'message' ELSE message END,reason=CASE WHEN b ? 'reason' THEN b->>'reason' ELSE reason END,payload=payload||CASE WHEN b ? 'scheduledOn' THEN '{"manual_schedule":true}'::jsonb ELSE '{}'::jsonb END||CASE WHEN b ? 'reason' THEN '{"manual_reason":true}'::jsonb ELSE '{}'::jsonb END,version=version+1,updated_at=now() WHERE id=t.id;
  ELSIF b->>'action'='cancel' THEN UPDATE relationship_tasks SET status='cancelled',version=version+1,updated_at=now() WHERE id=t.id AND status='pending';
  ELSE RAISE EXCEPTION 'A��o da tarefa inv�lida' USING ERRCODE='22023';END IF;
  SELECT to_jsonb(x) INTO after_value FROM relationship_tasks x WHERE id=t.id;answer:=jsonb_build_object('id',t.id,'cadenceId',c.id);
 ELSE RAISE EXCEPTION 'Opera��o desconhecida' USING ERRCODE='22023';END IF;
 IF cid IS NOT NULL AND jsonb_typeof(b->'cadencePayload')='object' THEN
  UPDATE relationship_cadences SET payload=payload||(b->'cadencePayload'),version=version+1,updated_at=now() WHERE id=cid AND payload IS DISTINCT FROM payload||(b->'cadencePayload');
 END IF;
 UPDATE relationship_profiles SET version=version+1,updated_at=now() WHERE id=p.id RETURNING * INTO p;
 eid:=(b->>'eventId')::uuid;
 INSERT INTO relationship_events(id,person_id,kind,task_id,cadence_id,procedure_id,quote_id,actor_id,actor_name,payload) VALUES(eid,p.id,op||CASE WHEN op='task' THEN ':'||(b->>'action') ELSE '' END,CASE WHEN op='task' THEN tid ELSE NULL END,cid,pr.id,q.id,(b->>'actorId')::uuid,actor,jsonb_build_object('before',before_value,'after',coalesce(after_value,to_jsonb(p)),'request',b-'fingerprint','profile_version',p.version));
 answer:=answer||jsonb_build_object('personId',p.id,'profileVersion',p.version,'replayed',false);
 IF b->>'requestId' IS NOT NULL THEN INSERT INTO relationship_requests(id,person_id,operation,fingerprint,result) VALUES((b->>'requestId')::uuid,p.id,op,b->>'fingerprint',answer);END IF;
 RETURN answer;
END $$;
