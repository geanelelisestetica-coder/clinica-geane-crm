import {randomUUID} from 'node:crypto';
import {checksum,normalizePatientIntake,validateCells,validateNextAction} from './core.js';
import {buildWorkflow,validDay,validateRoutine,OUTCOMES,messageDraft,isPositiveReactivation} from './workflow.js';
import {clinicToday} from './suggestions.js';
import {readPatientAliasContext} from './patient-deduplication.js';
import {CRM_STAGES} from './crm-stages.js';
const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const json=v=>JSON.parse(JSON.stringify(v));
function actorFields(actor=null,name=''){const id=typeof actor==='object'&&actor?actor.id||actor.actorId:actor;return {actorId:uuid(id)?id:null,actorName:typeof actor==='object'&&actor?actor.name||actor.actorName||'':String(name||'')};}
export function workflowQueries(db,{limited=false}={}){return limited?[
 db`SELECT p.*,p.snoozed_until::text AS snoozed_until,coalesce(c.conversation_count,0)::int AS conversation_count,coalesce(c.activity_count,0)::int AS activity_count FROM geane_sheet.people p LEFT JOIN(SELECT person_id,count(*) FILTER(WHERE outcome<>'contact_updated') AS conversation_count,count(*) FILTER(WHERE outcome='contact_updated') AS activity_count FROM geane_sheet.conversations GROUP BY person_id)c ON c.person_id=p.id ORDER BY p.id`,
 db`SELECT c.*,c.occurred_on::text AS occurred_on,c.next_contact_on::text AS next_contact_on,c.appointment_on::text AS appointment_on FROM geane_sheet.people p CROSS JOIN LATERAL((SELECT * FROM geane_sheet.conversations x WHERE x.person_id=p.id AND x.outcome<>'contact_updated' ORDER BY x.occurred_on DESC,x.created_at DESC LIMIT 11) UNION ALL(SELECT * FROM geane_sheet.conversations x WHERE x.person_id=p.id AND x.outcome='contact_updated' ORDER BY x.occurred_on DESC,x.created_at DESC LIMIT 1)) c`,
 db`SELECT DISTINCT ON(person_id) *,(created_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS local_day FROM geane_sheet.workflow_events WHERE kind='action_saved' AND created_at>=((now() AT TIME ZONE 'America/Sao_Paulo')::date::timestamp AT TIME ZONE 'America/Sao_Paulo') AND created_at<(((now() AT TIME ZONE 'America/Sao_Paulo')::date+1)::timestamp AT TIME ZONE 'America/Sao_Paulo') ORDER BY person_id,created_at DESC`,
 db`SELECT * FROM geane_sheet.clinic_settings WHERE id=1`
 ]:[db`SELECT *,snoozed_until::text AS snoozed_until FROM geane_sheet.people ORDER BY id`,db`SELECT *,occurred_on::text AS occurred_on,next_contact_on::text AS next_contact_on,appointment_on::text AS appointment_on FROM geane_sheet.conversations ORDER BY geane_sheet.conversations.occurred_on DESC,created_at DESC`,db`SELECT *,(created_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS local_day FROM geane_sheet.workflow_events ORDER BY created_at DESC`,db`SELECT * FROM geane_sheet.clinic_settings WHERE id=1`];}
export async function readWorkflow(db,{full=false}={}){const [sources,records,people,conversations,workflowEvents,settings]=json(await db.transaction([
 db`SELECT id,filename,sha256,encoding,headers,row_count,populated_count,blank_count,imported_at,sheet_name,file_kind,file_sha256,sheet_position,sheet_meta-'nonemptyCells' AS sheet_meta FROM geane_sheet.sources ORDER BY sheet_position,imported_at`,
 db`SELECT id,source_id,source_row,list_assignment,cells,original_cells,archived,version,created_at,updated_at,next_action,next_action_on::text AS next_action_on,next_action_done,next_action_context,merged_into,person_id FROM geane_sheet.records ORDER BY source_row NULLS LAST,created_at`,...workflowQueries(db,{limited:!full})
 ],{isolationLevel:'RepeatableRead',readOnly:true}));const state={sources,rawRecords:records,people,conversations,workflowEvents,setting:settings[0],history_complete:full};return {...state,...buildWorkflow({...state,records},clinicToday())};}
