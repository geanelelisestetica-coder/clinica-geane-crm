--
-- PostgreSQL database dump
--

\restrict kWtdd3EMZUgQcC33YYaYHw6LyCwDUKaS79XHMPqMuklngjbkPC8ZyKlDXT2IpgE

-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.12

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: geane_sheet; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA geane_sheet;


--
-- Name: actor_id_setting(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.actor_id_setting() RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$ DECLARE v text:=current_setting('geane.actor_id',true);BEGIN IF v~'^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN RETURN v::uuid;END IF;RETURN NULL;END $_$;


--
-- Name: after_finance_installment_progress(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.after_finance_installment_progress() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
BEGIN
 IF NEW.kind='installment' AND (OLD.data->>'paidCount' IS DISTINCT FROM NEW.data->>'paidCount' OR OLD.data->'collectionPlan' IS DISTINCT FROM NEW.data->'collectionPlan') THEN PERFORM reconcile_finance_botox_holds(NEW.id,coalesce(current_setting('geane.finance_actor',true),'Equipe'));END IF;RETURN NEW;
END $$;


--
-- Name: apply_campaign(text, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_campaign(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE cid text:=b->>'campaignId';rid uuid:=(b->>'requestId')::uuid;campaign campaigns%ROWTYPE;member campaign_recipients%ROWTYPE;prior campaign_requests%ROWTYPE;
 candidate jsonb;patch jsonb;before_value jsonb;after_value jsonb;answer jsonb;added integer:=0;reactivated integer:=0;skipped integer:=0;ids jsonb:='[]';eligible boolean;next_stage text;event_key uuid;
BEGIN
 IF op NOT IN('sync','add','recipient','remove','sent','settings','close') OR rid IS NULL OR nullif(b->>'fingerprint','') IS NULL THEN RAISE EXCEPTION 'Solicita��o da campanha inv�lida' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtext('campaign-request-'||rid));
 SELECT * INTO prior FROM campaign_requests WHERE id=rid;
 IF FOUND THEN
  IF prior.campaign_id<>cid OR prior.operation<>op OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Identificador j� usado em outra altera��o da campanha' USING ERRCODE='22023';END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 SELECT * INTO campaign FROM campaigns WHERE id=cid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campanha n�o encontrada' USING ERRCODE='P0002';END IF;
 IF op='sync' AND coalesce((campaign.data->>'active')::boolean,true)=false THEN
  RETURN jsonb_build_object('added',0,'changed',0);
 END IF;
 IF coalesce((campaign.data->>'active')::boolean,true)=false THEN
  RAISE EXCEPTION 'Esta campanha foi encerrada' USING ERRCODE='40001';
 END IF;
 IF op='close' THEN
  IF campaign.version IS DISTINCT FROM (b->>'version')::integer THEN
   RAISE EXCEPTION 'A campanha mudou em outra janela. Atualize antes de encerrar' USING ERRCODE='40001';
  END IF;
  before_value:=to_jsonb(campaign);
  UPDATE campaigns SET data=data||jsonb_build_object('active',false,'closedAt',(now() AT TIME ZONE 'America/Sao_Paulo')::date),
   version=version+1,updated_at=now() WHERE id=cid RETURNING * INTO campaign;
  after_value:=to_jsonb(campaign);
  answer:=jsonb_build_object('id',cid,'version',campaign.version,'changed',1,'closed',true);
  INSERT INTO campaign_events(id,campaign_id,kind,actor_name,payload)
   VALUES((b->>'eventId')::uuid,cid,'closed',coalesce(b->>'actorName','Acesso aberto'),
   jsonb_build_object('before',before_value,'after',after_value));
 ELSIF op='settings' THEN
  IF campaign.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'As mensagens da campanha mudaram em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
  before_value:=to_jsonb(campaign);patch:=b->'data';
  UPDATE campaigns SET data=(data||(patch-'templates'))||CASE WHEN patch ? 'templates' THEN jsonb_build_object('templates',coalesce(data->'templates','{}')||patch->'templates') ELSE '{}' END,version=version+1,updated_at=now() WHERE id=cid RETURNING * INTO campaign;
  after_value:=to_jsonb(campaign);answer:=jsonb_build_object('id',cid,'version',campaign.version,'changed',1);
  INSERT INTO campaign_events(id,campaign_id,kind,actor_name,payload) VALUES((b->>'eventId')::uuid,cid,'settings',coalesce(b->>'actorName','Acesso aberto'),jsonb_build_object('before',before_value,'after',after_value));
 ELSIF op IN('sync','add') THEN
  IF jsonb_typeof(b->'candidates')<>'array' OR jsonb_array_length(b->'candidates')>10000 THEN RAISE EXCEPTION 'Confira as pacientes selecionadas para a campanha' USING ERRCODE='22023';END IF;
  FOR candidate IN SELECT value FROM jsonb_array_elements(b->'candidates') LOOP
   PERFORM id FROM people WHERE id=(candidate->>'personId')::uuid;
   IF NOT FOUND THEN RAISE EXCEPTION 'Paciente da campanha n�o encontrada' USING ERRCODE='P0002';END IF;
   IF op='sync' THEN
    SELECT coalesce((campaign.data->>'active')::boolean,true)
      AND EXISTS(SELECT 1 FROM records WHERE person_id=(candidate->>'personId')::uuid AND NOT archived AND merged_into IS NULL)
      AND NOT EXISTS(SELECT 1 FROM relationship_profiles WHERE person_id=(candidate->>'personId')::uuid AND (lost OR contact_preference='do_not_contact' OR category_override='lost')) INTO eligible;
    IF NOT eligible THEN skipped:=skipped+1;CONTINUE;END IF;
   END IF;
   SELECT * INTO member FROM campaign_recipients WHERE campaign_id=cid AND person_id=(candidate->>'personId')::uuid FOR UPDATE;
   before_value:=CASE WHEN member.id IS NULL THEN NULL ELSE to_jsonb(member) END;
   IF member.id IS NULL THEN
    INSERT INTO campaign_recipients(id,campaign_id,person_id,source,interests,evidence) VALUES((candidate->>'id')::uuid,cid,(candidate->>'personId')::uuid,CASE WHEN op='sync' THEN 'auto' ELSE 'manual' END,coalesce(candidate->'interests','[]'),coalesce(candidate->'evidence','[]')) RETURNING * INTO member;
   ELSIF op='add' AND member.removed THEN
    UPDATE campaign_recipients SET removed=false,stage='contact',source='manual',next_on=NULL,appointment_on=NULL,last_sent_on=NULL,last_sent_stage=NULL,sent_by_stage='{}',interests=CASE WHEN jsonb_array_length(coalesce(candidate->'interests','[]'))>0 THEN candidate->'interests' ELSE interests END,evidence=CASE WHEN jsonb_array_length(coalesce(candidate->'evidence','[]'))>0 THEN candidate->'evidence' ELSE evidence END,version=version+1,updated_at=now() WHERE id=member.id RETURNING * INTO member;
    reactivated:=reactivated+1;
   ELSE skipped:=skipped+1;CONTINUE;END IF;
   added:=added+1;ids:=ids||jsonb_build_array(member.id);after_value:=to_jsonb(member);
   INSERT INTO campaign_events(id,campaign_id,recipient_id,person_id,kind,actor_name,payload) VALUES((candidate->>'eventId')::uuid,cid,member.id,member.person_id,CASE WHEN before_value IS NULL THEN 'added' ELSE 'readded' END,coalesce(b->>'actorName','Acesso aberto'),jsonb_build_object('before',before_value,'after',after_value,'source',member.source));
  END LOOP;
  answer:=jsonb_build_object('added',added,'reactivated',reactivated,'skipped',skipped,'ids',ids,'changed',added);
 ELSE
  SELECT * INTO member FROM campaign_recipients WHERE id=(b->>'id')::uuid AND campaign_id=cid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrada nesta campanha' USING ERRCODE='P0002';END IF;
  IF member.version<>(b->>'version')::integer OR member.removed THEN RAISE EXCEPTION 'Esta paciente mudou em outra janela. Atualize a campanha antes de salvar' USING ERRCODE='40001';END IF;
  before_value:=to_jsonb(member);
  IF op='remove' THEN
   UPDATE campaign_recipients SET removed=true,version=version+1,updated_at=now() WHERE id=member.id RETURNING * INTO member;
  ELSIF op='recipient' THEN
   patch:=b->'patch';next_stage:=coalesce(patch->>'stage',member.stage);
   IF next_stage NOT IN('contact','waiting','interested','scheduled','won','lost') THEN RAISE EXCEPTION 'Fase da campanha inv�lida' USING ERRCODE='22023';END IF;
   UPDATE campaign_recipients SET stage=next_stage,drafts=drafts||coalesce(patch->'drafts','{}'),notes=CASE WHEN patch ? 'notes' THEN patch->>'notes' ELSE notes END,
    next_on=CASE WHEN patch ? 'nextOn' THEN nullif(patch->>'nextOn','')::date WHEN next_stage<>stage THEN NULL ELSE next_on END,
    appointment_on=CASE WHEN patch ? 'appointmentOn' THEN nullif(patch->>'appointmentOn','')::date ELSE appointment_on END,version=version+1,updated_at=now() WHERE id=member.id RETURNING * INTO member;
  ELSE
   IF member.stage<>b->>'stage' OR member.stage IN('won','lost') THEN RAISE EXCEPTION 'A fase da campanha mudou ou j� foi encerrada' USING ERRCODE='40001';END IF;
   IF (b->>'sentOn')::date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR nullif(b->>'message','') IS NULL THEN RAISE EXCEPTION 'Confira a data real e a mensagem enviada' USING ERRCODE='22023';END IF;
   IF nullif(b->>'nextOn','') IS NOT NULL AND (b->>'nextOn')::date<=(b->>'sentOn')::date THEN RAISE EXCEPTION 'O pr�ximo contato deve ocorrer ap�s o envio registrado' USING ERRCODE='22023';END IF;
   IF NOT EXISTS(SELECT 1 FROM records WHERE person_id=member.person_id AND NOT archived AND merged_into IS NULL) OR EXISTS(SELECT 1 FROM relationship_profiles WHERE person_id=member.person_id AND (lost OR contact_preference='do_not_contact' OR category_override='lost')) THEN RAISE EXCEPTION 'A prefer�ncia atual da paciente n�o permite contato' USING ERRCODE='42501';END IF;
   UPDATE campaign_recipients SET last_sent_on=(b->>'sentOn')::date,last_sent_stage=stage,next_on=nullif(b->>'nextOn','')::date,
    drafts=jsonb_set(drafts,ARRAY[stage],to_jsonb(b->>'message')),sent_by_stage=jsonb_set(sent_by_stage,ARRAY[stage],jsonb_build_object('on',b->>'sentOn','count',coalesce((sent_by_stage->stage->>'count')::integer,0)+1)),version=version+1,updated_at=now() WHERE id=member.id RETURNING * INTO member;
  END IF;
  after_value:=to_jsonb(member);answer:=jsonb_build_object('id',member.id,'personId',member.person_id,'version',member.version,'stage',member.stage,'changed',1);
  INSERT INTO campaign_events(id,campaign_id,recipient_id,person_id,kind,actor_name,payload) VALUES((b->>'eventId')::uuid,cid,member.id,member.person_id,op,coalesce(b->>'actorName','Acesso aberto'),jsonb_build_object('before',before_value,'after',after_value));
 END IF;
 INSERT INTO campaign_requests(id,operation,campaign_id,fingerprint,result) VALUES(rid,op,cid,b->>'fingerprint',answer);
 RETURN answer;
END $$;


--
-- Name: apply_chart_contract(text, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_chart_contract(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p uuid:=(b->>'personId')::uuid;rid uuid:=(b->>'requestId')::uuid;eid uuid:=(b->>'id')::uuid;prior patient_chart_requests%ROWTYPE;entry patient_chart_entries%ROWTYPE;before_value jsonb;answer jsonb;clinical_answer jsonb;part jsonb;appointment jsonb;session jsonb;
BEGIN
 IF op NOT IN('patient-chart-contract','patient-chart-contract-perform') THEN RAISE EXCEPTION 'Opera��o da contrata��o inv�lida' USING ERRCODE='22023';END IF;
 PERFORM id FROM people WHERE id=p FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrada' USING ERRCODE='P0002';END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=rid;
 IF FOUND THEN IF prior.person_id<>p OR prior.operation<>op OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Envio utilizado em outra altera��o' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 SELECT * INTO entry FROM patient_chart_entries WHERE id=eid AND person_id=p FOR UPDATE;
 IF entry.id IS NOT NULL AND (entry.kind<>'contract' OR entry.archived OR entry.version<>(b->>'version')::integer) THEN RAISE EXCEPTION 'A contrata��o mudou em outra janela. Atualize a ficha' USING ERRCODE='40001';END IF;
 IF entry.id IS NULL AND (op<>'patient-chart-contract' OR (b->>'version')::integer<>0) THEN RAISE EXCEPTION 'Contrata��o n�o encontrada' USING ERRCODE='P0002';END IF;
 before_value:=CASE WHEN entry.id IS NULL THEN NULL ELSE to_jsonb(entry) END;
 IF op='patient-chart-contract' THEN
  IF entry.id IS NULL THEN
   IF b->'data'->>'status'<>'active' OR b->'data' ? 'procedureId' OR (b->'data'->>'contractedOn')::date>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A contrata��o deve aguardar a realiza��o cl�nica' USING ERRCODE='22023';END IF;
   IF b->'receipt' IS NULL OR b->'receipt'->'data'->>'chartContractId'<>eid::text OR b->'receipt'->'data'->>'personId'<>p::text OR (b->'receipt'->'data'->>'sale')::numeric<>(b->'data'->>'amount')::numeric THEN RAISE EXCEPTION 'Confira a venda vinculada � contrata��o' USING ERRCODE='22023';END IF;
   INSERT INTO patient_chart_entries(id,person_id,kind,data) VALUES(eid,p,'contract',b->'data') RETURNING * INTO entry;
   PERFORM apply_finance('save',b->'receipt');
   FOR part IN SELECT value FROM jsonb_array_elements(coalesce(b->'additionalReceipts','[]')) LOOP
    IF part->'data'->>'chartContractId'<>eid::text OR part->'data'->>'personId'<>p::text OR coalesce((part->'data'->>'sale')::numeric,0)<>0 THEN RAISE EXCEPTION 'Confira as partes do pagamento contratado' USING ERRCODE='22023';END IF;PERFORM apply_finance('save',part);
   END LOOP;
   IF b->'installment' IS NOT NULL AND b->'installment'<>'null'::jsonb THEN
    IF b->'installment'->'data'->>'chartContractId'<>eid::text OR b->'installment'->'data'->>'personId'<>p::text THEN RAISE EXCEPTION 'Confira o saldo vinculado � contrata��o' USING ERRCODE='22023';END IF;PERFORM apply_finance('save',b->'installment');
   END IF;
   IF b->'appointment' IS NOT NULL THEN
    appointment:=b->'appointment';IF appointment->'data'->>'contractId'<>eid::text OR appointment->'data'->>'status'<>'scheduled' OR (appointment->'data'->>'scheduledOn')::date<(entry.data->>'contractedOn')::date THEN RAISE EXCEPTION 'Confira o agendamento contratado' USING ERRCODE='22023';END IF;
    INSERT INTO patient_chart_entries(id,person_id,kind,data) VALUES((appointment->>'id')::uuid,p,'appointment',appointment->'data');
   END IF;
  ELSE
   IF (entry.data-'notes') IS DISTINCT FROM (b->'data'-'notes') THEN RAISE EXCEPTION 'As condi��es contratadas devem ser preservadas' USING ERRCODE='22023';END IF;
   UPDATE patient_chart_entries SET data=b->'data',version=version+1,updated_at=now() WHERE id=eid RETURNING * INTO entry;
  END IF;
 ELSE
  IF entry.data->>'status'<>'active' OR entry.data ? 'procedureId' THEN RAISE EXCEPTION 'Esta contrata��o j� foi realizada ou cancelada' USING ERRCODE='40001';END IF;
  IF b->'fulfillment'->'clinical'->>'procedureKey'<>entry.data->>'procedureKey' OR (b->'fulfillment'->'clinical'->>'amount')::numeric<>(entry.data->>'amount')::numeric OR (b->'fulfillment'->'clinical'->>'performedOn')::date<(entry.data->>'contractedOn')::date OR (b->'fulfillment'->'clinical'->>'performedOn')::date>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Mantenha o procedimento e o valor contratados e informe a realiza��o real' USING ERRCODE='22023';END IF;
  IF b->'fulfillment'->'receipt' IS NOT NULL AND b->'fulfillment'->'receipt'<>'null'::jsonb OR jsonb_array_length(coalesce(b->'fulfillment'->'additionalReceipts','[]'))>0 THEN RAISE EXCEPTION 'A realiza��o n�o cria uma segunda venda' USING ERRCODE='22023';END IF;
  IF b->'fulfillment'->'metadata'->>'contractId'<>eid::text THEN RAISE EXCEPTION 'Confira o v�nculo cl�nico da contrata��o' USING ERRCODE='22023';END IF;
  clinical_answer:=apply_patient_chart('patient-chart-procedure',b->'fulfillment');
  UPDATE patient_chart_entries SET data=data||jsonb_build_object('status','performed','procedureId',clinical_answer->>'procedureId','performedOn',b->'fulfillment'->'clinical'->>'performedOn'),version=version+1,updated_at=now() WHERE id=eid RETURNING * INTO entry;
  IF b->'firstSession' IS NOT NULL THEN
   session:=b->'firstSession';PERFORM apply_patient_chart('patient-chart-save',jsonb_build_object('id',session->>'id','personId',p,'version',0,'kind','combo-session','data',session->'data','requestId',session->>'requestId','fingerprint',b->>'fingerprint','eventId',session->>'id','actorName',b->>'actorName','actorId',b->>'actorId'));
  END IF;
  -- Only the explicitly linked appointment is completed. Other visits remain intact.
  UPDATE patient_chart_entries SET data=data||jsonb_build_object('status','completed','procedureId',clinical_answer->>'procedureId'),version=version+1,updated_at=now() WHERE person_id=p AND kind='appointment' AND NOT archived AND data->>'contractId'=eid::text AND data->>'scheduledOn'=entry.data->>'performedOn' AND data->>'status' IN('scheduled','confirmed');
 END IF;
 answer:=jsonb_build_object('id',entry.id,'version',entry.version,'procedureId',entry.data->>'procedureId');
 INSERT INTO relationship_events(id,person_id,kind,actor_id,actor_name,payload) VALUES((b->>'eventId')::uuid,p,'chart:'||op,(b->>'actorId')::uuid,coalesce(b->>'actorName','Equipe'),jsonb_build_object('before',before_value,'after',to_jsonb(entry),'result',answer));
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result) VALUES(rid,p,op,b->>'fingerprint',answer);RETURN answer;
END $$;


--
-- Name: apply_chart_contract_price(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_chart_contract_price(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE person uuid:=(b->>'personId')::uuid; agreement_id uuid:=(b->>'id')::uuid;
 agreement patient_chart_entries%ROWTYPE; amended patient_chart_entries%ROWTYPE; metadata patient_chart_entries%ROWTYPE;
 clinical relationship_procedures%ROWTYPE; ledger finance_items%ROWTYPE; sale finance_items%ROWTYPE;
 prior patient_chart_requests%ROWTYPE; result jsonb; clinical_change jsonb;
 adjustment numeric; new_amount numeric:=(b->'data'->>'amount')::numeric;
 flag text:=current_setting('geane.contract_price_id',true);
BEGIN
 PERFORM id FROM people WHERE id=person AND to_jsonb(people)->>'merged_into' IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrada' USING ERRCODE='P0002';END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=(b->>'requestId')::uuid;
 IF FOUND THEN
  IF prior.person_id<>person OR prior.operation<>'patient-chart-contract-price' OR prior.fingerprint<>b->>'fingerprint' THEN
   RAISE EXCEPTION 'Este envio j� foi usado. Reabra a edi��o' USING ERRCODE='22023';
  END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 SELECT * INTO agreement FROM patient_chart_entries WHERE id=agreement_id AND person_id=person AND kind='contract' AND NOT archived FOR UPDATE;
 IF NOT FOUND OR agreement.version<>(b->>'version')::integer OR agreement.data->>'status' NOT IN('active','performed') THEN
  RAISE EXCEPTION 'A contrata��o mudou. Atualize a ficha' USING ERRCODE='40001';
 END IF;
 IF new_amount IS NULL OR new_amount<0 OR new_amount>99999999999 OR round(new_amount,2)<>new_amount OR nullif(btrim(b->>'reason'),'') IS NULL THEN
  RAISE EXCEPTION 'Confira o valor e o motivo da corre��o' USING ERRCODE='22023';
 END IF;
 adjustment:=new_amount-(agreement.data->>'amount')::numeric;
 SELECT * INTO sale FROM finance_items WHERE id=agreement_id AND kind='revenue' AND NOT archived AND data->>'personId'=person::text AND data->>'chartContractId'=agreement_id::text FOR UPDATE;
 SELECT * INTO ledger FROM finance_items WHERE id=(b->'ledger'->>'id')::uuid AND kind='installment' AND NOT archived AND data->>'personId'=person::text AND data->>'chartContractId'=agreement_id::text FOR UPDATE;
 IF sale.id IS NULL OR ledger.id IS NULL OR sale.version<>(b->'sale'->>'version')::integer OR ledger.version<>(b->'ledger'->>'version')::integer THEN
  RAISE EXCEPTION 'Os recebimentos mudaram. Reabra a edi��o do valor' USING ERRCODE='40001';
 END IF;
 IF (sale.data->>'sale')::numeric IS DISTINCT FROM (agreement.data->>'amount')::numeric OR
    b->'sale'->>'id' IS DISTINCT FROM sale.id::text OR b->'sale'->'data' IS DISTINCT FROM (sale.data||jsonb_build_object('sale',new_amount)) OR
    (b->'ledger'->'data'->>'total')::numeric IS DISTINCT FROM (ledger.data->>'total')::numeric+adjustment OR
    ((b->'ledger'->'data')-ARRAY['total','collectionPlan','paidCount']) IS DISTINCT FROM (ledger.data-ARRAY['total','collectionPlan','paidCount']) OR
    (ledger.data ? 'collectionPlan' AND
     (b->'ledger'->'data'->'collectionPlan'->'payments') IS DISTINCT FROM (ledger.data->'collectionPlan'->'payments')) THEN
  RAISE EXCEPTION 'Confira a venda, o saldo e os pagamentos da contrata��o' USING ERRCODE='22023';
 END IF;
 IF agreement.data ? 'procedureId' THEN
  SELECT * INTO clinical FROM relationship_procedures WHERE id=(agreement.data->>'procedureId')::uuid AND person_id=person FOR UPDATE;
  SELECT * INTO metadata FROM patient_chart_entries WHERE person_id=person AND kind='procedure-detail' AND NOT archived AND data->>'procedureId'=clinical.id::text AND data->>'contractId'=agreement_id::text FOR UPDATE;
  IF clinical.id IS NULL OR metadata.id IS NULL THEN RAISE EXCEPTION 'Confira o atendimento vinculado � contrata��o' USING ERRCODE='22023';END IF;
 END IF;
 PERFORM apply_finance('save',b->'sale');
 PERFORM apply_finance('save',b->'ledger');
 PERFORM set_config('geane.contract_price_id',agreement_id::text,true);
 UPDATE patient_chart_entries SET data=b->'data',version=version+1,updated_at=now() WHERE id=agreement_id RETURNING * INTO amended;
 PERFORM set_config('geane.contract_price_id',coalesce(flag,''),true);
 IF clinical.id IS NOT NULL THEN
  UPDATE relationship_procedures SET amount=new_amount,version=version+1,updated_at=now() WHERE id=clinical.id;
  UPDATE patient_chart_entries
   SET data=(data-'pricing')||jsonb_build_object('contractAmount',new_amount)||
    CASE WHEN amended.data->'chartData' ? 'pricing' THEN jsonb_build_object('pricing',amended.data->'chartData'->'pricing') ELSE '{}'::jsonb END,
    version=version+1,updated_at=now() WHERE id=metadata.id;
  clinical_change:=jsonb_build_object('id',clinical.id,'before',clinical.amount,'after',new_amount);
 END IF;
 result:=jsonb_build_object('id',agreement_id,'version',amended.version);
 INSERT INTO relationship_events(id,person_id,kind,actor_id,actor_name,payload)
 VALUES((b->>'eventId')::uuid,person,'chart:patient-chart-contract-price',(b->>'actorId')::uuid,coalesce(b->>'actorName','Equipe'),
  jsonb_build_object('before',to_jsonb(agreement),'after',to_jsonb(amended),'reason',b->>'reason','procedurePrice',clinical_change));
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result)
 VALUES((b->>'requestId')::uuid,person,'patient-chart-contract-price',b->>'fingerprint',result);
 RETURN result;
END $$;


--
-- Name: apply_chart_proposal_contract(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_chart_proposal_contract(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p uuid:=(b->>'personId')::uuid;rid uuid:=(b->>'requestId')::uuid;source patient_chart_entries%ROWTYPE;prior patient_chart_requests%ROWTYPE;item jsonb;items jsonb;answer jsonb;child_answer jsonb;before_value jsonb;previous_flag text;
BEGIN
 PERFORM id FROM people WHERE id=p FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrada' USING ERRCODE='P0002';END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=rid;
 IF FOUND THEN IF prior.person_id<>p OR prior.operation<>'patient-chart-proposal-contract' OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Envio utilizado em outra altera��o' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 SELECT * INTO source FROM patient_chart_entries WHERE id=(b->>'id')::uuid AND person_id=p FOR UPDATE;
 IF NOT FOUND OR source.archived OR NOT(source.kind='budget' OR source.kind='planning' AND source.data->>'mode'='procedure-plan') THEN RAISE EXCEPTION 'Or�amento n�o dispon�vel' USING ERRCODE='P0002';END IF;
 IF source.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'O or�amento mudou em outra janela. Atualize a ficha' USING ERRCODE='40001';END IF;
 SELECT value INTO item FROM jsonb_array_elements(source.data->'items') WHERE value->>'id'=b->>'itemId';
 IF source.data->>'status'='cancelled' OR item IS NULL OR item ? 'contractId' OR item ? 'procedureId' OR item->>'status' IN('performed','completed','cancelled') THEN RAISE EXCEPTION 'Este item j� foi contratado, realizado ou removido' USING ERRCODE='40001';END IF;
 IF b->'contract'->>'personId'<>p::text OR b->'contract'->>'requestId'=rid::text OR b->'contract'->'data'->'proposalSource'->>'entryId'<>source.id::text OR b->'contract'->'data'->'proposalSource'->>'itemId'<>item->>'id' OR (b->'contract'->'data'->'proposalSource'->>'quotedAmount')::numeric IS DISTINCT FROM proposal_quote_amount(source.data,item->>'id') THEN RAISE EXCEPTION 'Confira o v�nculo do contrato com o or�amento' USING ERRCODE='22023';END IF;
 before_value:=to_jsonb(source);previous_flag:=current_setting('geane.proposal_contract',true);PERFORM set_config('geane.proposal_contract',b->'contract'->>'id',true);
 child_answer:=apply_chart_contract('patient-chart-contract',b->'contract');
 SELECT jsonb_agg(CASE WHEN value->>'id'=b->>'itemId' THEN value||jsonb_build_object('contractId',child_answer->>'id') ELSE value END ORDER BY ord) INTO items FROM jsonb_array_elements(source.data->'items') WITH ORDINALITY rows(value,ord);
 -- Aprovar ja vai pra contratada (Geane, 12/12/2026): quando todos os itens
 -- estao contratados, realizados ou removidos, a proposta vira "Contratada".
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) AS v WHERE NOT (v ? 'contractId' OR v ? 'procedureId' OR v->>'status' IN ('performed','completed','cancelled'))) THEN
  UPDATE patient_chart_entries SET data=jsonb_set(jsonb_set(data,'{items}',items),'{status}','"contracted"'::jsonb),version=version+1,updated_at=now() WHERE id=source.id RETURNING * INTO source;
 ELSE
  UPDATE patient_chart_entries SET data=jsonb_set(data,'{items}',items),version=version+1,updated_at=now() WHERE id=source.id RETURNING * INTO source;
 END IF;
 PERFORM set_config('geane.proposal_contract',coalesce(previous_flag,''),true);
 answer:=child_answer||jsonb_build_object('proposalId',source.id,'itemId',b->>'itemId','proposalVersion',source.version);
 INSERT INTO relationship_events(id,person_id,kind,actor_id,actor_name,payload) VALUES((b->>'eventId')::uuid,p,'chart:proposal-contract',(b->>'actorId')::uuid,coalesce(b->>'actorName','Equipe'),jsonb_build_object('before',before_value,'after',to_jsonb(source),'result',answer));
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result) VALUES(rid,p,'patient-chart-proposal-contract',b->>'fingerprint',answer);RETURN answer;
END $$;


--
-- Name: apply_chart_proposal_group(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_chart_proposal_group(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p uuid:=(b->>'personId')::uuid; rid uuid:=(b->>'requestId')::uuid;src patient_chart_entries%ROWTYPE;
 prior patient_chart_requests%ROWTYPE;before_value jsonb;child jsonb:=b->'contract';chosen jsonb:=b->'itemIds'; new_items jsonb; answer jsonb;flag text;
BEGIN
 PERFORM id FROM people WHERE id=p FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente não encontrada' USING ERRCODE='P0002'; END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=rid;
 IF FOUND THEN
  IF prior.person_id<>p OR prior.operation<>'patient-chart-proposal-group' OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Envio utilizado em outra alteração' USING ERRCODE='22023'; END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 SELECT * INTO src FROM patient_chart_entries WHERE id=(b->>'id')::uuid AND person_id=p FOR UPDATE;
 IF NOT FOUND OR src.archived OR src.data->>'status'='cancelled' OR NOT(src.kind='budget' AND src.data->>'mode'='proposal' OR src.kind='planning' AND src.data->>'mode'='procedure-plan') THEN
  RAISE EXCEPTION 'Orçamento não disponível' USING ERRCODE='P0002'; END IF;
 IF src.version IS DISTINCT FROM (b->>'version')::integer THEN RAISE EXCEPTION 'O orçamento mudou em outra janela' USING ERRCODE='40001'; END IF;
 IF jsonb_typeof(chosen) IS DISTINCT FROM 'array' OR jsonb_array_length(chosen) NOT BETWEEN 2 AND 40
  OR jsonb_array_length(chosen)<>(SELECT count(DISTINCT value) FROM jsonb_array_elements_text(chosen))
  OR child->>'personId' IS DISTINCT FROM p::text OR child->>'requestId'=rid::text
  OR child->'data'->'proposalSource'->>'entryId' IS DISTINCT FROM src.id::text
  OR child->'data'->'proposalSource'->>'itemId' IS DISTINCT FROM chosen->>0
  OR (SELECT jsonb_agg(value->'id' ORDER BY ord) FROM jsonb_array_elements(child->'data'->'proposalItems') WITH ORDINALITY x(value,ord)) IS DISTINCT FROM chosen THEN
   RAISE EXCEPTION 'Confira o vínculo do contrato com o orçamento' USING ERRCODE='22023'; END IF;
 before_value:=to_jsonb(src);flag:=current_setting('geane.proposal_contract',true);
 PERFORM set_config('geane.proposal_contract',child->>'id',true);
 answer:=apply_chart_contract('patient-chart-contract',child);
 SELECT jsonb_agg(CASE WHEN chosen ? (value->>'id') THEN value||jsonb_build_object('contractId',answer->>'id') ELSE value END ORDER BY ord) INTO new_items
 FROM jsonb_array_elements(src.data->'items') WITH ORDINALITY x(value,ord);
 -- Aprovar ja vai pra contratada (Geane, 12/12/2026): quando todos os itens
 -- estao contratados, realizados ou removidos, a proposta vira "Contratada".
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(new_items) AS v WHERE NOT (v ? 'contractId' OR v ? 'procedureId' OR v->>'status' IN ('performed','completed','cancelled'))) THEN
  UPDATE patient_chart_entries SET data=jsonb_set(jsonb_set(data,'{items}',new_items),'{status}','"contracted"'::jsonb),version=version+1,updated_at=now() WHERE id=src.id RETURNING * INTO src;
 ELSE
  UPDATE patient_chart_entries SET data=jsonb_set(data,'{items}',new_items),version=version+1,updated_at=now() WHERE id=src.id RETURNING * INTO src;
 END IF;
 PERFORM set_config('geane.proposal_contract',coalesce(flag,''),true);
 answer:=answer||jsonb_build_object('proposalId',src.id,'itemIds',chosen,'proposalVersion',src.version);
 INSERT INTO relationship_events(id,person_id,kind,actor_id,actor_name,payload) VALUES((b->>'eventId')::uuid,p,'chart:proposal-contract',(b->>'actorId')::uuid,coalesce(b->>'actorName','Equipe'),jsonb_build_object('before',before_value,'after',to_jsonb(src),'result',answer));
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result) VALUES(rid,p,'patient-chart-proposal-group',b->>'fingerprint',answer);
 RETURN answer;
END $$;


--
-- Name: apply_clinic_catalog(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_clinic_catalog(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE item clinic_catalog%ROWTYPE;prior clinic_catalog_requests%ROWTYPE;before_value jsonb;answer jsonb;cid text:=b->>'id';rid uuid:=(b->>'requestId')::uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('clinic-catalog-'||cid));
 SELECT * INTO prior FROM clinic_catalog_requests WHERE id=rid;
 IF FOUND THEN IF prior.catalog_id<>cid OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Envio j� utilizado em outra altera��o' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 SELECT * INTO item FROM clinic_catalog WHERE id=cid FOR UPDATE;
 IF coalesce(item.version,0)<>(b->>'version')::integer THEN RAISE EXCEPTION 'O item mudou em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
 before_value:=CASE WHEN item.id IS NULL THEN NULL ELSE to_jsonb(item) END;
 IF item.id IS NULL THEN INSERT INTO clinic_catalog(id,data) VALUES(cid,b->'data') RETURNING * INTO item;
 ELSE UPDATE clinic_catalog SET data=b->'data',version=version+1,updated_at=now() WHERE id=cid RETURNING * INTO item;END IF;
 answer:=jsonb_build_object('id',cid,'version',item.version);
 INSERT INTO clinic_catalog_events(id,catalog_id,actor_name,payload) VALUES((b->>'eventId')::uuid,cid,coalesce(b->>'actorName','Equipe'),jsonb_build_object('before',before_value,'after',to_jsonb(item)));
 INSERT INTO clinic_catalog_requests(id,catalog_id,fingerprint,result) VALUES(rid,cid,b->>'fingerprint',answer);RETURN answer;
END $$;


--
-- Name: apply_finance(text, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_finance(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE r finance_items%ROWTYPE;s finance_settings%ROWTYPE;prior finance_requests%ROWTYPE;answer jsonb;before_value jsonb;rid uuid; 
BEGIN
 IF b->>'requestId' IS NULL OR b->>'fingerprint' IS NULL THEN RAISE EXCEPTION 'Solicita��o financeira inv�lida' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtext('finance-request-'||(b->>'requestId')));
 SELECT * INTO prior FROM finance_requests WHERE id=(b->>'requestId')::uuid;
 IF FOUND THEN IF prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Identificador j� usado. Reabra o formul�rio' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 IF op='settings' THEN
  SELECT * INTO s FROM finance_settings WHERE id='main' FOR UPDATE;
  IF NOT FOUND OR s.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'As listas ou metas mudaram. Atualize antes de salvar' USING ERRCODE='40001';END IF;
  before_value:=to_jsonb(s);UPDATE finance_settings SET value=b->'settings',version=version+1,updated_at=now() WHERE id='main' RETURNING * INTO s;
  answer:=jsonb_build_object('id','main','version',s.version,'replayed',false);
  INSERT INTO finance_events(id,kind,actor_name,payload) VALUES((b->>'eventId')::uuid,'settings',coalesce(b->>'actorName','Acesso aberto'),jsonb_build_object('before',before_value,'after',to_jsonb(s)));
 ELSIF op IN('save','archive') THEN
  rid:=(b->>'id')::uuid;SELECT * INTO r FROM finance_items WHERE id=rid FOR UPDATE;
  IF NOT FOUND THEN
   IF op<>'save' OR (b->>'version')::integer<>0 THEN RAISE EXCEPTION 'Lan�amento n�o encontrado' USING ERRCODE='P0002';END IF;
   INSERT INTO finance_items(id,kind,data) VALUES(rid,b->>'kind',b->'data') RETURNING * INTO r;
  ELSE
   IF r.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'O lan�amento mudou em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
   before_value:=to_jsonb(r);
   IF op='archive' THEN UPDATE finance_items SET archived=(b->>'archived')::boolean,version=version+1,updated_at=now() WHERE id=rid RETURNING * INTO r;
   ELSE
    IF r.kind<>b->>'kind' THEN RAISE EXCEPTION 'O tipo de lan�amento n�o pode ser trocado' USING ERRCODE='22023';END IF;
    UPDATE finance_items SET data=(b->'data')||CASE WHEN r.data ? 'sourceValues' THEN jsonb_build_object('sourceValues',r.data->'sourceValues') ELSE '{}'::jsonb END||CASE WHEN r.data ? 'extraCells' THEN jsonb_build_object('extraCells',r.data->'extraCells') ELSE '{}'::jsonb END,version=version+1,updated_at=now() WHERE id=rid RETURNING * INTO r;
   END IF;
  END IF;
  INSERT INTO finance_events(id,item_id,kind,actor_name,payload) VALUES((b->>'eventId')::uuid,rid,op,coalesce(b->>'actorName','Acesso aberto'),jsonb_build_object('before',before_value,'after',to_jsonb(r)));
  answer:=jsonb_build_object('id',r.id,'version',r.version,'replayed',false);
 ELSE RAISE EXCEPTION 'Opera��o financeira inv�lida' USING ERRCODE='22023';END IF;
 INSERT INTO finance_requests(id,fingerprint,result) VALUES((b->>'requestId')::uuid,b->>'fingerprint',answer);RETURN answer;
END $$;


--
-- Name: apply_finance_correction(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_finance_correction(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE main jsonb:=b->'main';operation jsonb;answer jsonb;prior finance_requests%ROWTYPE;person uuid:=(b->>'personId')::uuid;old_flag text:=current_setting('geane.finance_correction',true);
BEGIN
 IF main->>'requestId' IS NULL OR main->>'fingerprint' IS NULL OR coalesce(b->>'reason','')='' THEN RAISE EXCEPTION 'Informe a corre��o e o motivo do pagamento' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtext('finance-request-'||(main->>'requestId')));SELECT * INTO prior FROM finance_requests WHERE id=(main->>'requestId')::uuid;
 IF FOUND THEN IF prior.fingerprint<>main->>'fingerprint' THEN RAISE EXCEPTION 'Identificador j� usado. Reabra o formul�rio' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 IF person IS NOT NULL THEN PERFORM id FROM people WHERE id=person FOR UPDATE;END IF;
 PERFORM set_config('geane.finance_correction','on',true);PERFORM set_config('geane.finance_reversal_id',main->>'requestId',true);PERFORM set_config('geane.finance_reversal_reason',b->>'reason',true);PERFORM set_config('geane.finance_actor',coalesce(main->>'actorName','Equipe'),true);
 answer:=apply_finance('save',main);
 FOR operation IN SELECT value FROM jsonb_array_elements(coalesce(b->'operations','[]'::jsonb)) LOOP PERFORM apply_finance(operation->>'op',operation->'payload');END LOOP;
 PERFORM set_config('geane.finance_correction',coalesce(old_flag,''),true);
 RETURN answer;
END $$;


--
-- Name: apply_operations(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_operations(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE p geane_sheet.people%ROWTYPE;r geane_sheet.records%ROWTYPE;phone text;current_phone text;today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;before_value jsonb;after_value jsonb;actor_name text;
BEGIN
 IF b->>'accessMode'='public' AND b->>'actorId' IS NULL THEN
  actor_name:='Acesso aberto';
 ELSE
 SELECT name INTO actor_name FROM geane_sheet.access_users WHERE id=(b->>'actorId')::uuid AND active=true AND role IN('admin','operator');
 IF NOT FOUND THEN RAISE EXCEPTION 'Usu�rio sem permiss�o para registrar confer�ncia' USING ERRCODE='42501';END IF;
 END IF;
 PERFORM set_config('geane.actor_id',b->>'actorId',true);PERFORM set_config('geane.actor_name',actor_name,true);
 SELECT * INTO p FROM geane_sheet.people WHERE id=(b->>'personId')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrado' USING ERRCODE='P0002';END IF;
 IF b->>'personVersion' IS NULL THEN RAISE EXCEPTION 'Informe a vers�o atual do paciente' USING ERRCODE='22023';END IF;
 IF p.version<>(b->>'personVersion')::integer THEN RAISE EXCEPTION 'Paciente mudou em outra janela. Atualize antes de conferir' USING ERRCODE='40001';END IF;
 SELECT * INTO r FROM geane_sheet.records WHERE id=(b->>'recordId')::uuid AND person_id=p.id AND merged_into IS NULL AND NOT archived FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Contato n�o encontrado ou arquivado' USING ERRCODE='P0002';END IF;
 IF length(coalesce(b->>'note',''))>5000 THEN RAISE EXCEPTION 'Nota muito longa' USING ERRCODE='22023';END IF;
 IF b->>'area'='phone' THEN
  IF b->>'state' IS NULL OR b->>'state'<>'confirmed' OR b->>'date' IS NULL OR (b->>'date')::date>today THEN RAISE EXCEPTION 'Confirme o telefone e informe a data real da confer�ncia' USING ERRCODE='22023';END IF;
  current_phone:=r.cells->>2;phone:=regexp_replace(coalesce(current_phone,''),'[^0-9]','','g');IF length(phone) IN(10,11) THEN phone:='55'||phone;END IF;
  IF phone!~'^55[0-9]{10,11}$' THEN RAISE EXCEPTION 'Telefone inv�lido. Abra a ficha e corrija o n�mero antes de confirmar' USING ERRCODE='22023';END IF;
  IF phone IS DISTINCT FROM b->>'phoneCanonical' THEN RAISE EXCEPTION 'O telefone mudou. Atualize antes de confirmar' USING ERRCODE='40001';END IF;
  before_value:=p.contact_review;after_value:=jsonb_build_object('state','confirmed','phone',phone,'checked_on',b->>'date','note',coalesce(b->>'note',''),'actor_id',b->>'actorId','actor_name',actor_name,'reviewed_at',now());
  UPDATE geane_sheet.people SET contact_review=after_value,version=version+1,updated_at=now() WHERE id=p.id;
 ELSIF b->>'area'='appointment' THEN
  IF b->>'state' IS NULL OR b->>'state' NOT IN('attended','cancelled','no_show','unknown') THEN RAISE EXCEPTION 'Resultado de confer�ncia inv�lido' USING ERRCODE='22023';END IF;
  IF b->>'state' IN('attended','no_show') AND (b->>'date' IS NULL OR (b->>'date')::date>today) THEN RAISE EXCEPTION 'Informe a data real do atendimento ou aus�ncia, at� hoje' USING ERRCODE='22023';END IF;
  before_value:=jsonb_build_object('state',p.appointment_state,'date',p.appointment_date,'note',p.appointment_note,'review_key',p.appointment_review_key);
  after_value:=jsonb_build_object('state',b->>'state','date',b->>'date','note',coalesce(b->>'note',''),'review_key',b->>'appointmentKey');
  UPDATE geane_sheet.people SET appointment_state=b->>'state',appointment_date=(b->>'date')::date,appointment_note=coalesce(b->>'note',''),appointment_updated_at=now(),appointment_review_key=b->>'appointmentKey',version=version+1,updated_at=now() WHERE id=p.id;
 ELSE RAISE EXCEPTION '�rea de confer�ncia inv�lida' USING ERRCODE='22023';END IF;
 INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES((b->>'eventId')::uuid,p.id,r.id,'review',jsonb_build_object('area',b->>'area','state',b->>'state','date',b->>'date','note',coalesce(b->>'note',''),'before',before_value,'after',after_value));
 RETURN jsonb_build_object('ok',true,'area',b->>'area','state',b->>'state','person_version',p.version+1);
END $_$;


--
-- Name: apply_patient_chart(text, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_patient_chart(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p uuid:=(b->>'personId')::uuid;rid uuid:=(b->>'requestId')::uuid;eid uuid:=(b->>'id')::uuid;
 prior patient_chart_requests%ROWTYPE;entry patient_chart_entries%ROWTYPE;meta patient_chart_entries%ROWTYPE;
 before_value jsonb;after_value jsonb;answer jsonb;clinical_result jsonb;receipt_result jsonb;old_item jsonb;next_item jsonb;items jsonb;additional_receipt jsonb;
BEGIN
 IF op NOT IN('patient-chart-save','patient-chart-archive','patient-chart-procedure','patient-chart-perform') THEN RAISE EXCEPTION 'Opera��o da ficha inv�lida' USING ERRCODE='22023';END IF;
 -- This patient row serializes chart writes and replay checks without changing
 -- the established relationship profile versions for independent chart edits.
 PERFORM id FROM people WHERE id=p FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrada' USING ERRCODE='P0002';END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=rid;
 IF FOUND THEN
  IF prior.person_id<>p OR prior.operation<>op OR prior.fingerprint<>b->>'fingerprint' THEN RAISE EXCEPTION 'Identificador j� usado em outra altera��o' USING ERRCODE='22023';END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 IF op IN('patient-chart-save','patient-chart-archive','patient-chart-perform') THEN
  SELECT * INTO entry FROM patient_chart_entries WHERE id=eid AND person_id=p FOR UPDATE;
  IF FOUND THEN
   IF entry.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Esta se��o mudou em outra janela. Atualize a ficha antes de salvar' USING ERRCODE='40001';END IF;
   IF entry.archived THEN RAISE EXCEPTION 'Este registro foi exclu�do. Atualize a ficha' USING ERRCODE='40001';END IF;
   before_value:=to_jsonb(entry);
  ELSIF op<>'patient-chart-save' OR (b->>'version')::integer<>0 THEN RAISE EXCEPTION 'Registro da ficha n�o encontrado' USING ERRCODE='P0002';END IF;
 END IF;
 IF op='patient-chart-save' THEN
  IF entry.id IS NOT NULL AND entry.kind<>b->>'kind' THEN RAISE EXCEPTION 'O tipo do registro deve ser preservado' USING ERRCODE='22023';END IF;
  IF b->>'kind'='budget' THEN
   FOR old_item IN SELECT value FROM jsonb_array_elements(coalesce(entry.data->'items','[]')) WHERE value->>'status'='performed' LOOP
    SELECT value INTO next_item FROM jsonb_array_elements(b->'data'->'items') WHERE value->>'id'=old_item->>'id';
    IF next_item IS DISTINCT FROM old_item THEN RAISE EXCEPTION 'Preserve os itens j� realizados e seus v�nculos' USING ERRCODE='22023';END IF;
   END LOOP;
   FOR next_item IN SELECT value FROM jsonb_array_elements(b->'data'->'items') WHERE value->>'status'='performed' OR value ? 'procedureId' LOOP
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(entry.data->'items','[]')) v WHERE v=next_item AND v->>'status'='performed') THEN RAISE EXCEPTION 'Use Marcar como realizado para vincular o atendimento' USING ERRCODE='22023';END IF;
   END LOOP;
  END IF;
  IF b->>'kind'='procedure-detail' OR b->>'kind'='appointment' AND nullif(b->'data'->>'procedureId','') IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM relationship_procedures WHERE id=(b->'data'->>'procedureId')::uuid AND person_id=p) THEN RAISE EXCEPTION 'O procedimento deve pertencer � mesma paciente' USING ERRCODE='22023';END IF;
  END IF;
  IF b->>'kind'='document' THEN
   IF entry.id IS NOT NULL AND entry.data->>'sha256'<>b->'data'->>'sha256' THEN RAISE EXCEPTION 'Preserve o arquivo original. Envie outro documento para adicionar um novo arquivo' USING ERRCODE='22023';END IF;
   IF (SELECT coalesce(sum((data->>'size')::bigint),0) FROM patient_chart_entries WHERE person_id=p AND kind='document' AND id<>eid)+(b->'data'->>'size')::bigint>20971520 THEN RAISE EXCEPTION 'O limite de documentos desta paciente � 20 MB' USING ERRCODE='22023';END IF;
  END IF;
  IF entry.id IS NULL THEN
   IF (SELECT count(*) FROM patient_chart_entries WHERE person_id=p)>1000 THEN RAISE EXCEPTION 'O limite de registros desta ficha foi atingido' USING ERRCODE='22023';END IF;
   INSERT INTO patient_chart_entries(id,person_id,kind,data) VALUES(eid,p,b->>'kind',b->'data') RETURNING * INTO entry;
  ELSE UPDATE patient_chart_entries SET data=b->'data',version=version+1,updated_at=now() WHERE id=eid RETURNING * INTO entry;END IF;
  after_value:=to_jsonb(entry);answer:=jsonb_build_object('id',entry.id,'version',entry.version);
 ELSIF op='patient-chart-archive' THEN
  IF entry.kind='budget' AND EXISTS(SELECT 1 FROM jsonb_array_elements(entry.data->'items') i WHERE i->>'status'='performed') THEN RAISE EXCEPTION 'Preserve o or�amento com itens realizados para manter os v�nculos' USING ERRCODE='22023';END IF;
  UPDATE patient_chart_entries SET archived=true,version=version+1,updated_at=now() WHERE id=eid RETURNING * INTO entry;
  after_value:=to_jsonb(entry);answer:=jsonb_build_object('id',entry.id,'version',entry.version);
 ELSE
  IF op='patient-chart-perform' THEN
   IF entry.kind<>'budget' OR entry.data->>'mode'='proposal' THEN RAISE EXCEPTION 'Contrate este item pelo or�amento antes de registrar o atendimento' USING ERRCODE='22023';END IF;
   SELECT value INTO old_item FROM jsonb_array_elements(entry.data->'items') WHERE value->>'id'=b->>'itemId';
   IF old_item IS NULL OR old_item->>'status'='performed' THEN RAISE EXCEPTION 'O item j� foi realizado ou removido. Atualize a ficha' USING ERRCODE='40001';END IF;
   IF old_item->>'procedureKey'<>b->'clinical'->>'procedureKey' OR geane_sheet.proposal_quote_amount(entry.data,old_item->>'id')<>(b->'clinical'->>'amount')::numeric /* proposals-net-lines-v1 */ THEN RAISE EXCEPTION 'O procedimento deve manter o item e o valor do or�amento' USING ERRCODE='22023';END IF;
  END IF;
  clinical_result:=apply_relationship('procedure',b->'clinical');
  IF b->'receipt' IS NOT NULL AND b->'receipt'<>'null'::jsonb THEN receipt_result:=apply_finance('save',b->'receipt');END IF;
  FOR additional_receipt IN SELECT value FROM jsonb_array_elements(coalesce(b->'additionalReceipts','[]')) LOOP PERFORM apply_finance('save',additional_receipt);END LOOP;
  SELECT * INTO meta FROM patient_chart_entries WHERE id=(b->>'metadataId')::uuid AND person_id=p FOR UPDATE;
  IF meta.id IS NOT NULL THEN
   IF meta.archived OR meta.version<>(b->>'metadataVersion')::integer THEN RAISE EXCEPTION 'Os detalhes do atendimento mudaram. Atualize a ficha' USING ERRCODE='40001';END IF;
   UPDATE patient_chart_entries SET data=b->'metadata',version=version+1,updated_at=now() WHERE id=meta.id RETURNING * INTO meta;
  ELSE
   IF (b->>'metadataVersion')::integer<>0 THEN RAISE EXCEPTION 'Detalhes do procedimento n�o encontrados' USING ERRCODE='40001';END IF;
   INSERT INTO patient_chart_entries(id,person_id,kind,data) VALUES((b->>'metadataId')::uuid,p,'procedure-detail',b->'metadata') RETURNING * INTO meta;
  END IF;
  IF op='patient-chart-perform' THEN
   SELECT jsonb_agg(CASE WHEN value->>'id'=b->>'itemId' THEN value||jsonb_build_object('status','performed','procedureId',clinical_result->>'id') ELSE value END ORDER BY ord) INTO items FROM jsonb_array_elements(entry.data->'items') WITH ORDINALITY AS rows(value,ord);
   UPDATE patient_chart_entries SET data=jsonb_set(data,'{items}',items),version=version+1,updated_at=now() WHERE id=entry.id RETURNING * INTO entry;
   after_value:=to_jsonb(entry);
  ELSE after_value:=to_jsonb(meta);END IF;
  answer:=jsonb_build_object('id',coalesce(entry.id,meta.id),'version',coalesce(entry.version,meta.version),'procedureId',clinical_result->>'id','clinical',clinical_result,'receipt',receipt_result);
 END IF;
 -- Documents retain immutable bytes in the entry; audit events keep metadata
 -- and hashes so their content is not duplicated on every note edit.
 IF before_value->>'kind'='document' THEN before_value:=jsonb_set(before_value,'{data}',(before_value->'data')-'base64');END IF;
 IF after_value->>'kind'='document' THEN after_value:=jsonb_set(after_value,'{data}',(after_value->'data')-'base64');END IF;
 INSERT INTO relationship_events(id,person_id,kind,actor_id,actor_name,payload) VALUES((b->>'eventId')::uuid,p,'chart:'||op,(b->>'actorId')::uuid,coalesce(b->>'actorName','Acesso aberto'),jsonb_build_object('before',before_value,'after',after_value,'result',answer));
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result) VALUES(rid,p,op,b->>'fingerprint',answer);
 RETURN answer;
END $$;


--
-- Name: apply_relationship(text, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_relationship(op text, b jsonb) RETURNS jsonb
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


--
-- Name: apply_workflow(text, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.apply_workflow(op text, b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p geane_sheet.people%ROWTYPE;r geane_sheet.records%ROWTYPE;own geane_sheet.records%ROWTYPE;existing geane_sheet.conversations%ROWTYPE;s geane_sheet.clinic_settings%ROWTYPE;today date:=(now() AT TIME ZONE 'America/Sao_Paulo')::date;latest date;is_latest boolean;patch jsonb;next_value jsonb;context jsonb;result jsonb;new_stage text;positive boolean:=false;
BEGIN
 PERFORM set_config('geane.actor_id',coalesce(b->>'actorId',''),true);
 PERFORM set_config('geane.actor_name',coalesce(b->>'actorName',''),true);
 IF op='settings' THEN
  SELECT * INTO s FROM geane_sheet.clinic_settings WHERE id=1 FOR UPDATE;
  IF s.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Configura��o atualizada em outra janela' USING ERRCODE='40001';END IF;
  UPDATE geane_sheet.clinic_settings SET value=b->'value',version=version+1,updated_at=now() WHERE id=1 RETURNING * INTO s;
  INSERT INTO geane_sheet.workflow_events(id,kind,payload) VALUES((b->>'eventId')::uuid,'settings_changed',jsonb_build_object('value',s.value,'version',s.version));RETURN to_jsonb(s);
 END IF;
 SELECT * INTO p FROM geane_sheet.people WHERE id=(b->>'personId')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente n�o encontrado' USING ERRCODE='P0002';END IF;
 IF op='contact' THEN
  SELECT * INTO existing FROM geane_sheet.conversations WHERE id=(b->>'id')::uuid;
  IF FOUND THEN IF existing.request_fingerprint<>b->>'fingerprint' OR existing.person_id<>p.id THEN RAISE EXCEPTION 'Identificador de conversa j� utilizado' USING ERRCODE='22023';END IF;RETURN jsonb_build_object('id',existing.id,'replayed',true);END IF;
 END IF;
 IF b ? 'personVersion' AND p.version<>(b->>'personVersion')::integer THEN RAISE EXCEPTION 'Paciente mudou em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
 SELECT * INTO r FROM geane_sheet.records WHERE id=(b->>'recordId')::uuid AND person_id=p.id AND merged_into IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Registro n�o encontrado' USING ERRCODE='P0002';END IF;
 IF op='stage' OR (op='update' AND coalesce((b->>'stageExplicit')::boolean,false)) THEN
  IF op='update' AND r.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Contato mudou em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
  new_stage:=CASE WHEN op='stage' THEN b->>'stage' ELSE coalesce(b->>'pipelineStage',b->'cells'->>0) END;
  IF new_stage IS NULL OR length(new_stage)>200 THEN RAISE EXCEPTION 'Etapa inv�lida' USING ERRCODE='22023';END IF;
  UPDATE geane_sheet.people SET pipeline_stage=new_stage,version=version+1,updated_at=now() WHERE id=p.id;
  INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES((b->>'eventId')::uuid,p.id,r.id,'stage_changed',jsonb_build_object('before',p.pipeline_stage,'after',new_stage));
  SELECT to_jsonb(x) INTO result FROM geane_sheet.records x WHERE id=r.id;RETURN result;
 ELSIF op='owner' THEN
  IF b->>'ownerId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM geane_sheet.access_users WHERE id=(b->>'ownerId')::uuid AND active=true) THEN RAISE EXCEPTION 'Respons�vel n�o encontrado ou inativo' USING ERRCODE='22023';END IF;
  UPDATE geane_sheet.people SET owner_id=(b->>'ownerId')::uuid,version=version+1,updated_at=now() WHERE id=p.id;
  INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES((b->>'eventId')::uuid,p.id,r.id,'owner_changed',jsonb_build_object('before',p.owner_id,'after',b->>'ownerId'));RETURN jsonb_build_object('ok',true);
 ELSIF op='result' THEN
  IF b->>'result' IS NOT NULL AND b->>'result' NOT IN('won','lost') THEN RAISE EXCEPTION 'Resultado inv�lido' USING ERRCODE='22023';END IF;
  UPDATE geane_sheet.people SET commercial_result=b->>'result',commercial_result_reason=coalesce(b->>'reason',''),commercial_result_at=CASE WHEN b->>'result' IS NULL THEN NULL ELSE now() END,version=version+1,updated_at=now() WHERE id=p.id;
  INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES((b->>'eventId')::uuid,p.id,r.id,'commercial_result_changed',jsonb_build_object('before',p.commercial_result,'after',b->>'result','reason',b->>'reason'));RETURN jsonb_build_object('ok',true);
 ELSIF op='update' THEN
  IF r.version<>(b->>'version')::integer THEN RAISE EXCEPTION 'Contato mudou em outra janela. Atualize antes de salvar' USING ERRCODE='40001';END IF;
  UPDATE geane_sheet.records SET cells=b->'cells',archived=(b->>'archived')::boolean,version=version+1,updated_at=now() WHERE id=r.id;
  IF b ? 'nextAction' THEN
   next_value:=b->'nextAction';
   SELECT * INTO own FROM geane_sheet.records WHERE id=coalesce(p.action_record_id,r.id) AND person_id=p.id AND merged_into IS NULL FOR UPDATE;
   IF NOT FOUND OR own.archived THEN own:=r;END IF;
   context:=CASE WHEN b ? 'context' AND b->'context'<>'null'::jsonb THEN b->'context' WHEN own.next_action=next_value->>'description' AND own.next_action_on IS NOT DISTINCT FROM (next_value->>'date')::date THEN own.next_action_context ELSE NULL END;
   UPDATE geane_sheet.records SET next_action=next_value->>'description',next_action_on=(next_value->>'date')::date,next_action_done=(next_value->>'done')::boolean,next_action_context=context,version=version+CASE WHEN id=r.id THEN 0 ELSE 1 END,updated_at=now() WHERE id=own.id;
   UPDATE geane_sheet.people SET action_record_id=CASE WHEN trim(next_value->>'description')='' THEN NULL ELSE own.id END WHERE id=p.id;
   INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES((b->>'eventId')::uuid,p.id,own.id,'action_saved',next_value);
  END IF;
  IF b ? 'pipelineStage' THEN
   IF length(b->>'pipelineStage')>200 THEN RAISE EXCEPTION 'Etapa inv�lida' USING ERRCODE='22023';END IF;
   UPDATE geane_sheet.people SET pipeline_stage=b->>'pipelineStage' WHERE id=p.id;
   IF p.pipeline_stage IS DISTINCT FROM b->>'pipelineStage' THEN INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES(gen_random_uuid(),p.id,r.id,'stage_changed',jsonb_build_object('before',p.pipeline_stage,'after',b->>'pipelineStage'));END IF;
  END IF;
  UPDATE geane_sheet.people SET identity_name=CASE WHEN primary_record_id=r.id THEN geane_sheet.identity_name(b->'cells'->>1) ELSE identity_name END,identity_phone=CASE WHEN primary_record_id=r.id THEN geane_sheet.identity_phone(b->'cells'->>2) ELSE identity_phone END,version=version+1,updated_at=now() WHERE id=p.id;
  SELECT to_jsonb(x) INTO result FROM geane_sheet.records x WHERE id=r.id;RETURN result;
 ELSIF op='contact' THEN
  IF r.archived THEN RAISE EXCEPTION 'Restaure o contato antes de registrar uma conversa' USING ERRCODE='22023';END IF;
  SELECT max(d) INTO latest FROM(SELECT occurred_on d FROM geane_sheet.conversations WHERE person_id=p.id AND outcome<>'contact_updated' UNION ALL SELECT geane_sheet.source_day(cells->>4) FROM geane_sheet.records WHERE person_id=p.id AND merged_into IS NULL AND geane_sheet.source_day(cells->>4)<=today) q;
  is_latest:=latest IS NULL OR (b->>'occurredOn')::date>=latest;
  INSERT INTO geane_sheet.conversations(id,person_id,record_id,outcome,channel,note,occurred_on,next_contact_on,appointment_on,custom_action,request_fingerprint) VALUES((b->>'id')::uuid,p.id,r.id,b->>'outcome',b->>'channel',b->>'note',(b->>'occurredOn')::date,(b->>'nextContactOn')::date,(b->>'appointmentOn')::date,coalesce(b->>'customAction',''),b->>'fingerprint');
  IF b->>'outcome'='contact_updated' THEN
   UPDATE geane_sheet.people SET version=version+1,updated_at=now() WHERE id=p.id;
   RETURN jsonb_build_object('id',b->>'id','replayed',false,'updatedCurrentAction',false,'activityOnly',true);
  END IF;
  IF is_latest THEN
   IF p.action_record_id IS NOT NULL THEN UPDATE geane_sheet.records SET next_action_done=true,version=version+1,updated_at=now() WHERE id=p.action_record_id AND NOT next_action_done;END IF;
   patch:=jsonb_set(r.cells,'{4}',to_jsonb(to_char((b->>'occurredOn')::date,'DD/MM/YYYY')));
   UPDATE geane_sheet.records SET cells=patch,version=version+1,updated_at=now() WHERE id=r.id;
   positive:=coalesce((b->>'positiveReactivation')::boolean,false);
   UPDATE geane_sheet.people SET action_record_id=NULL,
    patient_pause=CASE WHEN b->>'outcome' IN('waiting','no_interest') THEN jsonb_build_object('outcome',b->>'outcome','next_contact_on',CASE WHEN b->>'outcome'='waiting' THEN b->>'nextContactOn' ELSE NULL END,'recorded_on',b->>'occurredOn','conversation_id',b->>'id','reason',CASE WHEN b->>'outcome'='no_interest' THEN 'Paciente informou falta de interesse.' ELSE 'Paciente pediu para aguardar o momento combinado.' END,'evidence',b->>'note') WHEN positive THEN NULL ELSE patient_pause END,
    decision_type=CASE WHEN positive OR b->>'outcome' IN('waiting','no_interest') THEN NULL ELSE decision_type END,
    decision_signature=CASE WHEN positive OR b->>'outcome' IN('waiting','no_interest') THEN NULL ELSE decision_signature END
   WHERE id=p.id;
  END IF;
  UPDATE geane_sheet.people SET version=version+1,updated_at=now() WHERE id=p.id;
  RETURN jsonb_build_object('id',b->>'id','replayed',false,'updatedCurrentAction',is_latest,'activityOnly',false);
 ELSIF op='decision' THEN
  IF r.archived THEN RAISE EXCEPTION 'Restaure o contato primeiro' USING ERRCODE='22023';END IF;
  IF b->>'type'='resume' THEN UPDATE geane_sheet.people SET decision_type=NULL,decision_signature=NULL,decision_reason='',snoozed_until=NULL,version=version+1,updated_at=now() WHERE id=p.id;
  ELSE UPDATE geane_sheet.people SET decision_type=b->>'type',decision_signature=b->>'signature',decision_reason=b->>'reason',snoozed_until=(b->>'until')::date,version=version+1,updated_at=now() WHERE id=p.id;END IF;
  INSERT INTO geane_sheet.workflow_events(id,person_id,record_id,kind,payload) VALUES((b->>'eventId')::uuid,p.id,r.id,'decision',b-'personVersion');RETURN jsonb_build_object('ok',true);
 ELSE RAISE EXCEPTION 'Opera��o desconhecida' USING ERRCODE='22023';END IF;
END $$;


--
-- Name: attach_actor(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.attach_actor() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$ BEGIN NEW.actor_id:=coalesce(NEW.actor_id,geane_sheet.actor_id_setting());NEW.actor_name:=coalesce(NEW.actor_name,nullif(left(current_setting('geane.actor_name',true),100),''));RETURN NEW;END $$;


--
-- Name: audit_record(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.audit_record() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' AND (NEW.original_cells IS DISTINCT FROM OLD.original_cells OR NEW.source_id IS DISTINCT FROM OLD.source_id OR NEW.source_row IS DISTINCT FROM OLD.source_row) THEN RAISE EXCEPTION 'Original imut�vel';END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'person_id')=(to_jsonb(OLD)-'person_id') THEN RETURN NEW;END IF;
 INSERT INTO geane_sheet.events(record_id,action,before_state,after_state,actor_id,actor_name) VALUES(NEW.id,CASE WHEN TG_OP='INSERT' AND NEW.source_row IS NOT NULL THEN 'importado' WHEN TG_OP='INSERT' THEN 'criado' WHEN NEW.merged_into IS DISTINCT FROM OLD.merged_into THEN 'unificado' WHEN NEW.archived AND NOT OLD.archived THEN 'arquivado' WHEN NOT NEW.archived AND OLD.archived THEN 'restaurado' ELSE 'editado' END,CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END,to_jsonb(NEW),geane_sheet.actor_id_setting(),nullif(left(current_setting('geane.actor_name',true),100),''));RETURN NEW;END $$;


--
-- Name: contract_removed_quote_data(jsonb, text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.contract_removed_quote_data(entry_data jsonb, entry_id text) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$
 SELECT jsonb_set(entry_data,'{items}',coalesce((
  SELECT jsonb_agg(CASE WHEN value->>'contractId'=entry_id THEN value-'contractId' ELSE value END ORDER BY ord)
  FROM jsonb_array_elements(entry_data->'items') WITH ORDINALITY a(value,ord)
 ),'[]'::jsonb))
$$;


--
-- Name: delete_patient_with_links(uuid, integer); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.delete_patient_with_links(target uuid, expected_version integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    SET lock_timeout TO '5s'
    AS $_$
DECLARE
 selected people%ROWTYPE;
 family uuid[];
 record_ids uuid[];
 clinical_ids text[];
 member_ids uuid[];
 financial_ids uuid[];
 table_name text;
BEGIN
 SELECT * INTO selected FROM people WHERE id=target FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('deleted',false); END IF;
 IF selected.merged_into IS NOT NULL OR selected.version<>expected_version THEN
  RAISE EXCEPTION 'A ficha mudou. Atualize antes de excluir.' USING ERRCODE='40001';
 END IF;

 WITH RECURSIVE identities(id) AS (
  SELECT target UNION SELECT p.id FROM people p JOIN identities a ON p.merged_into=a.id
 )
 SELECT array_agg(id) INTO family FROM identities;
 PERFORM 1 FROM people WHERE id=ANY(family) ORDER BY id FOR UPDATE;
 SELECT coalesce(array_agg(id),'{}') INTO record_ids FROM records WHERE person_id=ANY(family);
 SELECT coalesce(array_agg(id),'{}') INTO member_ids FROM campaign_recipients WHERE person_id=ANY(family);
 SELECT coalesce(array_agg(id::text),'{}') INTO clinical_ids FROM (
  SELECT id FROM relationship_procedures WHERE person_id=ANY(family)
  UNION SELECT id FROM patient_chart_entries WHERE person_id=ANY(family)
 ) related;

 -- Follow explicit ownership and exact links only. Include archived rows and
 -- deposits, splits, forecasts and receipts whose owner comes from the parent.
 WITH RECURSIVE links AS (
  SELECT item.id, ref.value AS parent
  FROM finance_items item CROSS JOIN LATERAL (VALUES
   (item.data->>'installmentId'), (item.data->>'chartContractInstallmentId'),
   (item.data->>'chartProtocolInstallmentId'), (item.data->>'cardSettlementLedgerId'),
   (item.data->>'cardSettlementRootId'), (item.data->>'receiptForecastLedgerId'),
   (item.data->>'duplicateOf'), (item.data->'paymentReversal'->>'ledgerId')
  ) ref(value)
  WHERE item.kind IN ('installment','revenue') AND ref.value IS NOT NULL
  UNION
  SELECT receipt.id, ledger.id::text
  FROM finance_items ledger
  CROSS JOIN LATERAL jsonb_array_elements(
   coalesce(ledger.data#>'{collectionPlan,payments}','[]'::jsonb)
   ||coalesce(ledger.data#>'{collectionPlan,historicalPayments}','[]'::jsonb)
   ||jsonb_build_array(jsonb_build_object('receiptId',ledger.data->>'initialReceiptId'))
  ) payment
  JOIN finance_items receipt ON receipt.kind='revenue' AND receipt.id::text=payment->>'receiptId'
  WHERE ledger.kind='installment'
 ), scope(id) AS (
  SELECT id FROM finance_items WHERE kind IN ('revenue','installment') AND (
   data->>'personId'=ANY(family::text[]) OR id::text=ANY(clinical_ids)
   OR data->>'crmProcedureId'=ANY(clinical_ids) OR data->>'chartProcedureId'=ANY(clinical_ids)
   OR data->>'chartContractId'=ANY(clinical_ids)
   OR (data->'context'->>'type' IN ('contract','procedure','protocol') AND data->'context'->>'id'=ANY(clinical_ids))
  )
  UNION
  SELECT links.id FROM links JOIN scope parent ON links.parent=parent.id::text
 )
 SELECT coalesce(array_agg(id),'{}') INTO financial_ids FROM scope;
 PERFORM 1 FROM finance_items WHERE id=ANY(financial_ids) ORDER BY id FOR UPDATE;
 IF EXISTS (
  SELECT 1 FROM finance_items WHERE id=ANY(financial_ids)
   AND nullif(data->>'personId','') IS NOT NULL AND NOT (data->>'personId'=ANY(family::text[]))
 ) THEN
  RAISE EXCEPTION 'Há um lançamento vinculado a duas fichas. Confira o vínculo no Financeiro antes de excluir.' USING ERRCODE='22023';
 END IF;

 DELETE FROM finance_requests WHERE result->>'id'=ANY(financial_ids::text[]);
 DELETE FROM finance_events WHERE item_id=ANY(financial_ids);
 DELETE FROM finance_items WHERE id=ANY(financial_ids);

 DELETE FROM campaign_events WHERE person_id=ANY(family) OR recipient_id=ANY(member_ids);
 DELETE FROM campaign_requests
  WHERE result->>'personId'=ANY(family::text[]) OR result->>'id'=ANY(member_ids::text[]);
 -- A batch may have added several patients. Keep its replay data for the others.
 UPDATE campaign_requests request SET result=jsonb_set(result,'{ids}',(
  SELECT coalesce(jsonb_agg(entry.value ORDER BY entry.ordinality),'[]'::jsonb)
  FROM jsonb_array_elements(request.result->'ids') WITH ORDINALITY entry
  WHERE NOT (entry.value#>>'{}'=ANY(member_ids::text[]))
 )) WHERE jsonb_typeof(result->'ids')='array' AND (result->'ids') ?| member_ids::text[];
 DELETE FROM campaign_recipients WHERE id=ANY(member_ids);

 DELETE FROM events WHERE record_id=ANY(record_ids);
 DELETE FROM workflow_events WHERE person_id=ANY(family) OR record_id=ANY(record_ids);
 DELETE FROM conversations WHERE person_id=ANY(family) OR record_id=ANY(record_ids);
 DELETE FROM patient_merges WHERE canonical_id=ANY(family) OR alias_ids && family;
 FOREACH table_name IN ARRAY ARRAY[
  'relationship_events','relationship_requests','relationship_appointments','relationship_tasks',
  'relationship_cadences','relationship_procedures','relationship_quotes','relationship_profiles',
  'patient_chart_requests','patient_chart_entries','records'
 ] LOOP
  EXECUTE format('DELETE FROM %I WHERE person_id=ANY($1)',table_name) USING family;
 END LOOP;
 DELETE FROM people WHERE id=ANY(family);
 RETURN jsonb_build_object('deleted',true);
END $_$;


--
-- Name: finance_installment_offer_key(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.finance_installment_offer_key(payload jsonb) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE p uuid;target uuid;procedure_id uuid;agreement_id uuid;source patient_chart_entries%ROWTYPE;agreement patient_chart_entries%ROWTYPE;identity text;valid_uuid constant text:='^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$';
BEGIN
 IF coalesce(payload->>'personId','')!~valid_uuid THEN RETURN NULL;END IF;p:=(payload->>'personId')::uuid;
 IF coalesce(payload->>'chartContractId','')~valid_uuid THEN agreement_id:=(payload->>'chartContractId')::uuid;
 ELSIF coalesce(payload->>'chartProcedureId','')~valid_uuid THEN procedure_id:=(payload->>'chartProcedureId')::uuid;
 ELSIF payload->'context'->>'type'='procedure' AND coalesce(payload->'context'->>'id','')~valid_uuid THEN procedure_id:=(payload->'context'->>'id')::uuid;
 ELSIF payload->'context'->>'type' IN('club','contract') AND coalesce(payload->'context'->>'id','')~valid_uuid THEN
  target:=(payload->'context'->>'id')::uuid;SELECT * INTO source FROM patient_chart_entries WHERE id=target AND person_id=p;
  IF source.kind='contract' THEN agreement_id:=source.id;
  ELSIF source.kind='procedure-detail' AND coalesce(source.data->>'procedureId','')~valid_uuid THEN
   procedure_id:=(source.data->>'procedureId')::uuid;
   IF coalesce(source.data->>'contractId','')~valid_uuid THEN agreement_id:=(source.data->>'contractId')::uuid;END IF;
  END IF;
 END IF;
 IF procedure_id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM relationship_procedures WHERE id=procedure_id AND person_id=p) THEN RETURN NULL;END IF;
  IF agreement_id IS NULL THEN SELECT (data->>'contractId')::uuid INTO agreement_id FROM patient_chart_entries WHERE kind='procedure-detail' AND person_id=p AND data->>'procedureId'=procedure_id::text AND coalesce(data->>'contractId','')~valid_uuid ORDER BY id LIMIT 1;END IF;
 END IF;
 IF agreement_id IS NOT NULL THEN
  SELECT * INTO agreement FROM patient_chart_entries WHERE id=agreement_id AND person_id=p AND kind='contract';
  IF agreement.id IS NULL OR procedure_id IS NOT NULL AND agreement.data->>'procedureId' IS DISTINCT FROM procedure_id::text THEN RETURN NULL;END IF;
  identity:='contract:'||agreement_id::text;
 ELSIF procedure_id IS NOT NULL THEN identity:='procedure:'||procedure_id::text;
 ELSE RETURN NULL;END IF;
 RETURN p::text||':'||identity;
END $_$;


--
-- Name: guard_botox_club(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_botox_club() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE club patient_chart_entries%ROWTYPE;ledger finance_items%ROWTYPE;paid integer;interval_count integer;cycle integer;used integer;
BEGIN
 IF TG_OP='UPDATE' AND OLD.kind='planning' AND OLD.data->>'mode'='botox-club' AND NEW.data->>'mode' IS DISTINCT FROM 'botox-club' THEN RAISE EXCEPTION 'Preserve o plano e o hist�rico do Clube do Botox' USING ERRCODE='22023';END IF;
 IF TG_OP='UPDATE' AND OLD.kind='appointment' AND OLD.data->>'botoxClubId' IS NOT NULL AND (NEW.data->>'botoxClubId' IS DISTINCT FROM OLD.data->>'botoxClubId' OR NEW.data->>'botoxClubCycle' IS DISTINCT FROM OLD.data->>'botoxClubCycle') THEN RAISE EXCEPTION 'Preserve o v�nculo e o atendimento do Clube do Botox' USING ERRCODE='22023';END IF;
 IF NOT(coalesce(NEW.kind='planning' AND NEW.data->>'mode'='botox-club' OR NEW.kind='appointment' AND NEW.data->>'botoxClubId' IS NOT NULL,false)) THEN RETURN NEW;END IF;
 PERFORM id FROM people WHERE id=NEW.person_id FOR UPDATE;
 IF NEW.kind='planning' THEN
  club:=NEW;
  IF NEW.archived OR NEW.data->>'status'='cancelled' THEN
   IF EXISTS(SELECT 1 FROM patient_chart_entries a WHERE a.person_id=NEW.person_id AND a.kind='appointment' AND NOT a.archived AND a.data->>'botoxClubId'=NEW.id::text AND a.data->>'status' IN('scheduled','confirmed')) THEN RAISE EXCEPTION 'Confira os agendamentos ativos antes de encerrar este plano' USING ERRCODE='22023';END IF;
   RETURN NEW;
  END IF;
  IF NEW.data->>'plan' NOT IN('4-month','6-month') OR (NEW.data->>'paidBaseline')::integer NOT BETWEEN 0 AND 12 OR (NEW.data->>'linkedPaidBaseline')::integer NOT BETWEEN 0 AND 1200 THEN RAISE EXCEPTION 'Confira o plano e as parcelas j� pagas do Clube do Botox' USING ERRCODE='22023';END IF;
 ELSE
  IF NEW.archived OR NEW.data->>'status' IN('cancelled','missed') THEN RETURN NEW;END IF;
  SELECT * INTO club FROM patient_chart_entries WHERE id=(NEW.data->>'botoxClubId')::uuid AND person_id=NEW.person_id AND kind='planning' AND data->>'mode'='botox-club' AND NOT archived AND data->>'status'<>'cancelled';
  IF NOT FOUND THEN RAISE EXCEPTION 'Plano do Clube do Botox n�o encontrado nesta ficha' USING ERRCODE='22023';END IF;
 END IF;
 interval_count:=CASE WHEN club.data->>'plan'='4-month' THEN 4 ELSE 6 END;
 paid:=coalesce((club.data->>'paidBaseline')::integer,0);
 IF club.data->>'installmentId' IS NOT NULL THEN
  SELECT * INTO ledger FROM finance_items WHERE id=(club.data->>'installmentId')::uuid AND kind='installment' AND NOT archived AND data->>'personId'=NEW.person_id::text FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Escolha um parcelamento ativo vinculado a esta paciente' USING ERRCODE='22023';END IF;
  IF NEW.kind='planning' AND coalesce((ledger.data->>'paidCount')::integer,0)+coalesce((ledger.data->>'installmentNumberOffset')::integer,0)<>coalesce((club.data->>'linkedPaidBaseline')::integer,0) THEN RAISE EXCEPTION 'As parcelas mudaram. Atualize a ficha antes de salvar' USING ERRCODE='40001';END IF;
  paid:=paid+coalesce((ledger.data->>'paidCount')::integer,0)+coalesce((ledger.data->>'installmentNumberOffset')::integer,0)-coalesce((club.data->>'linkedPaidBaseline')::integer,0);
 END IF;
 paid:=greatest(0,least(12,paid));
 IF NEW.kind='appointment' THEN
  cycle:=(NEW.data->>'botoxClubCycle')::integer;
  IF cycle IS NULL OR cycle<1 OR cycle>12/interval_count OR cycle*interval_count>paid THEN RAISE EXCEPTION 'Este atendimento ser� liberado quando completar as parcelas do plano' USING ERRCODE='22023';END IF;
  IF EXISTS(SELECT 1 FROM patient_chart_entries a WHERE a.person_id=NEW.person_id AND a.kind='appointment' AND NOT a.archived AND a.id<>NEW.id AND a.data->>'botoxClubId'=club.id::text AND (a.data->>'botoxClubCycle')::integer=cycle AND a.data->>'status' NOT IN('cancelled','missed')) THEN RAISE EXCEPTION 'Este atendimento do clube j� foi agendado' USING ERRCODE='40001';END IF;
 ELSE
  SELECT max((a.data->>'botoxClubCycle')::integer) INTO used FROM patient_chart_entries a WHERE a.person_id=NEW.person_id AND a.kind='appointment' AND NOT a.archived AND a.data->>'botoxClubId'=club.id::text AND a.data->>'status' NOT IN('cancelled','missed');
  IF used*interval_count>paid THEN RAISE EXCEPTION 'Preserve as parcelas necess�rias para os atendimentos j� agendados' USING ERRCODE='22023';END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_chart_combo_sessions(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_chart_combo_sessions() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE part jsonb;meta patient_chart_entries%ROWTYPE;procedure relationship_procedures%ROWTYPE;delivered numeric;purchased numeric;references_exist boolean;historical_edit boolean:=false;
BEGIN
 IF NEW.kind NOT IN('combo-session','procedure-detail') THEN RETURN NEW;END IF;
 -- A shared patient lock makes capacity validation and writes indivisible,
 -- including writes from an older application build using the existing RPC.
 PERFORM id FROM people WHERE id=NEW.person_id FOR UPDATE;
 IF TG_OP='UPDATE' AND NEW.kind='combo-session' AND OLD.kind='combo-session' AND NOT OLD.archived AND OLD.data->>'status'='completed' AND NEW.data->>'status'='completed' AND OLD.person_id=NEW.person_id AND OLD.data->>'groupId'=NEW.data->>'groupId' THEN
  historical_edit:=NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.data->'items') fresh WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(OLD.data->'items') previous WHERE previous->>'procedureId'=fresh->>'procedureId' AND (previous->>'quantity')::numeric>=(fresh->>'quantity')::numeric));
 END IF;
 IF NEW.kind='combo-session' THEN
  IF nullif(NEW.data->>'groupId','') IS NULL OR NEW.data->>'status' NOT IN('completed','cancelled') OR NEW.data->>'performedOn' IS NULL OR (NEW.data->>'performedOn')::date>(now() AT TIME ZONE 'America/Sao_Paulo')::date OR jsonb_typeof(NEW.data->'items')<>'array' OR jsonb_array_length(NEW.data->'items') NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'Confira o combo, a data e os itens da sess�o' USING ERRCODE='22023';END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(NEW.data->'items'))<>(SELECT count(DISTINCT value->>'procedureId') FROM jsonb_array_elements(NEW.data->'items')) THEN RAISE EXCEPTION 'Um procedimento s� pode aparecer uma vez por sess�o' USING ERRCODE='22023';END IF;
  FOR part IN SELECT value FROM jsonb_array_elements(NEW.data->'items') LOOP
   IF coalesce((part->>'quantity')::numeric,0)<1 OR (part->>'quantity')::numeric>1000 OR trunc((part->>'quantity')::numeric)<>(part->>'quantity')::numeric THEN RAISE EXCEPTION 'Informe uma quantidade v�lida de sess�es realizadas' USING ERRCODE='22023';END IF;
   SELECT * INTO procedure FROM relationship_procedures WHERE id=(part->>'procedureId')::uuid AND person_id=NEW.person_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'O procedimento da sess�o deve pertencer � mesma paciente' USING ERRCODE='22023';END IF;
   SELECT * INTO meta FROM patient_chart_entries WHERE person_id=NEW.person_id AND kind='procedure-detail' AND data->>'procedureId'=part->>'procedureId' AND data->>'groupId'=NEW.data->>'groupId' ORDER BY archived,created_at DESC LIMIT 1;
   IF NOT FOUND THEN RAISE EXCEPTION 'Todos os procedimentos da sess�o devem pertencer a este combo' USING ERRCODE='22023';END IF;
   IF NEW.archived OR NEW.data->>'status'='cancelled' THEN CONTINUE;END IF;
   IF (meta.archived OR procedure.status='cancelled') AND NOT historical_edit THEN RAISE EXCEPTION 'Este procedimento est� cancelado ou foi removido do combo' USING ERRCODE='22023';END IF;
   purchased:=coalesce((meta.data->>'sessionCount')::numeric,CASE WHEN (meta.data->>'quantity')::numeric>0 AND trunc((meta.data->>'quantity')::numeric)=(meta.data->>'quantity')::numeric THEN (meta.data->>'quantity')::numeric ELSE 1 END);
   SELECT coalesce(sum((i->>'quantity')::numeric),0) INTO delivered FROM patient_chart_entries e CROSS JOIN LATERAL jsonb_array_elements(e.data->'items') i WHERE e.person_id=NEW.person_id AND e.kind='combo-session' AND NOT e.archived AND e.id<>NEW.id AND e.data->>'status'='completed' AND i->>'procedureId'=part->>'procedureId';
   IF delivered+(part->>'quantity')::numeric>purchased THEN RAISE EXCEPTION 'A quantidade realizada ultrapassa o saldo contratado deste procedimento' USING ERRCODE='22023';END IF;
  END LOOP;
 ELSE
  IF NEW.data->>'sessionCount' IS NOT NULL AND ((NEW.data->>'sessionCount')::numeric<1 OR (NEW.data->>'sessionCount')::numeric>1000 OR trunc((NEW.data->>'sessionCount')::numeric)<>(NEW.data->>'sessionCount')::numeric) THEN RAISE EXCEPTION 'O n�mero de sess�es previstas deve ser inteiro entre 1 e 1000' USING ERRCODE='22023';END IF;
  IF TG_OP='UPDATE' AND NEW.data->>'procedureId' IS DISTINCT FROM OLD.data->>'procedureId' THEN RAISE EXCEPTION 'O v�nculo do procedimento deve ser preservado' USING ERRCODE='22023';END IF;
  IF TG_OP='UPDATE' AND NEW.data->>'groupId' IS DISTINCT FROM OLD.data->>'groupId' THEN
   SELECT EXISTS(SELECT 1 FROM patient_chart_entries e CROSS JOIN LATERAL jsonb_array_elements(e.data->'items') i WHERE e.person_id=NEW.person_id AND e.kind='combo-session' AND i->>'procedureId'=OLD.data->>'procedureId') INTO references_exist;
   IF references_exist THEN RAISE EXCEPTION 'Preserve o combo dos procedimentos com sess�es registradas, inclusive canceladas' USING ERRCODE='22023';END IF;
  END IF;
  SELECT coalesce(sum((i->>'quantity')::numeric),0) INTO delivered FROM patient_chart_entries e CROSS JOIN LATERAL jsonb_array_elements(e.data->'items') i WHERE e.person_id=NEW.person_id AND e.kind='combo-session' AND NOT e.archived AND e.data->>'status'='completed' AND i->>'procedureId'=NEW.data->>'procedureId';
  purchased:=coalesce((NEW.data->>'sessionCount')::numeric,CASE WHEN (NEW.data->>'quantity')::numeric>0 AND trunc((NEW.data->>'quantity')::numeric)=(NEW.data->>'quantity')::numeric THEN (NEW.data->>'quantity')::numeric ELSE 1 END);
  IF delivered>purchased OR NEW.archived AND delivered>0 THEN RAISE EXCEPTION 'A quantidade contratada deve preservar todas as sess�es j� realizadas' USING ERRCODE='22023';END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_chart_contract_links(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_chart_contract_links() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE agreement patient_chart_entries%ROWTYPE;
BEGIN
 IF NEW.kind='contract' AND TG_OP='UPDATE' AND OLD.kind='contract' THEN
  IF NEW.archived OR ((NEW.data-ARRAY['notes','status','procedureId','performedOn']) IS DISTINCT FROM (OLD.data-ARRAY['notes','status','procedureId','performedOn']) AND NOT (
  OLD.data ? 'proposalSource' AND NEW.data=(OLD.data-'proposalSource')
  AND NEW.person_id=OLD.person_id AND NEW.version=OLD.version+1
  AND EXISTS (SELECT 1 FROM patient_chart_requests r
   WHERE r.id::text=current_setting('geane.budget_removal_request',true)
   AND r.operation='patient-chart-remove-budget' AND r.person_id=OLD.person_id
   AND r.result->>'id'=OLD.data->'proposalSource'->>'entryId'
   AND (r.result->'contractIds') ? OLD.id::text)
 )) THEN RAISE EXCEPTION 'Preserve a contrata��o e os valores hist�ricos' USING ERRCODE='22023';END IF;
 END IF;
 IF NEW.kind='procedure-detail' AND nullif(NEW.data->>'contractId','') IS NOT NULL OR NEW.kind='appointment' AND nullif(NEW.data->>'contractId','') IS NOT NULL THEN
  SELECT * INTO agreement FROM patient_chart_entries WHERE id=(NEW.data->>'contractId')::uuid AND person_id=NEW.person_id AND kind='contract' AND NOT archived;
  IF NOT FOUND THEN RAISE EXCEPTION 'A contrata��o deve pertencer � mesma paciente' USING ERRCODE='22023';END IF;
  IF NEW.kind='procedure-detail' AND ((NEW.data->>'contractAmount')::numeric<>(agreement.data->>'amount')::numeric OR NEW.data->'pricing' IS DISTINCT FROM agreement.data->'chartData'->'pricing') THEN RAISE EXCEPTION 'O atendimento deve manter o valor e o pre�o contratado' USING ERRCODE='22023';END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_chart_numbered_sessions(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_chart_numbered_sessions() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE group_id text;session_number numeric;capacity numeric;last_number numeric;
BEGIN
 IF NEW.kind NOT IN('combo-session','procedure-detail') OR NEW.archived THEN RETURN NEW;END IF;
 PERFORM id FROM people WHERE id=NEW.person_id FOR UPDATE;
 group_id:=NEW.data->>'groupId';
 IF group_id IS NULL THEN RETURN NEW;END IF;
 IF NEW.kind='combo-session' THEN
  IF NEW.data->>'sessionNumber' IS NULL OR NEW.data->>'status'='cancelled' THEN RETURN NEW;END IF;
  session_number:=(NEW.data->>'sessionNumber')::numeric;
  IF session_number<1 OR session_number>1000 OR trunc(session_number)<>session_number THEN RAISE EXCEPTION 'Informe um n�mero de sess�o entre 1 e 1000' USING ERRCODE='22023';END IF;
  IF EXISTS(SELECT 1 FROM patient_chart_entries e WHERE e.person_id=NEW.person_id AND e.kind='combo-session' AND NOT e.archived AND e.id<>NEW.id AND e.data->>'groupId'=group_id AND e.data->>'status'='completed' AND (e.data->>'sessionNumber')::numeric=session_number) THEN RAISE EXCEPTION 'Esta sess�o j� foi realizada. Atualize o combo para conferir o hist�rico' USING ERRCODE='40001';END IF;
  SELECT max(coalesce((e.data->>'sessionCount')::numeric,CASE WHEN e.data->'protocol'->>'type'='annual-club' THEN 1000 WHEN (e.data->>'quantity')::numeric>0 AND trunc((e.data->>'quantity')::numeric)=(e.data->>'quantity')::numeric THEN (e.data->>'quantity')::numeric ELSE 1 END)) INTO capacity FROM patient_chart_entries e WHERE e.person_id=NEW.person_id AND e.kind='procedure-detail' AND NOT e.archived AND e.data->>'groupId'=group_id;
  IF capacity IS NULL OR session_number>capacity THEN RAISE EXCEPTION 'O n�mero da sess�o ultrapassa a quantidade contratada do combo' USING ERRCODE='22023';END IF;
 ELSE
  SELECT max(coalesce((d->>'sessionCount')::numeric,CASE WHEN d->'protocol'->>'type'='annual-club' THEN 1000 WHEN (d->>'quantity')::numeric>0 AND trunc((d->>'quantity')::numeric)=(d->>'quantity')::numeric THEN (d->>'quantity')::numeric ELSE 1 END)) INTO capacity FROM (SELECT e.data AS d FROM patient_chart_entries e WHERE e.person_id=NEW.person_id AND e.kind='procedure-detail' AND NOT e.archived AND e.id<>NEW.id AND e.data->>'groupId'=group_id UNION ALL SELECT NEW.data) details;
  SELECT max((e.data->>'sessionNumber')::numeric) INTO last_number FROM patient_chart_entries e WHERE e.person_id=NEW.person_id AND e.kind='combo-session' AND NOT e.archived AND e.data->>'groupId'=group_id AND e.data->>'status'='completed';
  IF last_number>capacity THEN RAISE EXCEPTION 'A quantidade contratada deve preservar os n�meros das sess�es j� realizadas' USING ERRCODE='22023';END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_chart_proposal_links(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_chart_proposal_links() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE item jsonb;old_item jsonb;agreement patient_chart_entries%ROWTYPE;proposal patient_chart_entries%ROWTYPE;linking boolean:=false;locked boolean:=false;expected_pricing jsonb;actual_pricing jsonb;
BEGIN
 linking:=coalesce(current_setting('geane.proposal_contract',true),'')<>'';
 IF NEW.kind='contract' AND NEW.data ? 'proposalSource' AND TG_OP='INSERT' THEN
  IF current_setting('geane.proposal_contract',true) IS DISTINCT FROM NEW.id::text THEN RAISE EXCEPTION 'Contrate o item pelo or�amento para preservar o v�nculo' USING ERRCODE='22023';END IF;
  SELECT * INTO proposal FROM patient_chart_entries WHERE id=(NEW.data->'proposalSource'->>'entryId')::uuid AND person_id=NEW.person_id AND NOT archived;
  IF NOT FOUND OR NOT(proposal.kind='budget' OR proposal.kind='planning' AND proposal.data->>'mode'='procedure-plan') OR proposal.data->>'status'='cancelled' THEN RAISE EXCEPTION 'Or�amento n�o dispon�vel para contrata��o' USING ERRCODE='22023';END IF;
  IF NEW.data ? 'proposalItems' THEN
   IF jsonb_typeof(NEW.data->'proposalItems') IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.data->'proposalItems') NOT BETWEEN 2 AND 40
    OR jsonb_array_length(NEW.data->'proposalItems')<>(SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(NEW.data->'proposalItems'))
    OR NEW.data->'terms'->>'type' IS DISTINCT FROM 'package'
    OR NEW.data->'proposalSource'->>'itemId' IS DISTINCT FROM NEW.data->'proposalItems'->0->>'id' THEN
    RAISE EXCEPTION 'Seleção de procedimentos inválida' USING ERRCODE='22023'; END IF;
   IF (SELECT jsonb_agg(value-ARRAY['quotedAmount','procedureKey','catalogId'] ORDER BY ord) FROM jsonb_array_elements(NEW.data->'proposalItems') WITH ORDINALITY x(value,ord))
     IS DISTINCT FROM NEW.data->'terms'->'items' THEN RAISE EXCEPTION 'Os itens contratados devem corresponder ao orçamento' USING ERRCODE='22023'; END IF;
   FOR old_item IN SELECT value FROM jsonb_array_elements(NEW.data->'proposalItems') LOOP
    SELECT value INTO item FROM jsonb_array_elements(proposal.data->'items') WHERE value->>'id'=old_item->>'id';
    IF item IS NULL OR item ? 'contractId' OR item ? 'procedureId' OR item->>'status' IN('performed','completed','cancelled')
     OR coalesce(item->>'catalogType',item->'pricing'->>'catalogType')='annual-club'
     OR old_item->>'name' IS DISTINCT FROM item->>'name'
     OR old_item->>'procedureKey' IS DISTINCT FROM item->>'procedureKey'
     OR (old_item->>'quantity')::numeric IS DISTINCT FROM (item->>'quantity')::numeric*coalesce((item->'pricing'->>'sessions')::numeric,1)
     OR (old_item->>'quotedAmount')::numeric IS DISTINCT FROM proposal_quote_amount(proposal.data,item->>'id') THEN
      RAISE EXCEPTION 'Um item mudou ou já foi contratado' USING ERRCODE='40001'; END IF;
   END LOOP;
   IF (SELECT sum((value->>'quotedAmount')::numeric) FROM jsonb_array_elements(NEW.data->'proposalItems')) IS DISTINCT FROM (NEW.data->>'amount')::numeric THEN
    RAISE EXCEPTION 'O valor deve corresponder à soma dos itens selecionados' USING ERRCODE='22023'; END IF;
  ELSE
  SELECT value INTO item FROM jsonb_array_elements(proposal.data->'items') WHERE value->>'id'=NEW.data->'proposalSource'->>'itemId';
  IF item IS NULL OR item ? 'contractId' OR item ? 'procedureId' OR item->>'status' IN('performed','completed','cancelled') OR item->>'procedureKey'<>NEW.data->>'procedureKey' OR (NEW.data->'proposalSource'->>'quotedAmount')::numeric IS DISTINCT FROM proposal_quote_amount(proposal.data,item->>'id') THEN RAISE EXCEPTION 'O item do or�amento mudou ou j� foi contratado' USING ERRCODE='40001';END IF;
  IF coalesce((NEW.data->'chartData'->>'quantity')::numeric,1) IS DISTINCT FROM (item->>'quantity')::numeric THEN RAISE EXCEPTION 'Preserve a quantidade do item contratado' USING ERRCODE='22023';END IF;
  IF item ? 'pricing' AND item->'pricing'<>'null'::jsonb THEN
   expected_pricing:=item->'pricing';actual_pricing:=NEW.data->'chartData'->'pricing';
   IF actual_pricing->'catalogType' IS DISTINCT FROM coalesce(item->'catalogType',expected_pricing->'catalogType') OR actual_pricing->'clubKind' IS DISTINCT FROM coalesce(item->'clubKind',expected_pricing->'clubKind') OR actual_pricing->>'procedureKey' IS DISTINCT FROM item->>'procedureKey' THEN RAISE EXCEPTION 'Preserve a oferta original do or�amento' USING ERRCODE='22023';END IF;
   IF actual_pricing IS NULL OR actual_pricing->'catalogId' IS DISTINCT FROM expected_pricing->'catalogId' OR actual_pricing->'name' IS DISTINCT FROM expected_pricing->'name' OR actual_pricing->'source' IS DISTINCT FROM expected_pricing->'source' OR actual_pricing->'isCombo' IS DISTINCT FROM expected_pricing->'isCombo' OR actual_pricing->'quotedAt' IS DISTINCT FROM expected_pricing->'quotedAt' OR (actual_pricing->>'listPrice')::numeric IS DISTINCT FROM round((expected_pricing->>'listPrice')::numeric*(item->>'quantity')::numeric,2) OR (actual_pricing->>'sessions')::numeric IS DISTINCT FROM (expected_pricing->>'sessions')::numeric*(item->>'quantity')::numeric THEN RAISE EXCEPTION 'Preserve o cat�logo e as sess�es do or�amento. O valor combinado pode ser negociado' USING ERRCODE='22023';END IF;
  END IF;
 END IF;
  END IF;
 IF NOT(NEW.kind='budget' OR NEW.kind='planning' AND NEW.data->>'mode'='procedure-plan' OR TG_OP='UPDATE' AND (OLD.kind='budget' OR OLD.kind='planning' AND OLD.data->>'mode'='procedure-plan')) THEN RETURN NEW;END IF;

 IF TG_OP='UPDATE' AND coalesce(current_setting('geane.contract_removal_request',true),'')<>'' AND
   NEW.kind=OLD.kind AND NEW.person_id=OLD.person_id AND NEW.archived=OLD.archived AND NEW.version=OLD.version+1 AND
   EXISTS (SELECT 1 FROM patient_chart_requests r WHERE r.id::text=current_setting('geane.contract_removal_request',true)
    AND r.operation='patient-chart-remove-contract' AND r.person_id=OLD.person_id AND
    NEW.data=contract_removed_quote_data(OLD.data,r.result->>'id')) THEN
  RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' THEN
  locked:=EXISTS(SELECT 1 FROM jsonb_array_elements(OLD.data->'items') i WHERE i ? 'contractId' OR i ? 'procedureId' OR i->>'status' IN('performed','completed'));
  IF OLD.data->>'mode' IN('proposal','procedure-plan') AND NEW.data->>'mode' IS DISTINCT FROM OLD.data->>'mode' THEN RAISE EXCEPTION 'Preserve o tipo deste or�amento' USING ERRCODE='22023';END IF;
  FOR old_item IN SELECT value FROM jsonb_array_elements(coalesce(OLD.data->'items','[]')) WHERE value ? 'contractId' OR value ? 'procedureId' LOOP
   SELECT value INTO item FROM jsonb_array_elements(coalesce(NEW.data->'items','[]')) WHERE value->>'id'=old_item->>'id';
   IF item IS NULL OR item->'contractId' IS DISTINCT FROM old_item->'contractId' OR item->'procedureId' IS DISTINCT FROM old_item->'procedureId' THEN RAISE EXCEPTION 'Preserve os itens e v�nculos j� contratados ou realizados' USING ERRCODE='22023';END IF;
  END LOOP;
  IF NEW.archived AND EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(OLD.data->'items','[]')) i WHERE i ? 'contractId') THEN RAISE EXCEPTION 'Preserve o or�amento com contrata��es para manter o hist�rico' USING ERRCODE='22023';END IF;
  IF locked AND ((SELECT jsonb_agg(value-ARRAY['contractId','notes','scheduledOn'] ORDER BY ord) FROM jsonb_array_elements(NEW.data->'items') WITH ORDINALITY rows(value,ord)) IS DISTINCT FROM (SELECT jsonb_agg(value-ARRAY['contractId','notes','scheduledOn'] ORDER BY ord) FROM jsonb_array_elements(OLD.data->'items') WITH ORDINALITY rows(value,ord)) OR
    coalesce(NEW.data->>'discountType',CASE WHEN NEW.data ? 'discount' THEN 'amount' ELSE 'percent' END) IS DISTINCT FROM coalesce(OLD.data->>'discountType',CASE WHEN OLD.data ? 'discount' THEN 'amount' ELSE 'percent' END) OR
    coalesce((NEW.data->>'discountValue')::numeric,(NEW.data->>'discount')::numeric,0) IS DISTINCT FROM coalesce((OLD.data->>'discountValue')::numeric,(OLD.data->>'discount')::numeric,0) OR coalesce(NEW.data->>'paymentMethod','') IS DISTINCT FROM coalesce(OLD.data->>'paymentMethod','') OR coalesce((NEW.data->>'installments')::integer,1) IS DISTINCT FROM coalesce((OLD.data->>'installments')::integer,1) OR coalesce((NEW.data->>'downPayment')::numeric,0) IS DISTINCT FROM coalesce((OLD.data->>'downPayment')::numeric,0)) THEN RAISE EXCEPTION 'Os valores deste or�amento j� foram contratados. Crie outro or�amento para novos itens' USING ERRCODE='22023';END IF;
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(coalesce(NEW.data->'items','[]')) LOOP
  old_item:=NULL;IF TG_OP='UPDATE' THEN SELECT value INTO old_item FROM jsonb_array_elements(coalesce(OLD.data->'items','[]')) WHERE value->>'id'=item->>'id';END IF;
  IF item->'contractId' IS DISTINCT FROM old_item->'contractId' AND item ? 'contractId' THEN
   IF NOT linking OR item->>'contractId' IS DISTINCT FROM current_setting('geane.proposal_contract',true) THEN RAISE EXCEPTION 'Use Contratar para vincular este item' USING ERRCODE='22023';END IF;
   SELECT * INTO agreement FROM patient_chart_entries WHERE id=(item->>'contractId')::uuid AND person_id=NEW.person_id AND kind='contract' AND NOT archived;
   IF NOT FOUND OR agreement.data->'proposalSource'->>'entryId'<>NEW.id::text OR (agreement.data->'proposalSource'->>'itemId'<>item->>'id' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(agreement.data->'proposalItems','[]')) t WHERE t->>'id'=item->>'id')) THEN RAISE EXCEPTION 'A contrata��o deve pertencer a este item e paciente' USING ERRCODE='22023';END IF;
  END IF;
  IF item ? 'procedureId' AND item->'procedureId' IS DISTINCT FROM old_item->'procedureId' AND NEW.data->>'mode'='proposal' THEN RAISE EXCEPTION 'Registre a realiza��o pela contrata��o para preservar os recebimentos' USING ERRCODE='22023';END IF;
 END LOOP;
 RETURN NEW;
END $$;


--
-- Name: guard_chart_session_chronology(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_chart_session_chronology() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE part jsonb;metadata patient_chart_entries%ROWTYPE;actual_on date;unchanged_history boolean:=false;preserved_item boolean:=false;
BEGIN
 IF NEW.kind<>'combo-session' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.kind='combo-session' AND OLD.data->>'sessionNumber'='1' AND NEW.data->>'sessionNumber' IS DISTINCT FROM '1' AND EXISTS(SELECT 1 FROM patient_chart_entries m CROSS JOIN LATERAL jsonb_array_elements(OLD.data->'items') i WHERE m.person_id=NEW.person_id AND m.kind='procedure-detail' AND m.data->>'procedureId'=i->>'procedureId' AND nullif(m.data->>'contractId','') IS NOT NULL) THEN RAISE EXCEPTION 'Preserve o n�mero da primeira sess�o contratada' USING ERRCODE='22023';END IF;
 END IF;
 IF NEW.archived OR NEW.data->>'status'<>'completed' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN unchanged_history:=OLD.kind='combo-session' AND OLD.data->>'status'='completed' AND OLD.data->>'performedOn'=NEW.data->>'performedOn';END IF;
 FOR part IN SELECT value FROM jsonb_array_elements(NEW.data->'items') LOOP
  preserved_item:=false;
  IF unchanged_history THEN SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(OLD.data->'items') i WHERE i->>'procedureId'=part->>'procedureId' AND (i->>'quantity')::numeric>=(part->>'quantity')::numeric) INTO preserved_item;END IF;
  SELECT * INTO metadata FROM patient_chart_entries WHERE person_id=NEW.person_id AND kind='procedure-detail' AND NOT archived AND data->>'procedureId'=part->>'procedureId' AND data->>'groupId'=NEW.data->>'groupId';
  IF metadata.id IS NULL THEN CONTINUE;END IF; -- The existing capacity/link guard rejects invalid UUIDs.
  IF NOT preserved_item AND nullif(metadata.data->'protocol'->>'startOn','') IS NOT NULL AND (NEW.data->>'performedOn')::date<(metadata.data->'protocol'->>'startOn')::date THEN RAISE EXCEPTION 'A data da sess�o deve ser a partir do in�cio do protocolo contratado' USING ERRCODE='22023';END IF;
  IF NOT preserved_item AND NEW.data->>'sessionNumber'='1' AND nullif(metadata.data->>'contractId','') IS NOT NULL THEN
   SELECT performed_on INTO actual_on FROM relationship_procedures WHERE id=(part->>'procedureId')::uuid AND person_id=NEW.person_id;
   IF actual_on IS DISTINCT FROM (NEW.data->>'performedOn')::date THEN RAISE EXCEPTION 'Para corrigir a data da primeira sess�o, edite o primeiro atendimento da contrata��o' USING ERRCODE='22023';END IF;
  END IF;
 END LOOP;
 RETURN NEW;
END $$;


--
-- Name: guard_finance_installment_context(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_finance_installment_context() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE p uuid;target uuid;context_type text;context_id text;entry patient_chart_entries%ROWTYPE;
BEGIN
 IF NEW.kind<>'installment' OR current_setting('geane.finance_correction',true)='on' THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' AND NEW.data IS NOT DISTINCT FROM OLD.data AND NOT(OLD.archived AND NOT NEW.archived) THEN RETURN NEW;END IF;
 p:=(NEW.data->>'personId')::uuid;
 IF p IS NULL OR NOT EXISTS(SELECT 1 FROM people WHERE id=p AND to_jsonb(people)->>'merged_into' IS NULL) THEN RAISE EXCEPTION 'Escolha a ficha atual da paciente para este parcelamento' USING ERRCODE='22023';END IF;
 IF NEW.data->'context' IS NULL AND coalesce(NEW.data->>'chartContractId',NEW.data->>'chartProcedureId') IS NOT NULL THEN NEW.data:=NEW.data||jsonb_build_object('context',jsonb_build_object('type',CASE WHEN NEW.data->>'chartContractId' IS NOT NULL THEN 'contract' ELSE 'procedure' END,'id',coalesce(NEW.data->>'chartContractId',NEW.data->>'chartProcedureId')));END IF;
 context_type:=NEW.data->'context'->>'type';context_id:=NEW.data->'context'->>'id';
 IF context_type NOT IN('procedure','contract','club','campaign','catalog','protocol') OR context_type IS NULL OR context_id IS NULL THEN RAISE EXCEPTION 'Vincule o parcelamento a uma oferta da paciente' USING ERRCODE='22023';END IF;
 IF context_type='catalog' THEN
  IF NOT EXISTS(SELECT 1 FROM clinic_catalog WHERE id=context_id) THEN RAISE EXCEPTION 'Escolha um item existente no cat�logo compartilhado' USING ERRCODE='22023';END IF;
 ELSE
  target:=context_id::uuid;
  IF context_type='procedure' THEN
   IF NOT EXISTS(SELECT 1 FROM relationship_procedures WHERE id=target AND person_id=p) THEN RAISE EXCEPTION 'O procedimento deve pertencer a esta paciente' USING ERRCODE='22023';END IF;
  ELSIF context_type='campaign' THEN
   IF NOT EXISTS(SELECT 1 FROM campaign_recipients WHERE id=target AND person_id=p) THEN RAISE EXCEPTION 'Escolha a participa��o real desta paciente na campanha' USING ERRCODE='22023';END IF;
  ELSE
   SELECT * INTO entry FROM patient_chart_entries WHERE id=target AND person_id=p;
   IF NOT FOUND OR context_type='contract' AND entry.kind<>'contract' OR context_type='protocol' AND NOT coalesce(entry.kind='planning' AND entry.data->>'mode'='custom-protocol',false) OR context_type='club' AND NOT coalesce(entry.kind='planning' AND entry.data->>'mode'='botox-club' OR entry.kind='contract' AND entry.data->'chartData'->'protocol'->>'type'='annual-club' OR entry.kind='procedure-detail' AND entry.data->'protocol'->>'type'='annual-club',false) THEN RAISE EXCEPTION 'A oferta deve existir na ficha desta paciente' USING ERRCODE='22023';END IF;
   IF context_type='protocol' AND entry.data->>'installmentId' IS NOT NULL AND entry.data->>'installmentId'<>NEW.id::text THEN RAISE EXCEPTION 'Este protocolo pertence a outro parcelamento' USING ERRCODE='22023';END IF;
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND OLD.data->'context'=NEW.data->'context' AND OLD.data->'contextSnapshot' IS NOT NULL AND OLD.data->'contextSnapshot' IS DISTINCT FROM NEW.data->'contextSnapshot' THEN RAISE EXCEPTION 'Preserve as condi��es da oferta j� contratada' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $$;


--
-- Name: guard_finance_installment_offer_owner(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_finance_installment_offer_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE new_key text;old_key text;source patient_chart_entries%ROWTYPE;
BEGIN
 IF NEW.kind<>'installment' THEN RETURN NEW;END IF;
 IF NEW.archived THEN
  IF TG_OP='UPDATE' AND OLD.data ? 'financeOfferKey' THEN NEW.data:=NEW.data||jsonb_build_object('financeOfferKey',OLD.data->>'financeOfferKey');ELSE NEW.data:=NEW.data-'financeOfferKey';END IF;RETURN NEW;
 END IF;
 IF NEW.data->'context'->>'type'='club' AND (TG_OP='INSERT' OR OLD.archived OR OLD.data->>'personId' IS DISTINCT FROM NEW.data->>'personId' OR OLD.data->'context' IS DISTINCT FROM NEW.data->'context') THEN
  SELECT * INTO source FROM patient_chart_entries WHERE id::text=NEW.data->'context'->>'id' AND person_id::text=NEW.data->>'personId';
  IF source.kind='planning' AND source.data->>'mode'='botox-club' AND (source.data->>'installmentId' IS NULL OR source.data->>'installmentId' IS DISTINCT FROM NEW.id::text) THEN RAISE EXCEPTION 'Vincule o parcelamento correto na configura��o do Clube do Botox' USING ERRCODE='22023';END IF;
 END IF;
 new_key:=finance_installment_offer_key(NEW.data);
 IF TG_OP='UPDATE' THEN
  old_key:=finance_installment_offer_key(OLD.data);
  IF NOT OLD.archived AND new_key IS NOT DISTINCT FROM old_key THEN
   IF OLD.data ? 'financeOfferKey' THEN NEW.data:=NEW.data||jsonb_build_object('financeOfferKey',OLD.data->>'financeOfferKey');ELSE NEW.data:=NEW.data-'financeOfferKey';END IF;RETURN NEW;
  END IF;
 END IF;
 NEW.data:=NEW.data-'financeOfferKey';
 IF new_key IS NULL THEN RETURN NEW;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-offer:'||new_key,0));
 IF EXISTS(SELECT 1 FROM finance_items f WHERE f.kind='installment' AND NOT f.archived AND f.id<>NEW.id AND finance_installment_offer_key(f.data)=new_key) THEN RAISE EXCEPTION 'Esta oferta j� possui um parcelamento ativo. Use Reorganizar saldo no parcelamento existente' USING ERRCODE='22023';END IF;
 NEW.data:=NEW.data||jsonb_build_object('financeOfferKey',new_key);RETURN NEW;
END $$;


--
-- Name: guard_finance_protocol_owner(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_finance_protocol_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
BEGIN
 IF OLD.kind='planning' AND OLD.data->>'mode'='custom-protocol' AND EXISTS(SELECT 1 FROM finance_items WHERE kind='installment' AND NOT archived AND data->'context'->>'type'='protocol' AND data->'context'->>'id'=OLD.id::text) THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Preserve o protocolo vinculado ao parcelamento' USING ERRCODE='22023';END IF;
  IF NEW.person_id<>OLD.person_id OR NEW.kind<>'planning' OR NEW.data->>'mode' IS DISTINCT FROM 'custom-protocol' OR NEW.archived OR NEW.data->>'installmentId' IS DISTINCT FROM OLD.data->>'installmentId' THEN RAISE EXCEPTION 'Preserve a paciente e o v�nculo do protocolo com o parcelamento' USING ERRCODE='22023';END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;


--
-- Name: guard_patient_alias_write(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.guard_patient_alias_write() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE person uuid;target uuid;
BEGIN
 person:=CASE WHEN TG_TABLE_NAME='finance_items' THEN nullif(to_jsonb(NEW)->'data'->>'personId','')::uuid ELSE nullif(to_jsonb(NEW)->>'person_id','')::uuid END;
 IF person IS NOT NULL THEN SELECT merged_into INTO target FROM people WHERE id=person;IF target IS NOT NULL THEN RAISE EXCEPTION 'Paciente unificado. Atualize a ficha antes de salvar' USING ERRCODE='40001';END IF;END IF;
 IF TG_TABLE_NAME='campaign_recipients' AND to_jsonb(NEW)->>'merged_into' IS NOT NULL AND to_jsonb(OLD)->>'merged_into' IS NOT NULL THEN RAISE EXCEPTION 'Participa��o unificada. Atualize a campanha' USING ERRCODE='40001';END IF;
 RETURN NEW;
END $$;


--
-- Name: identity_name(text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.identity_name(v text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$ SELECT trim(regexp_replace(lower(translate(coalesce(v,''),'���ǎ���Ƅ���ӂ������ء������噢�����ꚣ�����','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc')),'[^a-z0-9]+',' ','g')) $$;


--
-- Name: identity_phone(text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.identity_phone(v text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$ DECLARE p text:=regexp_replace(coalesce(v,''),'[^0-9]','','g');BEGIN IF length(p) IN(10,11) THEN p:='55'||p;END IF;IF length(p)=13 AND left(p,2)='55' AND substr(p,5,1)='9' THEN p:=left(p,4)||substr(p,6);END IF;RETURN p;END $$;


--
-- Name: link_person(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.link_person() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE n text:=geane_sheet.identity_name(NEW.cells->>1);p text:=geane_sheet.identity_phone(NEW.cells->>2);target uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(n,0));
 IF n<>'' AND p<>'' THEN SELECT geane_sheet.patient_canonical_id(id) INTO target FROM geane_sheet.people WHERE identity_name=n AND identity_phone=p ORDER BY created_at LIMIT 1;END IF;
 IF target IS NULL THEN target:=NEW.id;INSERT INTO geane_sheet.people(id,identity_name,identity_phone,primary_record_id,action_record_id,pipeline_stage) VALUES(target,n,p,NEW.id,CASE WHEN trim(NEW.next_action)<>'' THEN NEW.id ELSE NULL END,NEW.cells->>0);
 ELSE UPDATE geane_sheet.people SET version=version+1,updated_at=now() WHERE id=target;END IF;
 NEW.person_id:=target;RETURN NEW;
END $$;


--
-- Name: lock_finance_patient_owner(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.lock_finance_patient_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE linked_patient_id uuid:=nullif(NEW.data->>'personId','')::uuid;
BEGIN
 IF linked_patient_id IS NOT NULL THEN
  PERFORM 1 FROM people WHERE id=linked_patient_id FOR KEY SHARE;
  IF NOT FOUND THEN
   RAISE EXCEPTION 'A paciente vinculada foi excluída. Atualize o Financeiro.' USING ERRCODE='40001';
  END IF;
 END IF;
 RETURN NEW;
END $$;


--
-- Name: merge_patients(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.merge_patients(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE rid uuid:=(b->>'requestId')::uuid;canonical uuid:=(b->>'canonicalId')::uuid;aliases uuid[];ids uuid[];primary_id uuid;source_id uuid;tablename text;before_value jsonb;after_value jsonb;fp text;prior patient_merges%ROWTYPE;source_member campaign_recipients%ROWTYPE;target_member campaign_recipients%ROWTYPE;target_profile relationship_profiles%ROWTYPE;source_profile relationship_profiles%ROWTYPE;member_count integer;result jsonb;changed jsonb:='{}';n integer;key text;canonical_row jsonb;alias_row jsonb;
BEGIN
 SELECT array_agg(DISTINCT value::uuid ORDER BY value::uuid) INTO aliases FROM jsonb_array_elements_text(b->'aliasIds');
 IF rid IS NULL OR canonical IS NULL OR coalesce(cardinality(aliases),0)<1 OR cardinality(aliases)>100 OR canonical=ANY(aliases) OR length(coalesce(b->>'reason',''))<10 OR geane_sheet.patient_merge_phone(b->>'approvedPhone') IS NULL THEN RAISE EXCEPTION 'Plano de unifica��o inv�lido' USING ERRCODE='22023';END IF;
 ids:=array_prepend(canonical,aliases);fp:=md5((b-'requestId')::text);
 PERFORM pg_advisory_xact_lock(hashtext('patient-merge-'||rid));SELECT * INTO prior FROM patient_merges WHERE id=rid;
 IF FOUND THEN IF prior.fingerprint<>fp THEN RAISE EXCEPTION 'Identificador de unifica��o j� utilizado' USING ERRCODE='22023';END IF;RETURN prior.result||jsonb_build_object('replayed',true);END IF;
 -- Short global write exclusion prevents new cross-module references racing the audit.
 LOCK TABLE people,records,relationship_profiles,relationship_procedures,relationship_quotes,relationship_cadences,relationship_tasks,relationship_appointments,patient_chart_entries,campaign_recipients,finance_items,events,conversations,workflow_events,relationship_events,relationship_requests,patient_chart_requests,campaign_events IN SHARE ROW EXCLUSIVE MODE;
 IF (SELECT count(*) FROM people WHERE id=ANY(ids) AND merged_into IS NULL)<>cardinality(ids) THEN RAISE EXCEPTION 'Identidades mudaram. Refa�a a auditoria' USING ERRCODE='40001';END IF;
 before_value:=patient_merge_snapshot(ids);
 IF md5(before_value::text) IS DISTINCT FROM b->>'expectedStateHash' THEN RAISE EXCEPTION 'Dados mudaram desde a auditoria. Refa�a o plano' USING ERRCODE='40001';END IF;
 SELECT primary_record_id,to_jsonb(p) INTO primary_id,canonical_row FROM people p WHERE id=canonical;
 IF primary_id IS NULL OR NOT EXISTS(SELECT 1 FROM records WHERE id=primary_id AND person_id=canonical AND NOT archived AND merged_into IS NULL) THEN RAISE EXCEPTION 'Ficha principal precisa de revis�o' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM people p LEFT JOIN records r ON r.id=p.primary_record_id WHERE p.id=ANY(ids) AND patient_merge_phone(r.cells->>2) IS DISTINCT FROM patient_merge_phone(b->>'approvedPhone')) THEN RAISE EXCEPTION 'Telefones atuais n�o s�o os mesmos' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM records WHERE person_id=ANY(ids) AND NOT archived AND merged_into IS NULL AND patient_merge_phone(cells->>2) IS DISTINCT FROM patient_merge_phone(b->>'approvedPhone')) THEN RAISE EXCEPTION 'H� outro telefone operacional. Revis�o necess�ria' USING ERRCODE='22023';END IF;
 IF (SELECT count(DISTINCT regexp_replace(data->>'cpf','[^0-9]','','g')) FROM patient_chart_entries WHERE person_id=ANY(ids) AND kind='identity' AND NOT archived AND coalesce(data->>'cpf','')<>'')>1 OR (SELECT count(DISTINCT data->>'birthDate') FROM patient_chart_entries WHERE person_id=ANY(ids) AND kind='identity' AND NOT archived AND coalesce(data->>'birthDate','')<>'')>1 THEN RAISE EXCEPTION 'CPF ou nascimento conflitante. N�o unificar' USING ERRCODE='22023';END IF;
 IF (SELECT count(*) FROM patient_chart_entries WHERE person_id=ANY(ids) AND kind='identity' AND NOT archived)>1 OR (SELECT count(*) FROM patient_chart_entries WHERE person_id=ANY(ids) AND kind='planning' AND data->>'mode'='botox-club' AND data->>'status' IS DISTINCT FROM 'cancelled' AND NOT archived)>1 OR EXISTS(SELECT data->>'procedureId' FROM patient_chart_entries WHERE person_id=ANY(ids) AND kind='procedure-detail' AND NOT archived GROUP BY data->>'procedureId' HAVING count(*)>1) THEN RAISE EXCEPTION 'Se��es cl�nicas concorrentes precisam de revis�o' USING ERRCODE='22023';END IF;
 -- Never choose a conflicting pause, owner, sale result or appointment implicitly.
 FOREACH source_id IN ARRAY aliases LOOP
  SELECT to_jsonb(p) INTO alias_row FROM people p WHERE id=source_id;
  FOREACH key IN ARRAY ARRAY['owner_id','patient_pause','decision_type','contact_review','commercial_result','appointment_state','action_record_id'] LOOP
   IF coalesce(alias_row->key,'null')<>'null'::jsonb AND alias_row->key IS DISTINCT FROM canonical_row->key THEN RAISE EXCEPTION 'Prefer�ncia ou a��o conflitante: %',key USING ERRCODE='22023';END IF;
  END LOOP;
 END LOOP;
 SELECT * INTO target_profile FROM relationship_profiles WHERE person_id=canonical;
 FOREACH source_id IN ARRAY aliases LOOP
  SELECT * INTO source_profile FROM relationship_profiles WHERE person_id=source_id;
  IF FOUND THEN
   IF target_profile.id IS NULL THEN INSERT INTO relationship_profiles SELECT (jsonb_populate_record(NULL::relationship_profiles,to_jsonb(source_profile)||jsonb_build_object('id',canonical,'person_id',canonical,'version',source_profile.version+1,'updated_at',now()))).* RETURNING * INTO target_profile;
   ELSIF (to_jsonb(source_profile)-ARRAY['id','person_id','version','created_at','updated_at']) IS DISTINCT FROM (to_jsonb(target_profile)-ARRAY['id','person_id','version','created_at','updated_at']) THEN RAISE EXCEPTION 'Perfis de relacionamento conflitantes. Revis�o necess�ria' USING ERRCODE='22023';
   END IF;
  END IF;
 END LOOP;
 -- A colliding campaign member remains a historical tombstone with all drafts.
 FOR source_member IN SELECT * FROM campaign_recipients WHERE person_id=ANY(aliases) ORDER BY campaign_id,id LOOP
  SELECT * INTO target_member FROM campaign_recipients WHERE person_id=canonical AND campaign_id=source_member.campaign_id;
  IF NOT FOUND THEN UPDATE campaign_recipients SET person_id=canonical,version=version+1,updated_at=now() WHERE id=source_member.id;
  ELSE
   IF (to_jsonb(source_member)-ARRAY['id','person_id','version','created_at','updated_at','interests','evidence','source','removed','merged_into']) IS DISTINCT FROM (to_jsonb(target_member)-ARRAY['id','person_id','version','created_at','updated_at','interests','evidence','source','removed','merged_into']) THEN RAISE EXCEPTION 'Mensagens ou fases de campanha conflitantes. Revis�o necess�ria' USING ERRCODE='22023';END IF;
   UPDATE campaign_recipients SET removed=removed OR source_member.removed,interests=(SELECT coalesce(jsonb_agg(v ORDER BY v),'[]') FROM(SELECT DISTINCT value v FROM jsonb_array_elements(interests||source_member.interests))u),evidence=(SELECT coalesce(jsonb_agg(v ORDER BY v),'[]') FROM(SELECT DISTINCT value v FROM jsonb_array_elements(evidence||source_member.evidence))u),version=version+1,updated_at=now() WHERE id=target_member.id;
   UPDATE campaign_recipients SET removed=true,merged_into=target_member.id,version=version+1,updated_at=now() WHERE id=source_member.id;
  END IF;
 END LOOP;
 FOREACH tablename IN ARRAY ARRAY['relationship_procedures','relationship_quotes','relationship_cadences','relationship_tasks'] LOOP
  EXECUTE format('UPDATE %I SET person_id=$1,version=version+1,updated_at=now() WHERE person_id=ANY($2)',tablename) USING canonical,aliases;GET DIAGNOSTICS n=ROW_COUNT;changed:=changed||jsonb_build_object(tablename,n);
 END LOOP;
 UPDATE relationship_appointments SET person_id=canonical,updated_at=now() WHERE person_id=ANY(aliases);GET DIAGNOSTICS n=ROW_COUNT;changed:=changed||jsonb_build_object('relationship_appointments',n);

 UPDATE finance_items SET data=jsonb_set(data,'{personId}',to_jsonb(canonical::text)),version=version+1,updated_at=now() WHERE data->>'personId'=ANY(aliases::text[]);GET DIAGNOSTICS n=ROW_COUNT;changed:=changed||jsonb_build_object('finance_items',n);
 n:=0;FOR source_id IN SELECT id FROM patient_chart_entries WHERE person_id=ANY(aliases) ORDER BY CASE kind WHEN 'planning' THEN 0 WHEN 'procedure-detail' THEN 1 WHEN 'identity' THEN 2 WHEN 'combo-session' THEN 4 WHEN 'appointment' THEN 5 ELSE 3 END,created_at,id LOOP
  UPDATE patient_chart_entries SET person_id=canonical,version=version+1,updated_at=now() WHERE id=source_id;n:=n+1;
 END LOOP;changed:=changed||jsonb_build_object('patient_chart_entries',n);
 UPDATE records SET person_id=canonical,merged_into=coalesce(merged_into,primary_id),version=version+1,updated_at=now() WHERE person_id=ANY(aliases);GET DIAGNOSTICS n=ROW_COUNT;changed:=changed||jsonb_build_object('records',n);
 UPDATE people SET merged_into=canonical,version=version+1,updated_at=now() WHERE id=ANY(aliases);
 UPDATE people SET version=version+1,updated_at=now() WHERE id=canonical;
 after_value:=patient_merge_snapshot(ids);result:=jsonb_build_object('canonicalId',canonical,'aliasIds',to_jsonb(aliases),'changed',changed,'historyRewritten',false,'sourceCellsPreserved',true,'peopleDeleted',0);
 INSERT INTO patient_merges(id,canonical_id,alias_ids,fingerprint,approved_phone,reason,actor_name,before_state,after_state,result) VALUES(rid,canonical,aliases,fp,patient_merge_phone(b->>'approvedPhone'),b->>'reason',coalesce(b->>'actorName','Willian'),before_value,after_value,result);
 RETURN result;
END $_$;


--
-- Name: patient_canonical_id(uuid); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.patient_canonical_id(person uuid) RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE current_id uuid:=person;next_id uuid;visited uuid[]:='{}';
BEGIN
 IF person IS NULL THEN RETURN NULL;END IF;
 LOOP
  IF current_id=ANY(visited) THEN RAISE EXCEPTION 'Ciclo de identidade';END IF;visited:=array_append(visited,current_id);
  SELECT merged_into INTO next_id FROM people WHERE id=current_id;IF NOT FOUND THEN RETURN NULL;END IF;
  IF next_id IS NULL THEN RETURN current_id;END IF;current_id:=next_id;
 END LOOP;
END $$;


--
-- Name: patient_merge_phone(text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.patient_merge_phone(value text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE digits text:=regexp_replace(coalesce(value,''),'[^0-9]','','g');area text;subscriber text;
BEGIN
 IF left(digits,4)='0055' THEN digits:=substr(digits,3);END IF;
 IF length(digits) IN(12,13) AND left(digits,2)='55' THEN digits:=substr(digits,3);END IF;
 area:=left(digits,2);subscriber:=substr(digits,3);
 IF length(digits) NOT IN(10,11) OR NOT(area=ANY(string_to_array('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99',' '))) OR subscriber ~ '^([0-9])\1+$' THEN RETURN NULL;END IF;
 IF length(subscriber)=9 THEN IF left(subscriber,1)<>'9' THEN RETURN NULL;END IF;
 ELSIF subscriber ~ '^[6-9]' THEN subscriber:='9'||subscriber;
 ELSIF subscriber !~ '^[2-5]' THEN RETURN NULL;END IF;
 RETURN '55'||area||subscriber;
END $_$;


--
-- Name: patient_merge_snapshot(uuid[]); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.patient_merge_snapshot(ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE result jsonb:='{}';tablename text;rows jsonb;
BEGIN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO rows FROM people x WHERE id=ANY(ids);result:=result||jsonb_build_object('people',rows);
 FOREACH tablename IN ARRAY ARRAY['records','relationship_profiles','relationship_procedures','relationship_quotes','relationship_cadences','relationship_tasks','relationship_appointments','patient_chart_entries','campaign_recipients','conversations','workflow_events','relationship_events','relationship_requests','patient_chart_requests','campaign_events'] LOOP
  EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),''[]''::jsonb) FROM %I x WHERE person_id=ANY($1)',tablename) INTO rows USING ids;result:=result||jsonb_build_object(tablename,rows);
 END LOOP;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO rows FROM finance_items x WHERE data->>'personId'=ANY(ids::text[]);result:=result||jsonb_build_object('finance_items',rows);
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id),'[]') INTO rows FROM events x JOIN records r ON r.id=x.record_id WHERE r.person_id=ANY(ids);result:=result||jsonb_build_object('events',rows);
 RETURN result;
END $_$;


--
-- Name: patient_snapshot_person(jsonb, uuid); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.patient_snapshot_person(rows jsonb, person uuid) RETURNS uuid
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE current_id uuid:=person;next_id uuid;visited uuid[]:='{}';entry jsonb;
BEGIN
 IF person IS NULL THEN RETURN NULL;END IF;
 LOOP
  IF current_id=ANY(visited) THEN RAISE EXCEPTION 'Ciclo de identidade no backup';END IF;visited:=array_append(visited,current_id);
  SELECT value INTO entry FROM jsonb_array_elements(rows) WHERE value->>'id'=current_id::text;
  IF entry IS NULL THEN RAISE EXCEPTION 'Alias do backup sem paciente';END IF;
  next_id:=nullif(entry->>'merged_into','')::uuid;IF next_id IS NULL THEN RETURN current_id;END IF;current_id:=next_id;
 END LOOP;
END $$;


--
-- Name: proposal_quote_amount(jsonb, text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.proposal_quote_amount(d jsonb, item_id text) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
 WITH lines AS (
  SELECT value->>'id' AS id,round((value->>'quantity')::numeric*(value->>'unitPrice')::numeric,2)*100 AS gross
  FROM jsonb_array_elements(d->'items')
 ), base AS (SELECT coalesce(sum(gross),0) AS subtotal FROM lines), reduction AS (
  SELECT subtotal,CASE WHEN coalesce(d->>'discountType',CASE WHEN d ? 'discount' THEN 'amount' ELSE 'percent' END)='percent'
   THEN round(subtotal*coalesce((d->>'discountValue')::numeric,0)/100)
   ELSE round(coalesce((d->>'discountValue')::numeric,(d->>'discount')::numeric,0)*100) END AS amount FROM base
 ), portions AS (
  SELECT id,gross,amount,floor(gross*amount/nullif(subtotal,0)) AS allocated,mod(gross*amount,coalesce(nullif(subtotal,0),1)) AS remainder FROM lines CROSS JOIN reduction
 ), ranked AS (
  SELECT *,row_number() OVER(ORDER BY remainder DESC,id COLLATE "C") AS rank,amount-sum(coalesce(allocated,0)) OVER() AS residual FROM portions
 ) SELECT (gross-coalesce(allocated,0)-CASE WHEN rank<=residual THEN 1 ELSE 0 END)/100 FROM ranked WHERE id=item_id
$$;


--
-- Name: reconcile_finance_botox_holds(uuid, text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.reconcile_finance_botox_holds(ledger_id uuid, actor text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE ledger finance_items%ROWTYPE;club patient_chart_entries%ROWTYPE;a patient_chart_entries%ROWTYPE;paid integer;required integer;period integer;changed integer:=0;after_data jsonb;marker jsonb;flag text;correction text:=current_setting('geane.finance_correction',true);
BEGIN
 SELECT * INTO ledger FROM finance_items WHERE id=ledger_id AND kind='installment';IF NOT FOUND THEN RETURN 0;END IF;
 FOR club IN SELECT * FROM patient_chart_entries WHERE kind='planning' AND data->>'mode'='botox-club' AND data->>'installmentId'=ledger_id::text AND NOT archived AND data->>'status'<>'cancelled' LOOP
  paid:=greatest(0,least(12,coalesce((club.data->>'paidBaseline')::integer,0)+coalesce((ledger.data->'collectionPlan'->>'entitlementPaidCount')::integer,(ledger.data->>'paidCount')::integer,0)+coalesce((ledger.data->>'installmentNumberOffset')::integer,0)-coalesce((club.data->>'linkedPaidBaseline')::integer,0)));period:=CASE WHEN club.data->>'plan'='4-month' THEN 4 ELSE 6 END;
  FOR a IN SELECT * FROM patient_chart_entries WHERE person_id=club.person_id AND kind='appointment' AND data->>'botoxClubId'=club.id::text AND NOT archived AND data->>'status' NOT IN('cancelled','missed') FOR UPDATE LOOP
   required:=(a.data->>'botoxClubCycle')::integer*period;after_data:=a.data;
   IF required>paid AND correction='on' THEN
    flag:=CASE WHEN a.data->>'status' IN('attended','completed') THEN 'paymentCorrection' ELSE 'financialHold' END;
    marker:=jsonb_build_object('reversalId',current_setting('geane.finance_reversal_id',true),'ledgerId',ledger_id,'requiredPaid',required,'paidNow',paid,'heldOn',(now() AT TIME ZONE 'America/Sao_Paulo')::date,'reason',current_setting('geane.finance_reversal_reason',true));after_data:=jsonb_set(after_data,ARRAY[flag],marker,true);
   ELSIF required<=paid THEN
    IF a.data ? 'financialHold' AND a.data->'financialHold'->>'resolvedOn' IS NULL THEN after_data:=jsonb_set(after_data,'{financialHold,resolvedOn}',to_jsonb(((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text),true);END IF;
    IF a.data ? 'paymentCorrection' AND a.data->'paymentCorrection'->>'resolvedOn' IS NULL THEN after_data:=jsonb_set(after_data,'{paymentCorrection,resolvedOn}',to_jsonb(((now() AT TIME ZONE 'America/Sao_Paulo')::date)::text),true);END IF;
   END IF;
   IF after_data IS DISTINCT FROM a.data THEN
    UPDATE patient_chart_entries SET data=after_data,version=version+1,updated_at=now() WHERE id=a.id;
    INSERT INTO relationship_events(id,person_id,kind,actor_name,payload)VALUES(gen_random_uuid(),a.person_id,'finance:payment-correction',coalesce(actor,'Equipe'),jsonb_build_object('before',to_jsonb(a),'after',jsonb_build_object('id',a.id,'kind',a.kind,'data',after_data),'ledgerId',ledger_id));changed:=changed+1;
   END IF;
  END LOOP;
 END LOOP;
 RETURN changed;
END $$;


--
-- Name: recovery_capture(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.recovery_capture() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
 DECLARE result jsonb:=jsonb_build_object('format','clinica-geane-v7','exportedAt',now(),'headers',jsonb_build_array('Status','Paciente','Telefone','Observa��es importante para usar na abordagem','�ltimo contato com voc�','Procedimento de interesse'),'credentialBackup',true,'sessionsExcluded',true,'environmentSecretsExcluded',true);names text[]:=ARRAY['sources','records','events','people','conversations','workflow_events','clinic_settings','access_users','access_events','relationship_profiles','relationship_procedures','relationship_quotes','relationship_cadences','relationship_tasks','relationship_events','relationship_appointments','relationship_requests','finance_sources','finance_items','finance_settings','finance_events','finance_requests','patient_chart_entries','patient_chart_requests','campaigns','campaign_recipients','campaign_events','campaign_requests','clinic_catalog','clinic_catalog_events','clinic_catalog_requests','patient_merges'];keys text[]:=ARRAY['sources','records','events','people','conversations','workflowEvents','settings','accessUsers','accessEvents','relationshipProfiles','relationshipProcedures','relationshipQuotes','relationshipCadences','relationshipTasks','relationshipEvents','relationshipAppointments','relationshipRequests','financeSources','financeItems','financeSettings','financeEvents','financeRequests','patientChartEntries','patientChartRequests','campaigns','campaignRecipients','campaignEvents','campaignRequests','clinicCatalog','clinicCatalogEvents','clinicCatalogRequests','patientMerges'];n integer;rows jsonb;definitions jsonb:='{}';cols jsonb;
 BEGIN FOR n IN 1..array_length(names,1) LOOP
  IF to_regclass('geane_sheet.'||names[n]) IS NULL THEN rows:='[]';ELSE EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),''[]''::jsonb) FROM geane_sheet.%I t',names[n]) INTO rows;
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',column_name,'type',data_type,'udt',udt_name,'nullable',is_nullable,'position',ordinal_position) ORDER BY ordinal_position),'[]'::jsonb) INTO cols FROM information_schema.columns WHERE table_schema='geane_sheet' AND table_name=names[n];definitions:=definitions||jsonb_build_object(names[n],cols);END IF;
  result:=result||jsonb_build_object(keys[n],rows);
 END LOOP;RETURN result||jsonb_build_object('tableSchemas',definitions,'recoveryVersion','clinica-geane-recovery-v1');END $$;


--
-- Name: recovery_dry_run(jsonb, text, boolean); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.recovery_dry_run(snapshot jsonb, target_schema text DEFAULT NULL::text, keep_schema boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
 DECLARE names text[]:=ARRAY['sources','records','events','people','conversations','workflow_events','clinic_settings','access_users','access_events','relationship_profiles','relationship_procedures','relationship_quotes','relationship_cadences','relationship_tasks','relationship_events','relationship_appointments','relationship_requests','finance_sources','finance_items','finance_settings','finance_events','finance_requests','patient_chart_entries','patient_chart_requests','campaigns','campaign_recipients','campaign_events','campaign_requests','clinic_catalog','clinic_catalog_events','clinic_catalog_requests','patient_merges'];keys text[]:=ARRAY['sources','records','events','people','conversations','workflowEvents','settings','accessUsers','accessEvents','relationshipProfiles','relationshipProcedures','relationshipQuotes','relationshipCadences','relationshipTasks','relationshipEvents','relationshipAppointments','relationshipRequests','financeSources','financeItems','financeSettings','financeEvents','financeRequests','patientChartEntries','patientChartRequests','campaigns','campaignRecipients','campaignEvents','campaignRequests','clinicCatalog','clinicCatalogEvents','clinicCatalogRequests','patientMerges'];stage text:=coalesce(target_schema,'geane_restore_'||substr(md5(random()::text||clock_timestamp()::text),1,24));n integer;data jsonb;rows_count integer;unknown_keys integer;duplicates integer;broken integer;counts jsonb:='{}';created boolean:=false;answer jsonb;
 BEGIN IF snapshot->>'format' NOT IN('clinica-geane-v6','clinica-geane-v7') OR stage!~'^geane_restore_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Schema ou formato de ensaio inv�lido' USING ERRCODE='22023';END IF;
 IF to_regnamespace(stage) IS NOT NULL THEN RAISE EXCEPTION 'Schema de ensaio j� existe' USING ERRCODE='22023';END IF;
 EXECUTE format('CREATE SCHEMA %I',stage);created:=true;
 FOR n IN 1..array_length(names,1) LOOP data:=coalesce(snapshot->keys[n],'[]'::jsonb);IF jsonb_typeof(data)<>'array' THEN RAISE EXCEPTION 'Tabela de backup inv�lida';END IF;
  IF to_regclass('geane_sheet.'||names[n]) IS NULL THEN IF jsonb_array_length(data)>0 THEN RAISE EXCEPTION 'Migra��o da tabela de destino ausente';END IF;CONTINUE;END IF;
  SELECT count(*) INTO unknown_keys FROM jsonb_array_elements(data) row_data CROSS JOIN LATERAL jsonb_object_keys(row_data) field WHERE NOT EXISTS(SELECT 1 FROM information_schema.columns c WHERE c.table_schema='geane_sheet' AND c.table_name=names[n] AND c.column_name=field);IF unknown_keys>0 THEN RAISE EXCEPTION 'Backup cont�m campos desconhecidos para a vers�o instalada';END IF;
  SELECT count(*)-count(DISTINCT value->>'id') INTO duplicates FROM jsonb_array_elements(data);IF duplicates>0 THEN RAISE EXCEPTION 'Backup cont�m identificadores duplicados';END IF;
  EXECUTE format('CREATE TABLE %I.%I (LIKE geane_sheet.%I)',stage,names[n],names[n]);
  EXECUTE format('INSERT INTO %I.%I SELECT * FROM jsonb_populate_recordset(NULL::%I.%I,$1)',stage,names[n],stage,names[n]) USING data;
  EXECUTE format('SELECT count(*) FROM %I.%I',stage,names[n]) INTO rows_count;IF rows_count<>jsonb_array_length(data) THEN RAISE EXCEPTION 'Contagem de restaura��o divergente';END IF;counts:=counts||jsonb_build_object(keys[n],rows_count);
 END LOOP;
 EXECUTE format('SELECT count(*) FROM %I.records r LEFT JOIN %I.sources s ON s.id=r.source_id LEFT JOIN %I.people p ON p.id=r.person_id LEFT JOIN %I.records parent ON parent.id=r.merged_into WHERE (r.source_id IS NOT NULL AND s.id IS NULL) OR (r.person_id IS NOT NULL AND p.id IS NULL) OR (r.merged_into IS NOT NULL AND parent.id IS NULL)',stage,stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'V�nculos de registros divergentes';END IF;
 EXECUTE format('SELECT count(*) FROM %I.events e LEFT JOIN %I.records r ON r.id=e.record_id WHERE r.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Hist�rico �rf�o';END IF;
 EXECUTE format('SELECT count(*) FROM %I.conversations c LEFT JOIN %I.people p ON p.id=c.person_id LEFT JOIN %I.records r ON r.id=c.record_id WHERE p.id IS NULL OR r.id IS NULL OR geane_sheet.patient_snapshot_person($1,r.person_id) <> geane_sheet.patient_snapshot_person($1,c.person_id)',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Conversa �rf�';END IF;
 EXECUTE format('SELECT count(*) FROM %I.people p LEFT JOIN %I.records r ON r.id=p.primary_record_id LEFT JOIN %I.records a ON a.id=p.action_record_id WHERE (p.primary_record_id IS NOT NULL AND (r.id IS NULL OR geane_sheet.patient_snapshot_person($1,r.person_id)<>geane_sheet.patient_snapshot_person($1,p.id))) OR (p.action_record_id IS NOT NULL AND (a.id IS NULL OR geane_sheet.patient_snapshot_person($1,a.person_id)<>geane_sheet.patient_snapshot_person($1,p.id)))',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Ficha de paciente divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.workflow_events e LEFT JOIN %I.people p ON p.id=e.person_id LEFT JOIN %I.records r ON r.id=e.record_id WHERE (e.person_id IS NOT NULL AND p.id IS NULL) OR (e.record_id IS NOT NULL AND r.id IS NULL)',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Decis�o �rf�';END IF;
 IF snapshot ?| ARRAY['relationshipProfiles','relationshipProcedures','relationshipQuotes','relationshipCadences','relationshipTasks','relationshipEvents','relationshipAppointments','relationshipRequests'] AND NOT snapshot ?& ARRAY['relationshipProfiles','relationshipProcedures','relationshipQuotes','relationshipCadences','relationshipTasks','relationshipEvents','relationshipAppointments','relationshipRequests'] THEN RAISE EXCEPTION 'Backup de relacionamento incompleto';END IF;
 FOR n IN 1..array_length(names,1) LOOP
  IF names[n] LIKE 'relationship_%' THEN EXECUTE format('SELECT count(*) FROM %I.%I x LEFT JOIN %I.people p ON p.id=x.person_id WHERE p.id IS NULL',stage,names[n],stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Relacionamento �rf�o';END IF;END IF;
 END LOOP;
 EXECUTE format('SELECT count(*) FROM %I.relationship_profiles WHERE id<>person_id',stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Perfil de relacionamento divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_cadences c LEFT JOIN %I.relationship_procedures p ON p.id=c.procedure_id LEFT JOIN %I.relationship_quotes q ON q.id=c.quote_id WHERE (c.procedure_id IS NOT NULL AND (p.id IS NULL OR geane_sheet.patient_snapshot_person($1,p.person_id) <> geane_sheet.patient_snapshot_person($1,c.person_id))) OR (c.quote_id IS NOT NULL AND (q.id IS NULL OR geane_sheet.patient_snapshot_person($1,q.person_id) <> geane_sheet.patient_snapshot_person($1,c.person_id)))',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Cad�ncia com refer�ncia divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_tasks t LEFT JOIN %I.relationship_cadences c ON c.id=t.cadence_id LEFT JOIN %I.relationship_procedures p ON p.id=t.procedure_id LEFT JOIN %I.relationship_quotes q ON q.id=t.quote_id LEFT JOIN %I.records r ON r.id=t.legacy_record_id WHERE c.id IS NULL OR geane_sheet.patient_snapshot_person($1,c.person_id) <> geane_sheet.patient_snapshot_person($1,t.person_id) OR (t.procedure_id IS NOT NULL AND (p.id IS NULL OR geane_sheet.patient_snapshot_person($1,p.person_id) <> geane_sheet.patient_snapshot_person($1,t.person_id))) OR (t.quote_id IS NOT NULL AND (q.id IS NULL OR geane_sheet.patient_snapshot_person($1,q.person_id) <> geane_sheet.patient_snapshot_person($1,t.person_id))) OR (t.legacy_record_id IS NOT NULL AND (r.id IS NULL OR geane_sheet.patient_snapshot_person($1,r.person_id) <> geane_sheet.patient_snapshot_person($1,t.person_id)))',stage,stage,stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Tarefa de relacionamento com v�nculo divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_tasks t JOIN %I.relationship_cadences c ON c.id=t.cadence_id WHERE (t.procedure_id IS NOT NULL AND c.procedure_id IS NOT NULL AND t.procedure_id<>c.procedure_id) OR (t.quote_id IS NOT NULL AND c.quote_id IS NOT NULL AND t.quote_id<>c.quote_id)',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Tarefa diverge da pr�pria cad�ncia';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_appointments a LEFT JOIN %I.relationship_procedures p ON p.id=a.procedure_id LEFT JOIN %I.relationship_quotes q ON q.id=a.quote_id WHERE (a.procedure_id IS NOT NULL AND (p.id IS NULL OR geane_sheet.patient_snapshot_person($1,p.person_id) <> geane_sheet.patient_snapshot_person($1,a.person_id))) OR (a.quote_id IS NOT NULL AND (q.id IS NULL OR geane_sheet.patient_snapshot_person($1,q.person_id) <> geane_sheet.patient_snapshot_person($1,a.person_id)))',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Agendamento com v�nculo divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_events e LEFT JOIN %I.relationship_tasks t ON t.id=e.task_id LEFT JOIN %I.relationship_cadences c ON c.id=e.cadence_id LEFT JOIN %I.relationship_procedures p ON p.id=e.procedure_id LEFT JOIN %I.relationship_quotes q ON q.id=e.quote_id WHERE (e.task_id IS NOT NULL AND (t.id IS NULL OR geane_sheet.patient_snapshot_person($1,t.person_id) <> geane_sheet.patient_snapshot_person($1,e.person_id))) OR (e.cadence_id IS NOT NULL AND (c.id IS NULL OR geane_sheet.patient_snapshot_person($1,c.person_id) <> geane_sheet.patient_snapshot_person($1,e.person_id))) OR (e.procedure_id IS NOT NULL AND (p.id IS NULL OR geane_sheet.patient_snapshot_person($1,p.person_id) <> geane_sheet.patient_snapshot_person($1,e.person_id))) OR (e.quote_id IS NOT NULL AND (q.id IS NULL OR geane_sheet.patient_snapshot_person($1,q.person_id) <> geane_sheet.patient_snapshot_person($1,e.person_id)))',stage,stage,stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Hist�rico de relacionamento com v�nculo divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_events e JOIN %I.relationship_tasks t ON t.id=e.task_id JOIN %I.relationship_cadences c ON c.id=t.cadence_id WHERE (e.cadence_id IS NOT NULL AND e.cadence_id<>t.cadence_id) OR (e.procedure_id IS NOT NULL AND coalesce(t.procedure_id,c.procedure_id) IS NOT NULL AND e.procedure_id<>coalesce(t.procedure_id,c.procedure_id)) OR (e.quote_id IS NOT NULL AND coalesce(t.quote_id,c.quote_id) IS NOT NULL AND e.quote_id<>coalesce(t.quote_id,c.quote_id))',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Hist�rico diverge da pr�pria tarefa';END IF;
 EXECUTE format('SELECT count(*) FROM %I.relationship_events e LEFT JOIN %I.access_users u ON u.id=e.actor_id WHERE e.actor_id IS NOT NULL AND u.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Autor do relacionamento n�o encontrado';END IF;
 IF snapshot ?| ARRAY['financeSources','financeItems','financeSettings','financeEvents','financeRequests'] AND NOT snapshot ?& ARRAY['financeSources','financeItems','financeSettings','financeEvents','financeRequests'] THEN RAISE EXCEPTION 'Backup financeiro incompleto';END IF;
 EXECUTE format('SELECT count(*) FROM %I.finance_items i LEFT JOIN %I.finance_sources s ON s.id=i.source_id WHERE i.source_id IS NOT NULL AND s.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Origem financeira ausente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.finance_events e LEFT JOIN %I.finance_items i ON i.id=e.item_id WHERE e.item_id IS NOT NULL AND i.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Hist�rico financeiro �rf�o';END IF;
 IF snapshot ?| ARRAY['patientChartEntries','patientChartRequests'] AND NOT snapshot ?& ARRAY['patientChartEntries','patientChartRequests'] THEN RAISE EXCEPTION 'Ficha cl�nica incompleta';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries e LEFT JOIN %I.people p ON p.id=e.person_id WHERE p.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Ficha cl�nica sem paciente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_requests r LEFT JOIN %I.people p ON p.id=r.person_id WHERE p.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Opera��o cl�nica sem paciente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries e LEFT JOIN %I.relationship_procedures p ON p.id=nullif(e.data->>''procedureId'','''')::uuid AND p.person_id=e.person_id WHERE e.kind IN(''procedure-detail'',''appointment'') AND nullif(e.data->>''procedureId'','''') IS NOT NULL AND p.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Procedimento da ficha sem v�nculo v�lido';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries e CROSS JOIN LATERAL jsonb_array_elements(coalesce(e.data->''items'',''[]'')) i LEFT JOIN %I.relationship_procedures p ON p.id=nullif(i->>''procedureId'','''')::uuid AND p.person_id=e.person_id WHERE e.kind=''budget'' AND nullif(i->>''procedureId'','''') IS NOT NULL AND p.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Item realizado sem v�nculo v�lido';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries e CROSS JOIN LATERAL jsonb_array_elements(coalesce(e.data->''items'',''[]'')) i LEFT JOIN %I.relationship_procedures p ON p.id=nullif(i->>''procedureId'','''')::uuid AND p.person_id=e.person_id WHERE e.kind=''combo-session'' AND (p.id IS NULL OR NOT EXISTS(SELECT 1 FROM %I.patient_chart_entries m WHERE m.person_id=e.person_id AND m.kind=''procedure-detail'' AND m.data->>''procedureId''=i->>''procedureId'' AND m.data->>''groupId''=e.data->>''groupId''))',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Sess�o de combo sem v�nculo v�lido';END IF;
 IF snapshot ?| ARRAY['campaigns','campaignRecipients','campaignEvents','campaignRequests'] AND NOT snapshot ?& ARRAY['campaigns','campaignRecipients','campaignEvents','campaignRequests'] THEN RAISE EXCEPTION 'Backup de campanhas incompleto';END IF;
 EXECUTE format('SELECT count(*) FROM %I.campaign_recipients r LEFT JOIN %I.campaigns c ON c.id=r.campaign_id LEFT JOIN %I.people p ON p.id=r.person_id WHERE c.id IS NULL OR p.id IS NULL',stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Participante de campanha sem paciente ou campanha';END IF;
 EXECUTE format('SELECT count(*) FROM %I.campaign_events e LEFT JOIN %I.campaigns c ON c.id=e.campaign_id LEFT JOIN %I.campaign_recipients r ON r.id=e.recipient_id LEFT JOIN %I.people p ON p.id=e.person_id WHERE c.id IS NULL OR e.person_id IS NOT NULL AND p.id IS NULL OR e.recipient_id IS NOT NULL AND (r.id IS NULL OR r.campaign_id<>e.campaign_id OR geane_sheet.patient_snapshot_person($1,e.person_id) IS DISTINCT FROM geane_sheet.patient_snapshot_person($1,r.person_id))',stage,stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Hist�rico de campanha sem v�nculo v�lido';END IF;
 EXECUTE format('SELECT count(*) FROM %I.campaign_requests q LEFT JOIN %I.campaigns c ON c.id=q.campaign_id WHERE c.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Solicita��o de campanha sem v�nculo v�lido';END IF;
 IF snapshot ?| ARRAY['clinicCatalog','clinicCatalogEvents','clinicCatalogRequests'] AND NOT snapshot ?& ARRAY['clinicCatalog','clinicCatalogEvents','clinicCatalogRequests'] THEN RAISE EXCEPTION 'Backup do cat�logo incompleto';END IF;
 EXECUTE format('SELECT count(*) FROM %I.clinic_catalog_events e LEFT JOIN %I.clinic_catalog c ON c.id=e.catalog_id WHERE c.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Hist�rico do cat�logo sem cadastro v�lido';END IF;
 EXECUTE format('SELECT count(*) FROM %I.clinic_catalog_requests r LEFT JOIN %I.clinic_catalog c ON c.id=r.catalog_id WHERE c.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Solicita��o do cat�logo sem cadastro v�lido';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries c LEFT JOIN %I.relationship_procedures p ON p.id=nullif(c.data->>''procedureId'','''')::uuid AND p.person_id=c.person_id WHERE c.kind=''contract'' AND nullif(c.data->>''procedureId'','''') IS NOT NULL AND p.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Contrata��o realizada sem procedimento v�lido';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries e LEFT JOIN %I.patient_chart_entries c ON c.id=nullif(e.data->>''contractId'','''')::uuid AND c.person_id=e.person_id AND c.kind=''contract'' WHERE e.kind IN(''procedure-detail'',''appointment'') AND nullif(e.data->>''contractId'','''') IS NOT NULL AND c.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Atendimento sem contrata��o v�lida';END IF;
 EXECUTE format('SELECT count(*) FROM %I.finance_items f LEFT JOIN %I.patient_chart_entries c ON c.id=nullif(f.data->>''chartContractId'','''')::uuid AND c.person_id=nullif(f.data->>''personId'','''')::uuid AND c.kind=''contract'' WHERE nullif(f.data->>''chartContractId'','''') IS NOT NULL AND c.id IS NULL',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Financeiro sem contrata��o v�lida';END IF;

 -- proposals-links-v1: retain both sides and the original allocated quote.
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries c LEFT JOIN %I.patient_chart_entries p ON p.id=nullif(c.data->''proposalSource''->>''entryId'','''')::uuid AND p.person_id=c.person_id AND (p.kind=''budget'' OR p.kind=''planning'' AND p.data->>''mode''=''procedure-plan'') LEFT JOIN LATERAL jsonb_array_elements(p.data->''items'') i ON i->>''id''=c.data->''proposalSource''->>''itemId'' WHERE c.kind=''contract'' AND c.data ? ''proposalSource'' AND (p.id IS NULL OR i IS NULL OR i->>''contractId'' IS DISTINCT FROM c.id::text OR (c.data->''proposalSource''->>''quotedAmount'')::numeric IS DISTINCT FROM geane_sheet.proposal_quote_amount(p.data,i->>''id''))',stage,stage) INTO broken;IF broken>0 THEN RAISE EXCEPTION 'Contrata��o sem item ou valor original de or�amento';END IF;
 EXECUTE format('SELECT count(*) FROM %I.patient_chart_entries p CROSS JOIN LATERAL jsonb_array_elements(p.data->''items'') i LEFT JOIN %I.patient_chart_entries c ON c.id=nullif(i->>''contractId'','''')::uuid AND c.person_id=p.person_id AND c.kind=''contract'' WHERE (p.kind=''budget'' OR p.kind=''planning'' AND p.data->>''mode''=''procedure-plan'') AND i ? ''contractId'' AND (c.id IS NULL OR c.data->''proposalSource''->>''entryId'' IS DISTINCT FROM p.id::text OR (c.data->''proposalSource''->>''itemId'' IS DISTINCT FROM i->>''id'' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(c.data->''proposalItems'',''[]'')) g WHERE g->>''id''=i->>''id'' AND (g->>''quotedAmount'')::numeric=geane_sheet.proposal_quote_amount(p.data,i->>''id''))))',stage,stage) INTO broken;IF broken>0 THEN RAISE EXCEPTION 'Item de or�amento sem contrata��o correspondente';END IF;
 PERFORM geane_sheet.patient_snapshot_person(snapshot->'people',(p->>'id')::uuid) FROM jsonb_array_elements(snapshot->'people') p;
 EXECUTE format('SELECT count(*) FROM %I.patient_merges m WHERE NOT EXISTS(SELECT 1 FROM %I.people p WHERE p.id=m.canonical_id) OR EXISTS(SELECT 1 FROM unnest(m.alias_ids) a WHERE geane_sheet.patient_snapshot_person($1,a) IS DISTINCT FROM geane_sheet.patient_snapshot_person($1,m.canonical_id))',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Auditoria de unifica��o divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.campaign_recipients r LEFT JOIN %I.campaign_recipients t ON t.id=r.merged_into WHERE r.merged_into IS NOT NULL AND (t.id IS NULL OR NOT r.removed OR r.id=t.id OR r.campaign_id<>t.campaign_id OR geane_sheet.patient_snapshot_person($1,r.person_id)<>geane_sheet.patient_snapshot_person($1,t.person_id))',stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Alias de campanha divergente';END IF;
 EXECUTE format('SELECT count(*) FROM %I.finance_items f LEFT JOIN %I.people p ON p.id=nullif(f.data->>''personId'','''')::uuid LEFT JOIN %I.clinic_catalog c ON c.id=f.data->''context''->>''id'' LEFT JOIN %I.relationship_procedures pr ON pr.id=CASE WHEN f.data->''context''->>''type''=''procedure'' THEN (f.data->''context''->>''id'')::uuid END LEFT JOIN %I.patient_chart_entries e ON e.id=CASE WHEN f.data->''context''->>''type'' IN(''contract'',''club'',''protocol'') THEN (f.data->''context''->>''id'')::uuid END LEFT JOIN %I.campaign_recipients r ON r.id=CASE WHEN f.data->''context''->>''type''=''campaign'' THEN (f.data->''context''->>''id'')::uuid END WHERE f.data ? ''context'' AND (p.id IS NULL OR coalesce(f.data->''context''->>''type'','''') NOT IN(''procedure'',''contract'',''club'',''campaign'',''catalog'',''protocol'') OR CASE f.data->''context''->>''type'' WHEN ''catalog'' THEN c.id IS NULL WHEN ''procedure'' THEN pr.id IS NULL OR geane_sheet.patient_snapshot_person($1,pr.person_id) IS DISTINCT FROM geane_sheet.patient_snapshot_person($1,p.id) WHEN ''campaign'' THEN r.id IS NULL OR geane_sheet.patient_snapshot_person($1,r.person_id) IS DISTINCT FROM geane_sheet.patient_snapshot_person($1,p.id) ELSE e.id IS NULL OR geane_sheet.patient_snapshot_person($1,e.person_id) IS DISTINCT FROM geane_sheet.patient_snapshot_person($1,p.id) OR f.data->''context''->>''type''=''contract'' AND e.kind<>''contract'' OR f.data->''context''->>''type''=''protocol'' AND NOT coalesce(e.kind=''planning'' AND e.data->>''mode''=''custom-protocol'' AND (e.data->>''installmentId'' IS NULL OR e.data->>''installmentId''=f.id::text),false) OR f.data->''context''->>''type''=''club'' AND NOT coalesce(e.kind=''planning'' AND e.data->>''mode''=''botox-club'' OR e.data->''protocol''->>''type''=''annual-club'' OR e.data->''chartData''->''protocol''->>''type''=''annual-club'',false) END)',stage,stage,stage,stage,stage,stage) INTO broken USING snapshot->'people';IF broken>0 THEN RAISE EXCEPTION 'Oferta financeira ausente ou de outra paciente';END IF;
 EXECUTE format('CREATE TABLE %I.backup_manifest(payload jsonb NOT NULL)',stage);EXECUTE format('INSERT INTO %I.backup_manifest(payload) VALUES($1)',stage) USING snapshot;
 answer:=jsonb_build_object('isolated',true,'schema',stage,'retained',keep_schema,'counts',counts,'relationshipsVerified',true,'sessionsRestored',false,'productionReplaced',false);
 IF NOT keep_schema THEN EXECUTE format('DROP SCHEMA %I CASCADE',stage);created:=false;END IF;RETURN answer;
 EXCEPTION WHEN OTHERS THEN IF created THEN EXECUTE format('DROP SCHEMA IF EXISTS %I CASCADE',stage);END IF;RAISE;END $_$;


--
-- Name: recovery_finish(uuid, jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.recovery_finish(run_id uuid, details jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
 DECLARE item geane_sheet.backup_runs%ROWTYPE;operation text:=details->>'status';BEGIN SELECT * INTO item FROM geane_sheet.backup_runs WHERE id=run_id FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Backup n�o encontrado' USING ERRCODE='P0002';END IF;
 IF operation='complete' THEN IF item.status<>'running' OR coalesce(details->>'cipherSha256','')!~'^[a-f0-9]{64}$' OR coalesce(details->>'payloadSha256','')!~'^[a-f0-9]{64}$' OR coalesce((details->>'sizeBytes')::bigint,0)<=0 OR coalesce(details->>'path','')<>'clinica-geane/recovery/'||run_id::text||'/backup.json.enc' OR coalesce(details->>'manifestPath','')<>'clinica-geane/recovery/'||run_id::text||'/manifest.json' THEN RAISE EXCEPTION 'Resultado de backup inv�lido' USING ERRCODE='22023';END IF;
 UPDATE geane_sheet.backup_runs SET status='complete',completed_at=now(),verified_at=now(),blob_path=details->>'path',manifest_path=details->>'manifestPath',cipher_sha256=details->>'cipherSha256',payload_sha256=details->>'payloadSha256',size_bytes=(details->>'sizeBytes')::bigint,payload_bytes=(details->>'payloadBytes')::bigint,counts=details->'counts',error_code=NULL WHERE id=run_id;
 ELSIF operation='failed' AND item.status='running' THEN UPDATE geane_sheet.backup_runs SET status='failed',error_code=left(coalesce(details->>'errorCode','backup_failed'),80) WHERE id=run_id;
 ELSIF operation='deleted' AND item.status IN('complete','failed') THEN UPDATE geane_sheet.backup_runs SET status='deleted',deleted_at=now() WHERE id=run_id;
 ELSIF operation='verified' AND item.status='complete' THEN UPDATE geane_sheet.backup_runs SET verified_at=now() WHERE id=run_id;
 ELSE RAISE EXCEPTION 'Transi��o de backup inv�lida' USING ERRCODE='22023';END IF;SELECT * INTO item FROM geane_sheet.backup_runs WHERE id=run_id;RETURN to_jsonb(item);END $_$;


--
-- Name: recovery_start(date, text, uuid, text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.recovery_start(backup_day date, backup_mode text, actor uuid DEFAULT NULL::uuid, actor_label text DEFAULT 'Rotina autom�tica'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
 DECLARE item geane_sheet.backup_runs%ROWTYPE;new_id uuid;count_day integer;BEGIN
 IF backup_mode NOT IN('daily','manual') OR backup_day<>(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Dia ou modo de backup inv�lido' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('geane-recovery-'||backup_day::text,0));
 IF backup_mode='daily' THEN SELECT * INTO item FROM geane_sheet.backup_runs WHERE day=backup_day AND mode='daily' AND status='complete' ORDER BY created_at DESC LIMIT 1;IF FOUND THEN RETURN jsonb_build_object('reused',true,'backup',to_jsonb(item));END IF;END IF;
 UPDATE geane_sheet.backup_runs SET status='failed',error_code='interrupted' WHERE status='running' AND created_at<now()-interval '20 minutes';
 IF EXISTS(SELECT 1 FROM geane_sheet.backup_runs WHERE status='running') THEN RETURN jsonb_build_object('busy',true);END IF;
 SELECT count(*) INTO count_day FROM geane_sheet.backup_runs WHERE day=backup_day AND status='complete';IF count_day>=6 THEN RETURN jsonb_build_object('limited',true);END IF;
 new_id:=(substr(md5(random()::text||clock_timestamp()::text),1,8)||'-'||substr(md5(random()::text),1,4)||'-4'||substr(md5(random()::text),1,3)||'-a'||substr(md5(random()::text),1,3)||'-'||substr(md5(random()::text),1,12))::uuid;
 INSERT INTO geane_sheet.backup_runs(id,day,mode,status,actor_id,actor_name) VALUES(new_id,backup_day,backup_mode,'running',actor,left(coalesce(actor_label,'Rotina autom�tica'),200)) RETURNING * INTO item;RETURN jsonb_build_object('reused',false,'backup',to_jsonb(item));END $$;


--
-- Name: relationship_insert_task(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.relationship_insert_task(b jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE result uuid;
BEGIN
 INSERT INTO geane_sheet.relationship_tasks(id,cadence_id,person_id,procedure_id,quote_id,step_key,step_index,scheduled_on,scheduled_at,message,reason,payload)
 VALUES(coalesce((b->>'id')::uuid,gen_random_uuid()),(b->>'cadence_id')::uuid,(b->>'person_id')::uuid,(b->>'procedure_id')::uuid,(b->>'quote_id')::uuid,b->>'step_key',coalesce((b->>'step_index')::integer,0),(b->>'scheduled_on')::date,(b->>'scheduled_at')::timestamptz,coalesce(b->>'message',''),coalesce(b->>'reason',''),coalesce(b->'payload','{}'))
 ON CONFLICT(cadence_id,step_key) DO UPDATE SET scheduled_on=CASE WHEN NOT coalesce((relationship_tasks.payload->>'manual_schedule')::boolean,false) THEN excluded.scheduled_on ELSE relationship_tasks.scheduled_on END,scheduled_at=CASE WHEN NOT coalesce((relationship_tasks.payload->>'manual_schedule')::boolean,false) THEN excluded.scheduled_at ELSE relationship_tasks.scheduled_at END,reason=CASE WHEN NOT coalesce((relationship_tasks.payload->>'manual_reason')::boolean,false) THEN excluded.reason ELSE relationship_tasks.reason END,version=relationship_tasks.version+1,updated_at=now() WHERE relationship_tasks.status='pending'
 RETURNING id INTO result;
 RETURN result;
END $$;


--
-- Name: remove_chart_budget(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.remove_chart_budget(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE
 p uuid := (b->>'personId')::uuid;
 eid uuid := (b->>'id')::uuid;
 rid uuid := (b->>'requestId')::uuid;
 prior patient_chart_requests%ROWTYPE;
 entry patient_chart_entries%ROWTYPE;
 answer jsonb;
 contract_ids jsonb;
 procedure_ids jsonb;
BEGIN
 IF p IS NULL OR eid IS NULL OR rid IS NULL OR coalesce(b->>'fingerprint','') !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Confirme os dados da exclusão.' USING ERRCODE='22023';
 END IF;
 PERFORM id FROM people WHERE id=p FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente não encontrada.' USING ERRCODE='P0002'; END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=rid;
 IF FOUND THEN
  IF prior.person_id<>p OR prior.operation<>'patient-chart-remove-budget' OR prior.fingerprint<>b->>'fingerprint' THEN
   RAISE EXCEPTION 'Identificador já usado em outra alteração.' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object('id',prior.result->'id','deleted',true,'replayed',true);
 END IF;
 SELECT * INTO entry FROM patient_chart_entries WHERE id=eid AND person_id=p AND kind='budget' AND NOT archived FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Orçamento não encontrado nesta ficha.' USING ERRCODE='P0002'; END IF;
 IF entry.version IS DISTINCT FROM (b->>'version')::int THEN
  RAISE EXCEPTION 'O orçamento mudou. Atualize a ficha antes de excluir.' USING ERRCODE='40001';
 END IF;
 -- Keep independent contracts/clinical records. Persist only their IDs in the
 -- internal receipt so deleting the quote cannot create an inferred replacement.
 SELECT coalesce(jsonb_agg(c.id ORDER BY c.id),'[]'::jsonb) INTO contract_ids
 FROM patient_chart_entries c
 WHERE c.person_id=p AND c.kind='contract' AND (
  c.data->'proposalSource'->>'entryId'=eid::text OR
  EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(entry.data->'items','[]')) i WHERE i->>'contractId'=c.id::text));
 SELECT coalesce(jsonb_agg(r.id ORDER BY r.id),'[]'::jsonb) INTO procedure_ids
 FROM relationship_procedures r WHERE r.person_id=p AND
  EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(entry.data->'items','[]')) i WHERE i->>'procedureId'=r.id::text);
 answer := jsonb_build_object('id',eid,'deleted',true);
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result)
 VALUES (rid,p,'patient-chart-remove-budget',b->>'fingerprint',answer||jsonb_build_object('contractIds',contract_ids,'procedureIds',procedure_ids));
 PERFORM set_config('geane.budget_removal_request',rid::text,true);
 UPDATE patient_chart_entries SET data=data-'proposalSource',version=version+1,updated_at=now()
 WHERE person_id=p AND kind='contract' AND data->'proposalSource'->>'entryId'=eid::text;
 PERFORM set_config('geane.budget_removal_request','',true);
 DELETE FROM relationship_events WHERE person_id=p AND kind LIKE 'chart:%'
 AND (payload->'before'->>'id'=eid::text OR payload->'after'->>'id'=eid::text);
 DELETE FROM patient_chart_entries WHERE id=eid AND person_id=p AND kind='budget';

 RETURN answer;
END $_$;


--
-- Name: remove_chart_contract(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.remove_chart_contract(b jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$
DECLARE
 p uuid := (b->>'personId')::uuid;
 eid uuid := (b->>'id')::uuid;
 rid uuid := (b->>'requestId')::uuid;
 prior patient_chart_requests%ROWTYPE;
 answer jsonb;
BEGIN
 IF p IS NULL OR eid IS NULL OR rid IS NULL OR coalesce(b->>'fingerprint','') !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION 'Confirme os dados da exclusão.' USING ERRCODE='22023';
 END IF;
 PERFORM id FROM people WHERE id=p FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Paciente não encontrada.' USING ERRCODE='P0002'; END IF;
 SELECT * INTO prior FROM patient_chart_requests WHERE id=rid;
 IF FOUND THEN
  IF prior.person_id<>p OR prior.operation<>'patient-chart-remove-contract' OR prior.fingerprint<>b->>'fingerprint' THEN
   RAISE EXCEPTION 'Identificador já usado em outra alteração.' USING ERRCODE='22023';
  END IF;
  RETURN prior.result||jsonb_build_object('replayed',true);
 END IF;
 PERFORM id FROM patient_chart_entries WHERE id=eid AND person_id=p AND kind='contract' FOR UPDATE;
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM patient_chart_requests WHERE person_id=p AND operation='patient-chart-remove-contract' AND result->>'id'=eid::text) THEN
   RETURN jsonb_build_object('id',eid,'deleted',true,'replayed',true);
  END IF;
  RAISE EXCEPTION 'Contratação não encontrada nesta ficha.' USING ERRCODE='P0002';
 END IF;
 answer:=jsonb_build_object('id',eid,'deleted',true);
 INSERT INTO patient_chart_requests(id,person_id,operation,fingerprint,result)
 VALUES(rid,p,'patient-chart-remove-contract',b->>'fingerprint',answer);
 PERFORM set_config('geane.contract_removal_request',rid::text,true);
 UPDATE patient_chart_entries SET data=contract_removed_quote_data(data,eid::text),version=version+1,updated_at=now()
 WHERE person_id=p AND (kind='budget' OR kind='planning' AND data->>'mode'='procedure-plan')
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(data->'items','[]')) i WHERE i->>'contractId'=eid::text);
 PERFORM set_config('geane.contract_removal_request','',true);
 -- A clinical visit or appointment is a separate record, not the contract being deleted.
 UPDATE patient_chart_entries SET data=(data-'contractId'-'contractAmount')-CASE WHEN data->'contractSession'->>'targetType'='contract' AND data->'contractSession'->>'targetId'=eid::text THEN 'contractSession' ELSE 'contractId' END,version=version+1,updated_at=now()
 WHERE person_id=p AND kind IN ('appointment','procedure-detail') AND data->>'contractId'=eid::text;
 UPDATE patient_chart_entries SET data=data-'contractSession',version=version+1,updated_at=now()
 WHERE person_id=p AND kind IN ('appointment','procedure-detail') AND data->'contractSession'->>'targetType'='contract' AND data->'contractSession'->>'targetId'=eid::text;
 DELETE FROM patient_chart_entries WHERE person_id=p AND kind='planning'
  AND data->>'mode' IN ('contract-control','contract-use','contract-history') AND data->>'targetType'='contract' AND data->>'targetId'=eid::text;
 DELETE FROM relationship_events WHERE person_id=p AND kind LIKE 'chart:%'
  AND (payload->'before'->>'id'=eid::text OR payload->'after'->>'id'=eid::text);
 DELETE FROM patient_chart_entries WHERE id=eid AND person_id=p AND kind='contract';
 RETURN answer;
END $_$;


--
-- Name: remove_unsigned_patient_documents(jsonb); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.remove_unsigned_patient_documents(b jsonb) RETURNS jsonb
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


--
-- Name: source_day(text); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.source_day(v text) RETURNS date
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $_$ DECLARE d date;BEGIN IF v!~'^\d{2}/\d{2}/\d{4}$' THEN RETURN NULL;END IF;d:=to_date(v,'DD/MM/YYYY');IF to_char(d,'DD/MM/YYYY')<>v THEN RETURN NULL;END IF;RETURN d;EXCEPTION WHEN others THEN RETURN NULL;END $_$;


--
-- Name: sync_chart_contract_realization(); Type: FUNCTION; Schema: geane_sheet; Owner: -
--

CREATE FUNCTION geane_sheet.sync_chart_contract_realization() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'geane_sheet', 'pg_temp'
    AS $$
DECLARE agreement patient_chart_entries%ROWTYPE;metadata patient_chart_entries%ROWTYPE;first_session patient_chart_entries%ROWTYPE;before_value jsonb;after_value jsonb;
BEGIN
 IF NEW.performed_on IS NOT DISTINCT FROM OLD.performed_on THEN RETURN NEW;END IF;
 SELECT * INTO agreement FROM patient_chart_entries WHERE person_id=NEW.person_id AND kind='contract' AND NOT archived AND data->>'procedureId'=NEW.id::text FOR UPDATE;
 IF agreement.id IS NULL THEN RETURN NEW;END IF;
 IF NEW.performed_on<(agreement.data->>'contractedOn')::date THEN RAISE EXCEPTION 'A realiza��o deve ocorrer a partir da contrata��o' USING ERRCODE='22023';END IF;
 IF agreement.data->>'performedOn' IS DISTINCT FROM NEW.performed_on::text THEN
  before_value:=to_jsonb(agreement);
  UPDATE patient_chart_entries SET data=jsonb_set(data,'{performedOn}',to_jsonb(NEW.performed_on::text)),version=version+1,updated_at=now() WHERE id=agreement.id RETURNING to_jsonb(patient_chart_entries.*) INTO after_value;
  INSERT INTO relationship_events(id,person_id,kind,actor_name,payload) VALUES(gen_random_uuid(),NEW.person_id,'chart:realization-date-sync','Sincroniza��o da data realizada',jsonb_build_object('before',before_value,'after',after_value,'procedureId',NEW.id));
 END IF;
 SELECT * INTO metadata FROM patient_chart_entries WHERE person_id=NEW.person_id AND kind='procedure-detail' AND NOT archived AND data->>'procedureId'=NEW.id::text AND data->>'contractId'=agreement.id::text;
 IF metadata.id IS NULL OR nullif(metadata.data->>'groupId','') IS NULL THEN RETURN NEW;END IF;
 FOR first_session IN SELECT * FROM patient_chart_entries e WHERE e.person_id=NEW.person_id AND e.kind='combo-session' AND NOT e.archived AND e.data->>'status'='completed' AND e.data->>'sessionNumber'='1' AND e.data->>'groupId'=metadata.data->>'groupId' AND jsonb_array_length(e.data->'items')=1 AND e.data->'items'->0->>'procedureId'=NEW.id::text FOR UPDATE LOOP
  IF first_session.data->>'performedOn' IS DISTINCT FROM NEW.performed_on::text THEN
   before_value:=to_jsonb(first_session);
   UPDATE patient_chart_entries SET data=jsonb_set(data,'{performedOn}',to_jsonb(NEW.performed_on::text)),version=version+1,updated_at=now() WHERE id=first_session.id RETURNING to_jsonb(patient_chart_entries.*) INTO after_value;
   INSERT INTO relationship_events(id,person_id,kind,actor_name,payload) VALUES(gen_random_uuid(),NEW.person_id,'chart:realization-date-sync','Sincroniza��o da data realizada',jsonb_build_object('before',before_value,'after',after_value,'procedureId',NEW.id));
  END IF;
 END LOOP;
 RETURN NEW;
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: access_events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.access_events (
    id uuid NOT NULL,
    actor_id uuid,
    actor_name text,
    target_user_id uuid,
    action text NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: access_login_attempts_id_seq; Type: SEQUENCE; Schema: geane_sheet; Owner: -
--

CREATE SEQUENCE geane_sheet.access_login_attempts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: access_users; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.access_users (
    id uuid NOT NULL,
    username text NOT NULL,
    name text NOT NULL,
    role text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    password_hash text NOT NULL,
    force_password_change boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    password_changed_at timestamp with time zone,
    CONSTRAINT access_users_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'operator'::text, 'viewer'::text]))),
    CONSTRAINT access_users_username_check CHECK ((username = lower(username)))
);


--
-- Name: backup_runs; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.backup_runs (
    id uuid NOT NULL,
    day date NOT NULL,
    mode text NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    verified_at timestamp with time zone,
    deleted_at timestamp with time zone,
    blob_path text,
    manifest_path text,
    cipher_sha256 text,
    payload_sha256 text,
    size_bytes bigint,
    payload_bytes bigint,
    counts jsonb,
    error_code text,
    actor_id uuid,
    actor_name text DEFAULT 'Rotina autom�tica'::text NOT NULL,
    CONSTRAINT backup_runs_mode_check CHECK ((mode = ANY (ARRAY['daily'::text, 'manual'::text]))),
    CONSTRAINT backup_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'complete'::text, 'failed'::text, 'deleted'::text])))
);


--
-- Name: campaign_events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.campaign_events (
    id uuid NOT NULL,
    campaign_id text NOT NULL,
    recipient_id uuid,
    person_id uuid,
    kind text NOT NULL,
    actor_name text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: campaign_recipients; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.campaign_recipients (
    id uuid NOT NULL,
    campaign_id text NOT NULL,
    person_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    stage text DEFAULT 'contact'::text NOT NULL,
    removed boolean DEFAULT false NOT NULL,
    source text NOT NULL,
    interests jsonb DEFAULT '[]'::jsonb NOT NULL,
    evidence jsonb DEFAULT '[]'::jsonb NOT NULL,
    drafts jsonb DEFAULT '{}'::jsonb NOT NULL,
    sent_by_stage jsonb DEFAULT '{}'::jsonb NOT NULL,
    next_on date,
    appointment_on date,
    notes text DEFAULT ''::text NOT NULL,
    last_sent_on date,
    last_sent_stage text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    merged_into uuid,
    CONSTRAINT campaign_alias_not_self CHECK (((merged_into IS NULL) OR (merged_into <> id))),
    CONSTRAINT campaign_recipients_drafts_check CHECK ((jsonb_typeof(drafts) = 'object'::text)),
    CONSTRAINT campaign_recipients_drafts_check1 CHECK ((octet_length((drafts)::text) <= 100000)),
    CONSTRAINT campaign_recipients_evidence_check CHECK ((jsonb_typeof(evidence) = 'array'::text)),
    CONSTRAINT campaign_recipients_interests_check CHECK ((jsonb_typeof(interests) = 'array'::text)),
    CONSTRAINT campaign_recipients_notes_check CHECK ((length(notes) <= 8000)),
    CONSTRAINT campaign_recipients_sent_by_stage_check CHECK ((jsonb_typeof(sent_by_stage) = 'object'::text)),
    CONSTRAINT campaign_recipients_source_check CHECK ((source = ANY (ARRAY['auto'::text, 'manual'::text]))),
    CONSTRAINT campaign_recipients_stage_check CHECK ((stage = ANY (ARRAY['contact'::text, 'waiting'::text, 'interested'::text, 'scheduled'::text, 'won'::text, 'lost'::text]))),
    CONSTRAINT campaign_recipients_version_check CHECK ((version > 0))
);


--
-- Name: campaign_requests; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.campaign_requests (
    id uuid NOT NULL,
    operation text NOT NULL,
    campaign_id text NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: campaigns; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.campaigns (
    id text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    data jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT campaigns_data_check CHECK ((jsonb_typeof(data) = 'object'::text)),
    CONSTRAINT campaigns_version_check CHECK ((version > 0))
);


--
-- Name: clinic_catalog; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.clinic_catalog (
    id text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    data jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT clinic_catalog_data_check CHECK ((jsonb_typeof(data) = 'object'::text)),
    CONSTRAINT clinic_catalog_version_check CHECK ((version > 0))
);


--
-- Name: clinic_catalog_events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.clinic_catalog_events (
    id uuid NOT NULL,
    catalog_id text NOT NULL,
    actor_name text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: clinic_catalog_requests; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.clinic_catalog_requests (
    id uuid NOT NULL,
    catalog_id text NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: clinic_settings; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.clinic_settings (
    id integer NOT NULL,
    value jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT clinic_settings_id_check CHECK ((id = 1))
);


--
-- Name: conversations; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.conversations (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    record_id uuid NOT NULL,
    outcome text NOT NULL,
    channel text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    occurred_on date NOT NULL,
    next_contact_on date,
    appointment_on date,
    custom_action text DEFAULT ''::text NOT NULL,
    request_fingerprint text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id uuid,
    actor_name text,
    CONSTRAINT conversations_outcome_check CHECK ((outcome = ANY (ARRAY['responded'::text, 'scheduled'::text, 'no_response'::text, 'waiting'::text, 'no_interest'::text, 'contact_updated'::text])))
);


--
-- Name: events_id_seq; Type: SEQUENCE; Schema: geane_sheet; Owner: -
--

CREATE SEQUENCE geane_sheet.events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.events (
    id bigint DEFAULT nextval('geane_sheet.events_id_seq'::regclass) NOT NULL,
    record_id uuid NOT NULL,
    action text NOT NULL,
    before_state jsonb,
    after_state jsonb NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id uuid,
    actor_name text
);


--
-- Name: finance_events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.finance_events (
    id uuid NOT NULL,
    item_id uuid,
    kind text NOT NULL,
    actor_name text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_items; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.finance_items (
    id uuid NOT NULL,
    kind text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    data jsonb NOT NULL,
    source_id text,
    source_sheet text,
    source_row integer,
    archived boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT finance_items_kind_check CHECK ((kind = ANY (ARRAY['revenue'::text, 'expense'::text, 'installment'::text])))
);


--
-- Name: finance_requests; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.finance_requests (
    id uuid NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_settings; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.finance_settings (
    id text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    value jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: finance_sources; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.finance_sources (
    id text NOT NULL,
    name text NOT NULL,
    sha256 text NOT NULL,
    original_base64 text NOT NULL,
    manifest_gzip_base64 text NOT NULL,
    coverage jsonb NOT NULL,
    imported_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: login_attempts_id_seq; Type: SEQUENCE; Schema: geane_sheet; Owner: -
--

CREATE SEQUENCE geane_sheet.login_attempts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: patient_chart_entries; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.patient_chart_entries (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    kind text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    data jsonb NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT patient_chart_entries_data_check CHECK ((jsonb_typeof(data) = 'object'::text)),
    CONSTRAINT patient_chart_entries_data_check1 CHECK ((octet_length((data)::text) <= 3000000)),
    CONSTRAINT patient_chart_entries_kind_check CHECK ((kind = ANY (ARRAY['identity'::text, 'appointment'::text, 'budget'::text, 'document'::text, 'planning'::text, 'procedure-detail'::text, 'combo-session'::text, 'contract'::text, 'patient-document'::text, 'signature-session'::text, 'image-authorization'::text, 'fiscal-note'::text, 'payment-promise'::text, 'relationship-preferences'::text, 'relationship-tag'::text, 'relationship-loyalty'::text, 'relationship-referral'::text, 'relationship-survey'::text, 'relationship-automation'::text, 'relationship-cashback'::text, 'relationship-complaint'::text, 'relationship-interaction'::text, 'relationship-opportunity'::text]))),
    CONSTRAINT patient_chart_entries_version_check CHECK ((version > 0))
);


--
-- Name: patient_chart_requests; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.patient_chart_requests (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    operation text NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: patient_merges; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.patient_merges (
    id uuid NOT NULL,
    canonical_id uuid NOT NULL,
    alias_ids uuid[] NOT NULL,
    fingerprint text NOT NULL,
    approved_phone text NOT NULL,
    reason text NOT NULL,
    actor_name text NOT NULL,
    before_state jsonb NOT NULL,
    after_state jsonb NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: people; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.people (
    id uuid NOT NULL,
    identity_name text NOT NULL,
    identity_phone text DEFAULT ''::text NOT NULL,
    primary_record_id uuid,
    action_record_id uuid,
    version integer DEFAULT 1 NOT NULL,
    decision_type text,
    decision_signature text,
    decision_reason text DEFAULT ''::text NOT NULL,
    snoozed_until date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pipeline_stage text DEFAULT 'Não iniciada'::text NOT NULL,
    owner_id uuid,
    commercial_result text,
    commercial_result_reason text DEFAULT ''::text NOT NULL,
    commercial_result_at timestamp with time zone,
    patient_pause jsonb,
    appointment_state text,
    appointment_date date,
    appointment_note text DEFAULT ''::text NOT NULL,
    appointment_updated_at timestamp with time zone,
    appointment_review_key text,
    contact_review jsonb,
    merged_into uuid,
    CONSTRAINT patient_alias_not_self CHECK (((merged_into IS NULL) OR (merged_into <> id)))
);


--
-- Name: records; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.records (
    id uuid NOT NULL,
    source_id text,
    source_row integer,
    cells jsonb NOT NULL,
    original_cells jsonb,
    archived boolean DEFAULT false NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    next_action text DEFAULT ''::text NOT NULL,
    next_action_on date,
    next_action_done boolean DEFAULT false NOT NULL,
    merged_into uuid,
    next_action_context jsonb,
    person_id uuid,
    list_assignment jsonb,
    CONSTRAINT maintenance_merge_not_self CHECK (((merged_into IS NULL) OR (merged_into <> id))),
    CONSTRAINT next_action_has_description CHECK (((length(btrim(next_action)) > 0) OR ((next_action_on IS NULL) AND (NOT next_action_done)))),
    CONSTRAINT records_cells_check CHECK (((jsonb_typeof(cells) = 'array'::text) AND (jsonb_array_length(cells) = 6))),
    CONSTRAINT records_list_assignment_check CHECK (((list_assignment IS NULL) OR ((jsonb_typeof(list_assignment) = 'object'::text) AND (list_assignment ? 'source_id'::text))))
);


--
-- Name: relationship_appointments; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_appointments (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    quote_id uuid,
    procedure_id uuid,
    scheduled_on date NOT NULL,
    procedure_name text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_appointments_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'completed'::text, 'cancelled'::text])))
);


--
-- Name: relationship_cadences; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_cadences (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    kind text NOT NULL,
    procedure_id uuid,
    quote_id uuid,
    started_on date,
    first_sent_on date,
    first_sent_at timestamp with time zone,
    last_sent_on date,
    last_sent_at timestamp with time zone,
    initial_completed_on date,
    last_response_on date,
    status text DEFAULT 'active'::text NOT NULL,
    response text,
    manual_resume_on date,
    appointment_on date,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_cadences_kind_check CHECK ((kind = ANY (ARRAY['interested'::text, 'quote'::text, 'procedure'::text, 'reactivation'::text, 'manual'::text]))),
    CONSTRAINT relationship_cadences_status_check CHECK ((status = ANY (ARRAY['active'::text, 'paused'::text, 'completed'::text, 'cancelled'::text])))
);


--
-- Name: relationship_events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_events (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    kind text NOT NULL,
    task_id uuid,
    cadence_id uuid,
    procedure_id uuid,
    quote_id uuid,
    actor_id uuid,
    actor_name text DEFAULT 'Acesso aberto'::text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: relationship_procedures; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_procedures (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    procedure_key text NOT NULL,
    performed_on date NOT NULL,
    maintenance_on date,
    amount numeric,
    notes text DEFAULT ''::text NOT NULL,
    manual_steps jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_procedures_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT relationship_procedures_procedure_key_check CHECK ((procedure_key = ANY (ARRAY['botox'::text, 'filler'::text, 'biostimulator'::text, 'cleansing'::text, 'peeling'::text, 'microneedling'::text, 'hair'::text, 'other'::text]))),
    CONSTRAINT relationship_procedures_status_check CHECK ((status = ANY (ARRAY['active'::text, 'cancelled'::text])))
);


--
-- Name: relationship_profiles; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_profiles (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    version integer DEFAULT 0 NOT NULL,
    category_override text,
    lost boolean DEFAULT false NOT NULL,
    contact_preference text DEFAULT 'allowed'::text NOT NULL,
    club_botox boolean DEFAULT false NOT NULL,
    club_skin boolean DEFAULT false NOT NULL,
    total_spent numeric,
    spent_procedure_total_at_override numeric DEFAULT 0 NOT NULL,
    last_contact_on date,
    last_response_on date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_profiles_category_override_check CHECK ((category_override = ANY (ARRAY['active'::text, 'overdue'::text, 'inactive'::text, 'interested'::text, 'lost'::text]))),
    CONSTRAINT relationship_profiles_check CHECK ((id = person_id)),
    CONSTRAINT relationship_profiles_contact_preference_check CHECK ((contact_preference = ANY (ARRAY['allowed'::text, 'no_interest'::text, 'do_not_contact'::text]))),
    CONSTRAINT relationship_profiles_spent_procedure_total_at_override_check CHECK ((spent_procedure_total_at_override >= (0)::numeric)),
    CONSTRAINT relationship_profiles_total_spent_check CHECK ((total_spent >= (0)::numeric))
);


--
-- Name: relationship_quotes; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_quotes (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    procedure_key text,
    procedure_name text NOT NULL,
    amount numeric NOT NULL,
    presented_on date NOT NULL,
    presented_at timestamp with time zone,
    notes text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_quotes_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT relationship_quotes_status_check CHECK ((status = ANY (ARRAY['open'::text, 'scheduled'::text, 'closed'::text, 'lost'::text])))
);


--
-- Name: relationship_requests; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_requests (
    id uuid NOT NULL,
    person_id uuid NOT NULL,
    operation text NOT NULL,
    fingerprint text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: relationship_tasks; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.relationship_tasks (
    id uuid NOT NULL,
    cadence_id uuid NOT NULL,
    person_id uuid NOT NULL,
    procedure_id uuid,
    quote_id uuid,
    version integer DEFAULT 1 NOT NULL,
    step_key text NOT NULL,
    step_index integer DEFAULT 0 NOT NULL,
    scheduled_on date,
    scheduled_at timestamp with time zone,
    status text DEFAULT 'pending'::text NOT NULL,
    sent_on date,
    sent_at timestamp with time zone,
    message text DEFAULT ''::text NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    response text,
    response_on date,
    response_notes text DEFAULT ''::text NOT NULL,
    next_scheduled_on date,
    legacy_record_id uuid,
    legacy_signature text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_tasks_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'cancelled'::text])))
);


--
-- Name: sources; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.sources (
    id text NOT NULL,
    filename text NOT NULL,
    sha256 text NOT NULL,
    encoding text NOT NULL,
    headers jsonb NOT NULL,
    raw_rows jsonb NOT NULL,
    original_base64 text NOT NULL,
    row_count integer NOT NULL,
    populated_count integer NOT NULL,
    blank_count integer NOT NULL,
    imported_at timestamp with time zone DEFAULT now(),
    sheet_name text,
    file_kind text DEFAULT 'csv'::text NOT NULL,
    file_sha256 text,
    sheet_position integer DEFAULT 100 NOT NULL,
    sheet_meta jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: workflow_events; Type: TABLE; Schema: geane_sheet; Owner: -
--

CREATE TABLE geane_sheet.workflow_events (
    id uuid NOT NULL,
    person_id uuid,
    record_id uuid,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id uuid,
    actor_name text
);


--
-- Name: access_events access_events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.access_events
    ADD CONSTRAINT access_events_pkey PRIMARY KEY (id);


--
-- Name: access_users access_users_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.access_users
    ADD CONSTRAINT access_users_pkey PRIMARY KEY (id);


--
-- Name: access_users access_users_username_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.access_users
    ADD CONSTRAINT access_users_username_key UNIQUE (username);


--
-- Name: backup_runs backup_runs_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.backup_runs
    ADD CONSTRAINT backup_runs_pkey PRIMARY KEY (id);


--
-- Name: campaign_events campaign_events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_events
    ADD CONSTRAINT campaign_events_pkey PRIMARY KEY (id);


--
-- Name: campaign_recipients campaign_recipients_campaign_id_person_id_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_recipients
    ADD CONSTRAINT campaign_recipients_campaign_id_person_id_key UNIQUE (campaign_id, person_id);


--
-- Name: campaign_recipients campaign_recipients_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_recipients
    ADD CONSTRAINT campaign_recipients_pkey PRIMARY KEY (id);


--
-- Name: campaign_requests campaign_requests_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_requests
    ADD CONSTRAINT campaign_requests_pkey PRIMARY KEY (id);


--
-- Name: campaigns campaigns_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaigns
    ADD CONSTRAINT campaigns_pkey PRIMARY KEY (id);


--
-- Name: clinic_catalog_events clinic_catalog_events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.clinic_catalog_events
    ADD CONSTRAINT clinic_catalog_events_pkey PRIMARY KEY (id);


--
-- Name: clinic_catalog clinic_catalog_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.clinic_catalog
    ADD CONSTRAINT clinic_catalog_pkey PRIMARY KEY (id);


--
-- Name: clinic_catalog_requests clinic_catalog_requests_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.clinic_catalog_requests
    ADD CONSTRAINT clinic_catalog_requests_pkey PRIMARY KEY (id);


--
-- Name: clinic_settings clinic_settings_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.clinic_settings
    ADD CONSTRAINT clinic_settings_pkey PRIMARY KEY (id);


--
-- Name: conversations conversations_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.conversations
    ADD CONSTRAINT conversations_pkey PRIMARY KEY (id);


--
-- Name: events events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);


--
-- Name: finance_events finance_events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_events
    ADD CONSTRAINT finance_events_pkey PRIMARY KEY (id);


--
-- Name: finance_items finance_items_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_items
    ADD CONSTRAINT finance_items_pkey PRIMARY KEY (id);


--
-- Name: finance_items finance_items_source_id_source_sheet_source_row_kind_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_items
    ADD CONSTRAINT finance_items_source_id_source_sheet_source_row_kind_key UNIQUE (source_id, source_sheet, source_row, kind);


--
-- Name: finance_requests finance_requests_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_requests
    ADD CONSTRAINT finance_requests_pkey PRIMARY KEY (id);


--
-- Name: finance_settings finance_settings_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_settings
    ADD CONSTRAINT finance_settings_pkey PRIMARY KEY (id);


--
-- Name: finance_sources finance_sources_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_sources
    ADD CONSTRAINT finance_sources_pkey PRIMARY KEY (id);


--
-- Name: finance_sources finance_sources_sha256_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_sources
    ADD CONSTRAINT finance_sources_sha256_key UNIQUE (sha256);


--
-- Name: patient_chart_entries patient_chart_entries_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.patient_chart_entries
    ADD CONSTRAINT patient_chart_entries_pkey PRIMARY KEY (id);


--
-- Name: patient_chart_requests patient_chart_requests_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.patient_chart_requests
    ADD CONSTRAINT patient_chart_requests_pkey PRIMARY KEY (id);


--
-- Name: patient_merges patient_merges_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.patient_merges
    ADD CONSTRAINT patient_merges_pkey PRIMARY KEY (id);


--
-- Name: people people_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (id);


--
-- Name: records records_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.records
    ADD CONSTRAINT records_pkey PRIMARY KEY (id);


--
-- Name: records records_source_id_source_row_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.records
    ADD CONSTRAINT records_source_id_source_row_key UNIQUE (source_id, source_row);


--
-- Name: relationship_appointments relationship_appointments_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_appointments
    ADD CONSTRAINT relationship_appointments_pkey PRIMARY KEY (id);


--
-- Name: relationship_cadences relationship_cadences_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_cadences
    ADD CONSTRAINT relationship_cadences_pkey PRIMARY KEY (id);


--
-- Name: relationship_events relationship_events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_events
    ADD CONSTRAINT relationship_events_pkey PRIMARY KEY (id);


--
-- Name: relationship_procedures relationship_procedures_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_procedures
    ADD CONSTRAINT relationship_procedures_pkey PRIMARY KEY (id);


--
-- Name: relationship_profiles relationship_profiles_person_id_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_profiles
    ADD CONSTRAINT relationship_profiles_person_id_key UNIQUE (person_id);


--
-- Name: relationship_profiles relationship_profiles_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_profiles
    ADD CONSTRAINT relationship_profiles_pkey PRIMARY KEY (id);


--
-- Name: relationship_quotes relationship_quotes_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_quotes
    ADD CONSTRAINT relationship_quotes_pkey PRIMARY KEY (id);


--
-- Name: relationship_requests relationship_requests_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_requests
    ADD CONSTRAINT relationship_requests_pkey PRIMARY KEY (id);


--
-- Name: relationship_tasks relationship_tasks_cadence_id_step_key_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_cadence_id_step_key_key UNIQUE (cadence_id, step_key);


--
-- Name: relationship_tasks relationship_tasks_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_pkey PRIMARY KEY (id);


--
-- Name: sources sources_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.sources
    ADD CONSTRAINT sources_pkey PRIMARY KEY (id);


--
-- Name: sources sources_sha256_key; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.sources
    ADD CONSTRAINT sources_sha256_key UNIQUE (sha256);


--
-- Name: workflow_events workflow_events_pkey; Type: CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.workflow_events
    ADD CONSTRAINT workflow_events_pkey PRIMARY KEY (id);


--
-- Name: backup_runs_date_status; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX backup_runs_date_status ON geane_sheet.backup_runs USING btree (created_at DESC, status);


--
-- Name: campaign_event_history; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX campaign_event_history ON geane_sheet.campaign_events USING btree (campaign_id, created_at, id);


--
-- Name: campaign_recipient_queue; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX campaign_recipient_queue ON geane_sheet.campaign_recipients USING btree (campaign_id, removed, created_at, id);


--
-- Name: finance_installment_offer_owner_unique; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX finance_installment_offer_owner_unique ON geane_sheet.finance_items USING btree (((data ->> 'financeOfferKey'::text))) WHERE ((kind = 'installment'::text) AND (NOT archived) AND ((data ->> 'financeOfferKey'::text) IS NOT NULL));


--
-- Name: one_daily_complete_backup; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX one_daily_complete_backup ON geane_sheet.backup_runs USING btree (day) WHERE ((mode = 'daily'::text) AND (status = ANY (ARRAY['running'::text, 'complete'::text])));


--
-- Name: patient_chart_contract_procedure; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX patient_chart_contract_procedure ON geane_sheet.patient_chart_entries USING btree (person_id, ((data ->> 'procedureId'::text))) WHERE ((kind = 'contract'::text) AND (data ? 'procedureId'::text) AND (NOT archived));


--
-- Name: patient_chart_identity; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX patient_chart_identity ON geane_sheet.patient_chart_entries USING btree (person_id) WHERE ((kind = 'identity'::text) AND (NOT archived));


--
-- Name: patient_chart_one_botox_club; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX patient_chart_one_botox_club ON geane_sheet.patient_chart_entries USING btree (person_id) WHERE ((kind = 'planning'::text) AND ((data ->> 'mode'::text) = 'botox-club'::text) AND ((data ->> 'status'::text) <> 'cancelled'::text) AND (NOT archived));


--
-- Name: patient_chart_person; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX patient_chart_person ON geane_sheet.patient_chart_entries USING btree (person_id, kind, archived);


--
-- Name: patient_chart_procedure; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX patient_chart_procedure ON geane_sheet.patient_chart_entries USING btree (person_id, ((data ->> 'procedureId'::text))) WHERE ((kind = 'procedure-detail'::text) AND (NOT archived));


--
-- Name: people_merged_into; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX people_merged_into ON geane_sheet.people USING btree (merged_into) WHERE (merged_into IS NOT NULL);


--
-- Name: relationship_cadences_person; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX relationship_cadences_person ON geane_sheet.relationship_cadences USING btree (person_id, status);


--
-- Name: relationship_events_person; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX relationship_events_person ON geane_sheet.relationship_events USING btree (person_id, created_at);


--
-- Name: relationship_legacy_task; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX relationship_legacy_task ON geane_sheet.relationship_tasks USING btree (legacy_record_id, legacy_signature) WHERE (legacy_record_id IS NOT NULL);


--
-- Name: relationship_procedure_cadence; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX relationship_procedure_cadence ON geane_sheet.relationship_cadences USING btree (procedure_id) WHERE (kind = 'procedure'::text);


--
-- Name: relationship_procedures_person; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX relationship_procedures_person ON geane_sheet.relationship_procedures USING btree (person_id, performed_on);


--
-- Name: relationship_quote_cadence; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE UNIQUE INDEX relationship_quote_cadence ON geane_sheet.relationship_cadences USING btree (quote_id) WHERE (kind = 'quote'::text);


--
-- Name: relationship_quotes_person; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX relationship_quotes_person ON geane_sheet.relationship_quotes USING btree (person_id, status);


--
-- Name: relationship_tasks_queue; Type: INDEX; Schema: geane_sheet; Owner: -
--

CREATE INDEX relationship_tasks_queue ON geane_sheet.relationship_tasks USING btree (status, scheduled_on, person_id);


--
-- Name: conversations attach_actor; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER attach_actor BEFORE INSERT ON geane_sheet.conversations FOR EACH ROW EXECUTE FUNCTION geane_sheet.attach_actor();


--
-- Name: workflow_events attach_actor; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER attach_actor BEFORE INSERT ON geane_sheet.workflow_events FOR EACH ROW EXECUTE FUNCTION geane_sheet.attach_actor();


--
-- Name: records audit_record; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER audit_record AFTER INSERT OR UPDATE ON geane_sheet.records FOR EACH ROW EXECUTE FUNCTION geane_sheet.audit_record();


--
-- Name: relationship_procedures chart_contract_realization_sync; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER chart_contract_realization_sync AFTER UPDATE OF performed_on ON geane_sheet.relationship_procedures FOR EACH ROW EXECUTE FUNCTION geane_sheet.sync_chart_contract_realization();


--
-- Name: finance_items finance_installment_context_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER finance_installment_context_guard BEFORE INSERT OR UPDATE ON geane_sheet.finance_items FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_finance_installment_context();


--
-- Name: finance_items finance_installment_offer_owner_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER finance_installment_offer_owner_guard BEFORE INSERT OR UPDATE ON geane_sheet.finance_items FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_finance_installment_offer_owner();


--
-- Name: finance_items finance_installment_progress_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER finance_installment_progress_guard AFTER UPDATE ON geane_sheet.finance_items FOR EACH ROW EXECUTE FUNCTION geane_sheet.after_finance_installment_progress();


--
-- Name: finance_items finance_patient_owner_lock; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER finance_patient_owner_lock BEFORE INSERT OR UPDATE ON geane_sheet.finance_items FOR EACH ROW EXECUTE FUNCTION geane_sheet.lock_finance_patient_owner();


--
-- Name: patient_chart_entries finance_protocol_owner_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER finance_protocol_owner_guard BEFORE DELETE OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_finance_protocol_owner();


--
-- Name: records link_person; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER link_person BEFORE INSERT ON geane_sheet.records FOR EACH ROW EXECUTE FUNCTION geane_sheet.link_person();


--
-- Name: campaign_recipients patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.campaign_recipients FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: finance_items patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.finance_items FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: patient_chart_entries patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: records patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.records FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: relationship_appointments patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.relationship_appointments FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: relationship_cadences patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.relationship_cadences FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: relationship_procedures patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.relationship_procedures FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: relationship_profiles patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.relationship_profiles FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: relationship_quotes patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.relationship_quotes FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: relationship_tasks patient_alias_write; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_alias_write BEFORE INSERT OR UPDATE ON geane_sheet.relationship_tasks FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_patient_alias_write();


--
-- Name: patient_chart_entries patient_chart_botox_club_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_chart_botox_club_guard BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_botox_club();


--
-- Name: patient_chart_entries patient_chart_combo_sessions_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_chart_combo_sessions_guard BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_chart_combo_sessions();


--
-- Name: patient_chart_entries patient_chart_contract_links_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_chart_contract_links_guard BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_chart_contract_links();


--
-- Name: patient_chart_entries patient_chart_numbered_sessions_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_chart_numbered_sessions_guard BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_chart_numbered_sessions();


--
-- Name: patient_chart_entries patient_chart_proposal_links_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_chart_proposal_links_guard BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_chart_proposal_links();


--
-- Name: patient_chart_entries patient_chart_session_chronology_guard; Type: TRIGGER; Schema: geane_sheet; Owner: -
--

CREATE TRIGGER patient_chart_session_chronology_guard BEFORE INSERT OR UPDATE ON geane_sheet.patient_chart_entries FOR EACH ROW EXECUTE FUNCTION geane_sheet.guard_chart_session_chronology();


--
-- Name: campaign_events campaign_events_campaign_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_events
    ADD CONSTRAINT campaign_events_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES geane_sheet.campaigns(id);


--
-- Name: campaign_events campaign_events_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_events
    ADD CONSTRAINT campaign_events_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: campaign_events campaign_events_recipient_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_events
    ADD CONSTRAINT campaign_events_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES geane_sheet.campaign_recipients(id);


--
-- Name: campaign_recipients campaign_recipients_campaign_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_recipients
    ADD CONSTRAINT campaign_recipients_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES geane_sheet.campaigns(id);


--
-- Name: campaign_recipients campaign_recipients_merged_into_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_recipients
    ADD CONSTRAINT campaign_recipients_merged_into_fkey FOREIGN KEY (merged_into) REFERENCES geane_sheet.campaign_recipients(id);


--
-- Name: campaign_recipients campaign_recipients_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_recipients
    ADD CONSTRAINT campaign_recipients_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: campaign_requests campaign_requests_campaign_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.campaign_requests
    ADD CONSTRAINT campaign_requests_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES geane_sheet.campaigns(id);


--
-- Name: clinic_catalog_events clinic_catalog_events_catalog_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.clinic_catalog_events
    ADD CONSTRAINT clinic_catalog_events_catalog_id_fkey FOREIGN KEY (catalog_id) REFERENCES geane_sheet.clinic_catalog(id);


--
-- Name: clinic_catalog_requests clinic_catalog_requests_catalog_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.clinic_catalog_requests
    ADD CONSTRAINT clinic_catalog_requests_catalog_id_fkey FOREIGN KEY (catalog_id) REFERENCES geane_sheet.clinic_catalog(id);


--
-- Name: conversations conversations_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.conversations
    ADD CONSTRAINT conversations_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: conversations conversations_record_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.conversations
    ADD CONSTRAINT conversations_record_id_fkey FOREIGN KEY (record_id) REFERENCES geane_sheet.records(id);


--
-- Name: events events_record_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.events
    ADD CONSTRAINT events_record_id_fkey FOREIGN KEY (record_id) REFERENCES geane_sheet.records(id);


--
-- Name: finance_events finance_events_item_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_events
    ADD CONSTRAINT finance_events_item_id_fkey FOREIGN KEY (item_id) REFERENCES geane_sheet.finance_items(id);


--
-- Name: finance_items finance_items_source_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.finance_items
    ADD CONSTRAINT finance_items_source_id_fkey FOREIGN KEY (source_id) REFERENCES geane_sheet.finance_sources(id);


--
-- Name: patient_chart_entries patient_chart_entries_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.patient_chart_entries
    ADD CONSTRAINT patient_chart_entries_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: patient_chart_requests patient_chart_requests_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.patient_chart_requests
    ADD CONSTRAINT patient_chart_requests_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: patient_merges patient_merges_canonical_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.patient_merges
    ADD CONSTRAINT patient_merges_canonical_id_fkey FOREIGN KEY (canonical_id) REFERENCES geane_sheet.people(id);


--
-- Name: people people_merged_into_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.people
    ADD CONSTRAINT people_merged_into_fkey FOREIGN KEY (merged_into) REFERENCES geane_sheet.people(id);


--
-- Name: records records_merged_into_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.records
    ADD CONSTRAINT records_merged_into_fkey FOREIGN KEY (merged_into) REFERENCES geane_sheet.records(id);


--
-- Name: records records_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.records
    ADD CONSTRAINT records_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: records records_source_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.records
    ADD CONSTRAINT records_source_id_fkey FOREIGN KEY (source_id) REFERENCES geane_sheet.sources(id);


--
-- Name: relationship_appointments relationship_appointments_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_appointments
    ADD CONSTRAINT relationship_appointments_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_appointments relationship_appointments_procedure_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_appointments
    ADD CONSTRAINT relationship_appointments_procedure_id_fkey FOREIGN KEY (procedure_id) REFERENCES geane_sheet.relationship_procedures(id);


--
-- Name: relationship_appointments relationship_appointments_quote_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_appointments
    ADD CONSTRAINT relationship_appointments_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES geane_sheet.relationship_quotes(id);


--
-- Name: relationship_cadences relationship_cadences_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_cadences
    ADD CONSTRAINT relationship_cadences_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_cadences relationship_cadences_procedure_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_cadences
    ADD CONSTRAINT relationship_cadences_procedure_id_fkey FOREIGN KEY (procedure_id) REFERENCES geane_sheet.relationship_procedures(id);


--
-- Name: relationship_cadences relationship_cadences_quote_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_cadences
    ADD CONSTRAINT relationship_cadences_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES geane_sheet.relationship_quotes(id);


--
-- Name: relationship_events relationship_events_cadence_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_events
    ADD CONSTRAINT relationship_events_cadence_id_fkey FOREIGN KEY (cadence_id) REFERENCES geane_sheet.relationship_cadences(id);


--
-- Name: relationship_events relationship_events_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_events
    ADD CONSTRAINT relationship_events_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_events relationship_events_procedure_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_events
    ADD CONSTRAINT relationship_events_procedure_id_fkey FOREIGN KEY (procedure_id) REFERENCES geane_sheet.relationship_procedures(id);


--
-- Name: relationship_events relationship_events_quote_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_events
    ADD CONSTRAINT relationship_events_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES geane_sheet.relationship_quotes(id);


--
-- Name: relationship_events relationship_events_task_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_events
    ADD CONSTRAINT relationship_events_task_id_fkey FOREIGN KEY (task_id) REFERENCES geane_sheet.relationship_tasks(id);


--
-- Name: relationship_procedures relationship_procedures_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_procedures
    ADD CONSTRAINT relationship_procedures_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_profiles relationship_profiles_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_profiles
    ADD CONSTRAINT relationship_profiles_id_fkey FOREIGN KEY (id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_profiles relationship_profiles_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_profiles
    ADD CONSTRAINT relationship_profiles_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_quotes relationship_quotes_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_quotes
    ADD CONSTRAINT relationship_quotes_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_requests relationship_requests_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_requests
    ADD CONSTRAINT relationship_requests_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_tasks relationship_tasks_cadence_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_cadence_id_fkey FOREIGN KEY (cadence_id) REFERENCES geane_sheet.relationship_cadences(id);


--
-- Name: relationship_tasks relationship_tasks_legacy_record_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_legacy_record_id_fkey FOREIGN KEY (legacy_record_id) REFERENCES geane_sheet.records(id);


--
-- Name: relationship_tasks relationship_tasks_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: relationship_tasks relationship_tasks_procedure_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_procedure_id_fkey FOREIGN KEY (procedure_id) REFERENCES geane_sheet.relationship_procedures(id);


--
-- Name: relationship_tasks relationship_tasks_quote_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.relationship_tasks
    ADD CONSTRAINT relationship_tasks_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES geane_sheet.relationship_quotes(id);


--
-- Name: workflow_events workflow_events_person_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.workflow_events
    ADD CONSTRAINT workflow_events_person_id_fkey FOREIGN KEY (person_id) REFERENCES geane_sheet.people(id);


--
-- Name: workflow_events workflow_events_record_id_fkey; Type: FK CONSTRAINT; Schema: geane_sheet; Owner: -
--

ALTER TABLE ONLY geane_sheet.workflow_events
    ADD CONSTRAINT workflow_events_record_id_fkey FOREIGN KEY (record_id) REFERENCES geane_sheet.records(id);


--
-- Name: access_events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.access_events ENABLE ROW LEVEL SECURITY;

--
-- Name: access_users; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.access_users ENABLE ROW LEVEL SECURITY;

--
-- Name: access_events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.access_events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: access_users backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.access_users TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: campaign_events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.campaign_events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: campaign_recipients backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.campaign_recipients TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: campaign_requests backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.campaign_requests TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: campaigns backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.campaigns TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: clinic_catalog backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.clinic_catalog TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: clinic_catalog_events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.clinic_catalog_events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: clinic_catalog_requests backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.clinic_catalog_requests TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: clinic_settings backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.clinic_settings TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: conversations backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.conversations TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: finance_events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.finance_events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: finance_items backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.finance_items TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: finance_requests backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.finance_requests TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: finance_settings backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.finance_settings TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: finance_sources backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.finance_sources TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: patient_chart_entries backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.patient_chart_entries TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: patient_chart_requests backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.patient_chart_requests TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: patient_merges backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.patient_merges TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: people backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.people TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: records backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.records TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_appointments backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_appointments TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_cadences backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_cadences TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_procedures backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_procedures TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_profiles backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_profiles TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_quotes backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_quotes TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_requests backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_requests TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: relationship_tasks backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.relationship_tasks TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: sources backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.sources TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: workflow_events backend_only; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_only ON geane_sheet.workflow_events TO geane_backend USING (true) WITH CHECK (true);


--
-- Name: backup_runs backend_read; Type: POLICY; Schema: geane_sheet; Owner: -
--

CREATE POLICY backend_read ON geane_sheet.backup_runs FOR SELECT TO geane_backend USING (true);


--
-- Name: backup_runs; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.backup_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.campaign_events ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_recipients; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.campaign_recipients ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_requests; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.campaign_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: campaigns; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.campaigns ENABLE ROW LEVEL SECURITY;

--
-- Name: clinic_catalog; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.clinic_catalog ENABLE ROW LEVEL SECURITY;

--
-- Name: clinic_catalog_events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.clinic_catalog_events ENABLE ROW LEVEL SECURITY;

--
-- Name: clinic_catalog_requests; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.clinic_catalog_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: clinic_settings; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.clinic_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: conversations; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.conversations ENABLE ROW LEVEL SECURITY;

--
-- Name: events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.events ENABLE ROW LEVEL SECURITY;

--
-- Name: finance_events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.finance_events ENABLE ROW LEVEL SECURITY;

--
-- Name: finance_items; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.finance_items ENABLE ROW LEVEL SECURITY;

--
-- Name: finance_requests; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.finance_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: finance_settings; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.finance_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: finance_sources; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.finance_sources ENABLE ROW LEVEL SECURITY;

--
-- Name: patient_chart_entries; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.patient_chart_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: patient_chart_requests; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.patient_chart_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: patient_merges; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.patient_merges ENABLE ROW LEVEL SECURITY;

--
-- Name: people; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.people ENABLE ROW LEVEL SECURITY;

--
-- Name: records; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.records ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_appointments; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_appointments ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_cadences; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_cadences ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_events ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_procedures; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_procedures ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_profiles; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_quotes; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_quotes ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_requests; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: relationship_tasks; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.relationship_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: sources; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.sources ENABLE ROW LEVEL SECURITY;

--
-- Name: workflow_events; Type: ROW SECURITY; Schema: geane_sheet; Owner: -
--

ALTER TABLE geane_sheet.workflow_events ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA geane_sheet; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA geane_sheet TO geane_backend;


--
-- Name: FUNCTION actor_id_setting(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.actor_id_setting() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.actor_id_setting() TO geane_backend;


--
-- Name: FUNCTION after_finance_installment_progress(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.after_finance_installment_progress() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.after_finance_installment_progress() TO geane_backend;


--
-- Name: FUNCTION apply_campaign(op text, b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_campaign(op text, b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_campaign(op text, b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_chart_contract(op text, b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_chart_contract(op text, b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_chart_contract(op text, b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_chart_contract_price(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_chart_contract_price(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_chart_contract_price(b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_chart_proposal_contract(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_chart_proposal_contract(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_chart_proposal_contract(b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_chart_proposal_group(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_chart_proposal_group(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_chart_proposal_group(b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_clinic_catalog(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_clinic_catalog(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_clinic_catalog(b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_finance(op text, b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_finance(op text, b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_finance(op text, b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_finance_correction(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_finance_correction(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_finance_correction(b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_operations(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_operations(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_operations(b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_patient_chart(op text, b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_patient_chart(op text, b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_patient_chart(op text, b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_relationship(op text, b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_relationship(op text, b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_relationship(op text, b jsonb) TO geane_backend;


--
-- Name: FUNCTION apply_workflow(op text, b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.apply_workflow(op text, b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.apply_workflow(op text, b jsonb) TO geane_backend;


--
-- Name: FUNCTION attach_actor(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.attach_actor() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.attach_actor() TO geane_backend;


--
-- Name: FUNCTION audit_record(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.audit_record() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.audit_record() TO geane_backend;


--
-- Name: FUNCTION contract_removed_quote_data(entry_data jsonb, entry_id text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.contract_removed_quote_data(entry_data jsonb, entry_id text) FROM PUBLIC;


--
-- Name: FUNCTION delete_patient_with_links(target uuid, expected_version integer); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.delete_patient_with_links(target uuid, expected_version integer) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.delete_patient_with_links(target uuid, expected_version integer) TO geane_backend;


--
-- Name: FUNCTION finance_installment_offer_key(payload jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.finance_installment_offer_key(payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.finance_installment_offer_key(payload jsonb) TO geane_backend;


--
-- Name: FUNCTION guard_botox_club(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_botox_club() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_botox_club() TO geane_backend;


--
-- Name: FUNCTION guard_chart_combo_sessions(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_chart_combo_sessions() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_chart_combo_sessions() TO geane_backend;


--
-- Name: FUNCTION guard_chart_contract_links(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_chart_contract_links() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_chart_contract_links() TO geane_backend;


--
-- Name: FUNCTION guard_chart_numbered_sessions(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_chart_numbered_sessions() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_chart_numbered_sessions() TO geane_backend;


--
-- Name: FUNCTION guard_chart_proposal_links(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_chart_proposal_links() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_chart_proposal_links() TO geane_backend;


--
-- Name: FUNCTION guard_chart_session_chronology(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_chart_session_chronology() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_chart_session_chronology() TO geane_backend;


--
-- Name: FUNCTION guard_finance_installment_context(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_finance_installment_context() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_finance_installment_context() TO geane_backend;


--
-- Name: FUNCTION guard_finance_installment_offer_owner(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_finance_installment_offer_owner() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_finance_installment_offer_owner() TO geane_backend;


--
-- Name: FUNCTION guard_finance_protocol_owner(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_finance_protocol_owner() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_finance_protocol_owner() TO geane_backend;


--
-- Name: FUNCTION guard_patient_alias_write(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.guard_patient_alias_write() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.guard_patient_alias_write() TO geane_backend;


--
-- Name: FUNCTION identity_name(v text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.identity_name(v text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.identity_name(v text) TO geane_backend;


--
-- Name: FUNCTION identity_phone(v text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.identity_phone(v text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.identity_phone(v text) TO geane_backend;


--
-- Name: FUNCTION link_person(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.link_person() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.link_person() TO geane_backend;


--
-- Name: FUNCTION lock_finance_patient_owner(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.lock_finance_patient_owner() FROM PUBLIC;


--
-- Name: FUNCTION merge_patients(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.merge_patients(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.merge_patients(b jsonb) TO geane_backend;


--
-- Name: FUNCTION patient_canonical_id(person uuid); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.patient_canonical_id(person uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.patient_canonical_id(person uuid) TO geane_backend;


--
-- Name: FUNCTION patient_merge_phone(value text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.patient_merge_phone(value text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.patient_merge_phone(value text) TO geane_backend;


--
-- Name: FUNCTION patient_merge_snapshot(ids uuid[]); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.patient_merge_snapshot(ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.patient_merge_snapshot(ids uuid[]) TO geane_backend;


--
-- Name: FUNCTION patient_snapshot_person(rows jsonb, person uuid); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.patient_snapshot_person(rows jsonb, person uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.patient_snapshot_person(rows jsonb, person uuid) TO geane_backend;


--
-- Name: FUNCTION proposal_quote_amount(d jsonb, item_id text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.proposal_quote_amount(d jsonb, item_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.proposal_quote_amount(d jsonb, item_id text) TO geane_backend;


--
-- Name: FUNCTION reconcile_finance_botox_holds(ledger_id uuid, actor text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.reconcile_finance_botox_holds(ledger_id uuid, actor text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.reconcile_finance_botox_holds(ledger_id uuid, actor text) TO geane_backend;


--
-- Name: FUNCTION recovery_capture(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.recovery_capture() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.recovery_capture() TO geane_backend;


--
-- Name: FUNCTION recovery_dry_run(snapshot jsonb, target_schema text, keep_schema boolean); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.recovery_dry_run(snapshot jsonb, target_schema text, keep_schema boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.recovery_dry_run(snapshot jsonb, target_schema text, keep_schema boolean) TO geane_backend;


--
-- Name: FUNCTION recovery_finish(run_id uuid, details jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.recovery_finish(run_id uuid, details jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.recovery_finish(run_id uuid, details jsonb) TO geane_backend;


--
-- Name: FUNCTION recovery_start(backup_day date, backup_mode text, actor uuid, actor_label text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.recovery_start(backup_day date, backup_mode text, actor uuid, actor_label text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.recovery_start(backup_day date, backup_mode text, actor uuid, actor_label text) TO geane_backend;


--
-- Name: FUNCTION relationship_insert_task(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.relationship_insert_task(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.relationship_insert_task(b jsonb) TO geane_backend;


--
-- Name: FUNCTION remove_chart_budget(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.remove_chart_budget(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.remove_chart_budget(b jsonb) TO geane_backend;


--
-- Name: FUNCTION remove_chart_contract(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.remove_chart_contract(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.remove_chart_contract(b jsonb) TO geane_backend;


--
-- Name: FUNCTION remove_unsigned_patient_documents(b jsonb); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.remove_unsigned_patient_documents(b jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.remove_unsigned_patient_documents(b jsonb) TO geane_backend;


--
-- Name: FUNCTION source_day(v text); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.source_day(v text) FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.source_day(v text) TO geane_backend;


--
-- Name: FUNCTION sync_chart_contract_realization(); Type: ACL; Schema: geane_sheet; Owner: -
--

REVOKE ALL ON FUNCTION geane_sheet.sync_chart_contract_realization() FROM PUBLIC;
GRANT ALL ON FUNCTION geane_sheet.sync_chart_contract_realization() TO geane_backend;


--
-- Name: TABLE access_events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.access_events TO geane_backend;


--
-- Name: TABLE access_users; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.access_users TO geane_backend;


--
-- Name: TABLE backup_runs; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT ON TABLE geane_sheet.backup_runs TO geane_backend;


--
-- Name: TABLE campaign_events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.campaign_events TO geane_backend;


--
-- Name: TABLE campaign_recipients; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.campaign_recipients TO geane_backend;


--
-- Name: TABLE campaign_requests; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.campaign_requests TO geane_backend;


--
-- Name: TABLE campaigns; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.campaigns TO geane_backend;


--
-- Name: TABLE clinic_catalog; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.clinic_catalog TO geane_backend;


--
-- Name: TABLE clinic_catalog_events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.clinic_catalog_events TO geane_backend;


--
-- Name: TABLE clinic_catalog_requests; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.clinic_catalog_requests TO geane_backend;


--
-- Name: TABLE clinic_settings; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.clinic_settings TO geane_backend;


--
-- Name: TABLE conversations; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.conversations TO geane_backend;


--
-- Name: TABLE events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.events TO geane_backend;


--
-- Name: TABLE finance_events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.finance_events TO geane_backend;


--
-- Name: TABLE finance_items; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.finance_items TO geane_backend;


--
-- Name: TABLE finance_requests; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.finance_requests TO geane_backend;


--
-- Name: TABLE finance_settings; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.finance_settings TO geane_backend;


--
-- Name: TABLE finance_sources; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.finance_sources TO geane_backend;


--
-- Name: TABLE patient_chart_entries; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.patient_chart_entries TO geane_backend;


--
-- Name: TABLE patient_chart_requests; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.patient_chart_requests TO geane_backend;


--
-- Name: TABLE patient_merges; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.patient_merges TO geane_backend;


--
-- Name: TABLE people; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.people TO geane_backend;


--
-- Name: TABLE records; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.records TO geane_backend;


--
-- Name: TABLE relationship_appointments; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_appointments TO geane_backend;


--
-- Name: TABLE relationship_cadences; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_cadences TO geane_backend;


--
-- Name: TABLE relationship_events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_events TO geane_backend;


--
-- Name: TABLE relationship_procedures; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_procedures TO geane_backend;


--
-- Name: TABLE relationship_profiles; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_profiles TO geane_backend;


--
-- Name: TABLE relationship_quotes; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_quotes TO geane_backend;


--
-- Name: TABLE relationship_requests; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_requests TO geane_backend;


--
-- Name: TABLE relationship_tasks; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.relationship_tasks TO geane_backend;


--
-- Name: TABLE sources; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.sources TO geane_backend;


--
-- Name: TABLE workflow_events; Type: ACL; Schema: geane_sheet; Owner: -
--

GRANT SELECT,INSERT ON TABLE geane_sheet.workflow_events TO geane_backend;


--
-- PostgreSQL database dump complete
--

\unrestrict kWtdd3EMZUgQcC33YYaYHw6LyCwDUKaS79XHMPqMuklngjbkPC8ZyKlDXT2IpgE