export function listPayload(state,headers){return {sources:state.sources,lists:state.lists,records:state.records,relatedRecords:state.rawRecords.filter(r=>r.merged_into),headers,suggestionsFor:state.today,suggestionVersion:'workflow-1',workflow:{profiles:state.profiles,routine:state.routine,settingsVersion:state.settingsVersion,today:state.today,queue:state.queue,dashboard:state.dashboard}};}
export async function patientHistory(db,id,options={}){if(!uuid(id))fail('Contato inválido.');const [row]=await db`SELECT person_id FROM geane_sheet.records WHERE id=${id}::uuid`;if(!row)fail('Contato não encontrado.',404);const {personIds}=await readPatientAliasContext(db,row.person_id);if(!personIds.length)fail('Paciente não encontrado.',404);
 if(options.limit!==undefined||options.offset!==undefined){const limit=options.limit??100,offset=options.offset??0;if(!Number.isInteger(limit)||limit<1||limit>250||!Number.isInteger(offset)||offset<0)fail('Paginação inválida.');const page=json(await db`SELECT item,entry_type FROM(SELECT to_jsonb(e)||jsonb_build_object('source_id',r.source_id,'merged_into',r.merged_into) AS item,'record'::text AS entry_type,e.occurred_at AS at,e.id::text AS tie FROM geane_sheet.events e JOIN geane_sheet.records r ON r.id=e.record_id WHERE r.person_id=ANY(${personIds}::uuid[]) UNION ALL SELECT to_jsonb(c),CASE WHEN c.outcome='contact_updated' THEN 'activity' ELSE 'conversation' END,c.created_at,c.id::text FROM geane_sheet.conversations c WHERE c.person_id=ANY(${personIds}::uuid[]) UNION ALL SELECT to_jsonb(w),CASE WHEN w.kind='decision' THEN 'decision' ELSE 'workflow' END,w.created_at,w.id::text FROM geane_sheet.workflow_events w WHERE w.person_id=ANY(${personIds}::uuid[]) AND w.kind IN('decision','stage_changed','owner_changed','commercial_result_changed','review')) history ORDER BY at DESC,tie DESC LIMIT ${limit} OFFSET ${offset}`);return page.map(({item,entry_type})=>historyEntry(item,entry_type));}
 const [changes,conversations,decisions]=json(await db.transaction([
 db`SELECT e.*,r.source_id,r.merged_into FROM geane_sheet.events e JOIN geane_sheet.records r ON r.id=e.record_id WHERE r.person_id=ANY(${personIds}::uuid[]) ORDER BY e.occurred_at DESC,e.id DESC`,
 db`SELECT *,occurred_on::text AS occurred_on,next_contact_on::text AS next_contact_on,appointment_on::text AS appointment_on FROM geane_sheet.conversations WHERE person_id=ANY(${personIds}::uuid[]) ORDER BY geane_sheet.conversations.occurred_on DESC,created_at DESC`,
 db`SELECT * FROM geane_sheet.workflow_events WHERE person_id=ANY(${personIds}::uuid[]) AND kind IN('decision','stage_changed','owner_changed','commercial_result_changed','review') ORDER BY created_at DESC`
 ],{isolationLevel:'RepeatableRead',readOnly:true}));
 return [...changes.map(e=>historyEntry(e,'record')),...conversations.map(e=>historyEntry(e,e.outcome==='contact_updated'?'activity':'conversation')),...decisions.map(e=>historyEntry(e,e.kind==='decision'?'decision':'workflow'))].sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at));}
function historyEntry(e,entry_type){return {...e,entry_type,occurred_at:e.occurred_at||e.created_at,action:entry_type==='record'?e.action:['conversation','activity'].includes(entry_type)?OUTCOMES[e.outcome]:e.kind==='stage_changed'?'Etapa do Kanban alterada':e.kind==='owner_changed'?'Responsável alterado':e.kind==='commercial_result_changed'?'Resultado comercial registrado':e.kind==='review'?'Conferência registrada':e.payload.type==='resume'?'Sugestão reativada':e.payload.type==='dismissed'?'Sugestão dispensada':'Retorno adiado'};}
async function apply(db,operation,body){const [row]=await db`SELECT geane_sheet.apply_workflow(${operation},${JSON.stringify(body)}::jsonb) AS result`;return row.result;}
const profileFor=(state,id,{allowAliases=false}={})=>{let record=state.records.find(r=>r.id===id);if(!record&&allowAliases){const original=state.rawRecords?.find(r=>r.id===id),profile=original&&state.profiles.find(p=>p.id===original.person_id);record=profile&&state.records.find(r=>r.id===profile.primary_record_id);}const profile=record&&state.profiles.find(p=>p.id===record.person_id);if(!profile)fail('Paciente não encontrado.',404);return {record,profile};};

function patientIntakeQuery(db, personId, intake, actor, identity, fields={}) {
 const payload = {
  personId, id: identity?.id ?? randomUUID(), version: identity?.version ?? 0,
  kind: 'identity', data: {...identity?.data, ...fields, intake: {...identity?.data?.intake, ...intake}},
  requestId: randomUUID(), eventId: randomUUID(), ...actor,
 };
 return db`SELECT geane_sheet.apply_patient_chart('patient-chart-save', ${JSON.stringify({...payload, fingerprint: checksum(JSON.stringify(payload))})}::jsonb) AS result`;
}

export async function createPatient(db, body, actor = null, actorName = '') {
 if (!validateCells(body.cells) || !body.cells.some(value => value.trim())) fail('Preencha pelo menos um campo.');
 const next = body.nextAction ?? {description: '', date: null, done: false};
 if (!validateNextAction(next)) fail('Confira a descrição e a data da próxima ação.');
 const enriched = Object.hasOwn(body, 'crmStage') || Object.hasOwn(body, 'intake') || Object.hasOwn(body, 'contactPreference');
 const stage = enriched ? CRM_STAGES.find(item => item.id === (body.crmStage ?? 'new')) : null;
 const intake = Object.hasOwn(body, 'intake') ? normalizePatientIntake(body.intake) : {};
 const contactPreference = Object.hasOwn(body, 'contactPreference') ? body.contactPreference : 'allowed';
 if (enriched) {
  if (!body.cells[1].trim() || body.cells[1].length > 200) fail('Informe o nome da paciente.');
  if (!stage) fail('Escolha uma fase válida do CRM.');
  if (!intake) fail('Confira a origem e os dados de contato da paciente.');
  if (!['allowed', 'no_interest', 'do_not_contact'].includes(contactPreference)) fail('Escolha uma preferência de contato válida.');
  if (next.description.trim() && (stage.id === 'lost' || contactPreference !== 'allowed')) fail('A fase ou a preferência de contato não permite planejar o primeiro retorno.');
 }
 const source = body.sourceId || null;
 if (source) {
  const rows = await db`SELECT id FROM geane_sheet.sources WHERE id=${source}`;
  if (!rows.length) fail('Lista de origem não encontrada.');
 }

 const id = randomUUID(), actorInfo = actorFields(actor, actorName);
 const changes = [
  db`SELECT set_config('geane.actor_id', ${actorInfo.actorId ?? ''}, true), set_config('geane.actor_name', ${actorInfo.actorName}, true)`,
  db`INSERT INTO geane_sheet.records(id, source_id, cells, next_action, next_action_on, next_action_done)
    VALUES(${id}::uuid, ${source}, ${JSON.stringify(body.cells)}::jsonb, ${next.description}, ${next.date}::date, ${next.done}) RETURNING id`,
 ];
 if (enriched) {
  // A new person shares the record UUID. If the insert attached to an existing
  // person, the stage RPC fails and rolls back the entire registration.
  const phase = {personId: id, recordId: id, stage: stage.label, eventId: randomUUID(), ...actorInfo};
  changes.push(db`SELECT geane_sheet.apply_workflow('stage', ${JSON.stringify(phase)}::jsonb) AS result`);
  if (contactPreference !== 'allowed') {
   const preference = {personId: id, personVersion: 0, contactPreference, eventId: randomUUID(), ...actorInfo};
   changes.push(db`SELECT geane_sheet.apply_relationship('profile', ${JSON.stringify(preference)}::jsonb) AS result`);
  }
  if (Object.values(intake).some(Boolean)) changes.push(patientIntakeQuery(db, id, intake, actorInfo));
 }
 try {
  await db.transaction(changes);
 } catch (error) {
  if (enriched && error.code === 'P0002') fail('Já existe uma ficha com esse nome e telefone. Abra a ficha existente para atualizar os dados.', 409);
  throw error;
 }
 return (await readWorkflow(db)).records.find(record => record.id === id);
}

export async function updatePatient(db,body,actor=null,actorName=''){if(!uuid(body.id)||!Number.isInteger(body.version)||!validateCells(body.cells)||typeof body.archived!=='boolean')fail('Registro inválido.');if(body.nextAction!==undefined&&!validateNextAction(body.nextAction))fail('Confira a descrição e a data da próxima ação.');if(body.pipelineStage!==undefined&&(typeof body.pipelineStage!=='string'||body.pipelineStage.length>200))fail('Etapa inválida.');
 if((body.pipelineStage!==undefined||body.stageExplicit===true||Object.hasOwn(body,'sourceId'))&&!Number.isInteger(body.personVersion))fail('Atualize a ficha antes de mudar a fase ou a lista do paciente.');
 if(Object.hasOwn(body,'sourceId')&&body.sourceId!==null&&(typeof body.sourceId!=='string'||!body.sourceId||body.sourceId.length>200))fail('Escolha uma lista válida.');
 const state=await readWorkflow(db),{record,profile}=profileFor(state,body.id);let context=null;
 if(body.sourceId!==undefined&&body.sourceId!==null&&!state.sources.some(source=>source.id===body.sourceId))fail('Lista não encontrada. Atualize a ficha e escolha uma lista disponível.');
 if(body.nextAction?.suggestionRule){const a=profile.action,n=body.nextAction;if(a?.origin==='suggestion'&&a.rule===n.suggestionRule&&a.description===n.description&&a.on===n.date)context=a;}
 const {intake: suppliedIntake, chartIdentity, intakeVersion, ...recordChanges} = body;
 const actorInfo = actorFields(actor, actorName);
 const payload = {...recordChanges, recordId: body.id, personId: profile.id, personVersion: body.personVersion ?? profile.version, eventId: randomUUID(), context, ...actorInfo};
 let intakeChange, identity;
 if (Object.hasOwn(body, 'intake') || Object.hasOwn(body, 'chartIdentity')) {
  const intake = Object.hasOwn(body, 'intake') ? normalizePatientIntake(suppliedIntake) : {};
  if (!intake) fail('Confira a origem e os dados de contato da paciente.');
  if (!Number.isInteger(intakeVersion) || intakeVersion < 0) fail('Atualize a ficha antes de salvar os dados de contato.', 409);
  [identity] = await db`SELECT id, version, data FROM geane_sheet.patient_chart_entries
    WHERE person_id=${profile.id}::uuid AND kind='identity' AND NOT archived`;
  if ((identity?.version ?? 0) !== intakeVersion) fail('Os dados da ficha mudaram em outra janela. Atualize antes de salvar.', 409);
  let fields={};
  if(Object.hasOwn(body,'chartIdentity')){
   if(!chartIdentity||typeof chartIdentity!=='object'||Array.isArray(chartIdentity)||Object.keys(chartIdentity).some(key=>!['cpf','birthDate','status'].includes(key)))fail('Confira os dados de identificação da paciente.');
   const {validateChartData}=await import('./patient-chart.js');
   const normalized=validateChartData('identity',{...identity?.data,...chartIdentity});
   fields={cpf:normalized.cpf,birthDate:normalized.birthDate,status:normalized.status};
  }
  const intakeChanged=Object.entries(intake).some(([key,value])=>value!==(identity?.data?.intake?.[key]??''));
  const identityChanged=Object.entries(fields).some(([key,value])=>value!==identity?.data?.[key]);
  if(intakeChanged||identityChanged)intakeChange=patientIntakeQuery(db,profile.id,intake,actorInfo,identity,fields);
 }
 if (intakeChange) {
  try {
   await db.transaction([
    db`SELECT geane_sheet.apply_workflow('update', ${JSON.stringify(payload)}::jsonb) AS result`,
    intakeChange,
   ]);
  } catch (error) {
   if (!identity && error.code === '23505') fail('Os dados da ficha mudaram em outra janela. Atualize antes de salvar.', 409);
   throw error;
  }
 } else await apply(db, 'update', payload);
 return (await readWorkflow(db)).records.find(r=>r.id===record.id);
}
export async function workflowRoute(db,action,request,url,actor=null,actorName=''){
 if(!action.startsWith('workflow-'))return null;
 const read=['workflow-person','workflow-message'].includes(action);if(request.method!==(read?'GET':'POST'))fail('Método não permitido.',405);
 const state=await readWorkflow(db);
 if(read){const {record,profile}=profileFor(state,url.searchParams.get('id'),{allowAliases:true});if(action==='workflow-message')return messageDraft(profile,record,state.routine);return {profile,records:state.records.filter(r=>r.person_id===profile.id),history:await patientHistory(db,record.id)};}
 const body=await request.json();
 if(action==='workflow-settings'){if(!validateRoutine(body.value)||!Number.isInteger(body.version))fail('Confira os limites, intervalos e dias de atendimento.');return apply(db,'settings',{value:{...body.value,...(state.setting?.value?.relationshipPlanning?{relationshipPlanning:state.setting.value.relationshipPlanning}:{})},version:body.version,eventId:randomUUID(),...actorFields(actor,actorName)});}
 const {record,profile}=profileFor(state,body.recordId);
 if(!Number.isInteger(body.personVersion))fail('Atualize a ficha antes de salvar.');
 const base={recordId:record.id,personId:profile.id,personVersion:body.personVersion,eventId:randomUUID(),...actorFields(actor,actorName)};
 if(action==='workflow-stage'){if(typeof body.stage!=='string'||body.stage.length>200)fail('Etapa inválida.');await apply(db,'stage',{...base,stage:body.stage});return (await readWorkflow(db)).records.find(r=>r.id===record.id);}
 if(action==='workflow-owner'){if(body.ownerId!==null&&!uuid(body.ownerId))fail('Responsável inválido.');await apply(db,'owner',{...base,ownerId:body.ownerId});return (await readWorkflow(db)).records.find(r=>r.id===record.id);}
 if(action==='workflow-result'){if(![null,'won','lost'].includes(body.result)||typeof body.reason!=='string'||body.reason.length>2000||body.result==='lost'&&!body.reason.trim())fail('Informe um resultado comercial válido e o motivo quando houver perda.');await apply(db,'result',{...base,result:body.result,reason:body.reason});return (await readWorkflow(db)).records.find(r=>r.id===record.id);}
 if(action==='workflow-contact'){
 if(!uuid(body.id)||!Object.hasOwn(OUTCOMES,body.outcome)||!['WhatsApp','Telefone','Presencial','Outro'].includes(body.channel)||typeof body.note!=='string'||body.note.length>10000||!validDay(body.occurredOn)||body.occurredOn>state.today)fail('Informe o resultado, o canal e uma data de conversa válida até hoje.');
 const next=body.nextContactOn||null,appointment=body.appointmentOn||null,custom=body.customAction||'';
 if([next,appointment].some(d=>d&&(!validDay(d)||d<body.occurredOn))||typeof custom!=='string'||custom.length>2000)fail('As datas combinadas devem ser válidas e posteriores à conversa.');
 if(body.outcome!=='scheduled'&&appointment)fail('Informe o agendamento apenas para o resultado Agendou.');
 if(body.outcome==='contact_updated'&&(next||appointment||custom))fail('Atualização cadastral não define uma nova ação nem um agendamento. Registre apenas a atividade administrativa.');
 if(['no_interest','waiting'].includes(body.outcome)&&custom)fail('Registre a espera sem programar outra abordagem no campo de ação.');
 const normalized={id:body.id,...base,outcome:body.outcome,channel:body.channel,note:body.note,occurredOn:body.occurredOn,nextContactOn:next,appointmentOn:appointment,customAction:custom,positiveReactivation:isPositiveReactivation(body.outcome,body.note)};normalized.fingerprint=checksum(JSON.stringify({recordId:record.id,outcome:normalized.outcome,channel:normalized.channel,note:normalized.note,occurredOn:normalized.occurredOn,nextContactOn:next,appointmentOn:appointment,customAction:custom}));return apply(db,'contact',normalized);
 }
 if(action==='workflow-decision'){
 if(!['snoozed','dismissed','resume'].includes(body.type)||typeof body.reason!=='string'||body.reason.length>2000||body.type!=='resume'&&!body.reason.trim())fail('Informe o motivo da decisão.');
 if(body.type==='snoozed'&&(!validDay(body.until)||body.until<=state.today))fail('Escolha uma data de retomada depois de hoje.');
 if(body.type!=='resume'&&body.signature!==profile.signature)fail('O contexto mudou. Atualize a sugestão antes de decidir.',409);
 return apply(db,'decision',{...base,type:body.type,reason:body.reason,until:body.type==='snoozed'?body.until:null,signature:profile.signature});
 }fail('Operação não encontrada.',404);
}
