import {isRemovedBudget,isRemovedBudgetEvent} from './proposals.js';
import {cadenceOffer,relationshipOffer,interestOffers,interestDeclined,normalizeOffer} from './relationship-offers.js';
import {readClinicSettings} from './clinic-settings-repository.js';
import {findClinicCatalogItem} from './clinic-settings.js';
import {importedOfferSourcesForRecords,matchImportedOffers} from './imported-offer-matching.js';
import {resolvePatientId,patientAliasIds,readPatientAliasContext} from './patient-deduplication.js';
import {createHash,randomUUID,timingSafeEqual} from 'node:crypto';
import {checksum} from './core.js';
import {readWorkflow,patientHistory} from './workflow-repository.js';
import {clinicToday} from './suggestions.js';
import {validDay} from './workflow.js';
import {buildRelationshipState,procedurePlanForCatalog,cadenceOverrideForProcedure,nextCadenceTask,personalizeMessage,currentRelationshipProcedures,isExpiredRelationshipTask} from './relationship-engine.js';
import {financeReceiptIdentity,financeSavePayload} from './finance-repository.js';
import {buildFinanceState} from './finance-engine.js';
import {projectFinancialItems,patientFinancialState} from './integration.js';
import {CRM_STAGES,classifyCrmStage} from './crm-stages.js';
import {extractAgendaCatalog,isAgendaCatalogRow,legacyAppointmentWithOverlay} from './agenda.js';
import {relationshipSettingsRoute,isRelationshipSettingsCatalogRow} from './relationship-settings-repository.js';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const normalize=value=>JSON.parse(JSON.stringify(value));
const categories=['active','overdue','inactive','interested','lost'];
const relationshipOfferLabel=offer=>({botox:'Botox',filler:'Preenchimento',biostimulator:'Bioestimulador',cleansing:'Limpeza de pele',peeling:'Peeling',microneedling:'Microagulhamento',hair:'Capilar'}[offer]??(String(offer??'').startsWith('name:')?offer.slice(5):'Oferta definida pela clínica'));
const procedureKeys=['botox','filler','biostimulator','cleansing','peeling','microneedling','hair','other'];
export const RESPOND_OUTCOMES=['scheduled','interested','wait','no_interest','do_not_contact','no_response','satisfied','clinical_complaint'];
export const RESPOND_OUTCOME_LABELS={scheduled:'Agendou',interested:'Continua interessado',wait:'Pediu para aguardar',no_interest:'Não tem interesse',do_not_contact:'Não quer mais contato',no_response:'Sem resposta',satisfied:'Está satisfeita',clinical_complaint:'Relatou queixa clínica'};
/** Decisão de planejamento de um resultado de contato, sem tocar no banco.
 * No pós-procedimento, agendar e encerrar a oferta não fazem sentido na
 * etapa de acompanhamento: o próximo passo segue o plano do procedimento
 * (advancePlan), em vez de pausar a cadência. */
export function planRespondOutcome({kind,outcome,date}={}){
  if(!RESPOND_OUTCOMES.includes(outcome))return {allowed:false,reason:'Escolha o resultado da resposta.'};
  if(kind==='procedure'&&['scheduled','no_interest'].includes(outcome))return {allowed:false,reason:'No pós-procedimento, registre apenas o acompanhamento — sem resposta, satisfação ou queixa clínica — sem agendar nem encerrar a oferta por aqui.'};
  const resume=Boolean(date)&&!(kind==='procedure'&&['no_response','satisfied','clinical_complaint'].includes(outcome));
  const advancePlan=kind==='procedure'&&(['no_response','satisfied','clinical_complaint'].includes(outcome)||(outcome==='interested'&&!date));
  return {allowed:true,resume,advancePlan};
}
const has=(value,key)=>Object.hasOwn(value,key);
const text=(value,max=2000,required=false)=>typeof value==='string'&&value.length<=max&&(!required||value.trim().length>=2);
const amount=value=>value===null||typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=99999999999;
const day=value=>value===null||validDay(value);
const integer=value=>Number.isInteger(value)&&value>=0;
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
export const relationshipFingerprint=(operation,body)=>checksum(JSON.stringify(stable({operation,body})));
const profileDefault=person=>({id:person.id,person_id:person.id,version:0,category_override:null,lost:false,contact_preference:person.patient_pause?.outcome==='no_interest'?'no_interest':'allowed',club_botox:false,club_skin:false,total_spent:null,spent_procedure_total_at_override:0,last_contact_on:null,last_response_on:null});
const sourceSignature=record=>checksum(JSON.stringify([record.next_action,record.next_action_on||null,record.next_action_done]));
export const RELATIONSHIP_TABLES={relationshipProfiles:'relationship_profiles',relationshipProcedures:'relationship_procedures',relationshipQuotes:'relationship_quotes',relationshipCadences:'relationship_cadences',relationshipTasks:'relationship_tasks',relationshipEvents:'relationship_events',relationshipAppointments:'relationship_appointments',relationshipRequests:'relationship_requests'};
const PLANNING_RELEASE_START='2026-10-26';
const ALIGNMENT_RELEASE_START='2026-10-27';
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const createdDay=value=>validDay(value)?value:instant(value)?clinicToday(new Date(value)):null;
export function relationshipPlanningBaseline(legacy={}){
  const saved=legacy.setting?.value?.relationshipPlanning||{};
  return {version:2,startedOn:validDay(saved.startedOn)?saved.startedOn:PLANNING_RELEASE_START,startedAt:instant(saved.startedAt),skipBeforeOn:ALIGNMENT_RELEASE_START,legacyTaskRebases:saved.legacyTaskRebases&&typeof saved.legacyTaskRebases==='object'?saved.legacyTaskRebases:{}};
}
function fixedPlanningPayload(planning,entity={},payload={}){
  const {schedule_anchor_on,schedule_anchor_at,schedule_start_step,start_step,...kept}=payload;
  const cutoff=validDay(kept.schedule_skip_before_on)?kept.schedule_skip_before_on:[planning.skipBeforeOn||ALIGNMENT_RELEASE_START,createdDay(entity.created_at)].filter(Boolean).sort().at(-1);
  return {...kept,schedule_skip_before_on:cutoff};
}
export function relationshipCadenceForPlanning(cadence,planning,{tasks=[],events=[],procedure,quote,lastContactOn}={}){
  if(!['procedure','quote','interested','reactivation'].includes(cadence.kind))return cadence;
  // The existing RPC audits this server-built payload on each real action.
  // Its first factual origin remains stable when a later send updates the
  // patient's last contact, including cadences created before this release.
  const recorded=events.filter(event=>event.cadence_id===cadence.id&&String(event.kind).startsWith('task:')).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))).map(event=>event.payload?.request?.cadencePayload).find(payload=>validDay(payload?.schedule_origin_on)&&validDay(payload?.schedule_skip_before_on));
  const payload=fixedPlanningPayload(planning,cadence,{...cadence.payload,...(recorded?{schedule_origin_on:recorded.schedule_origin_on,schedule_skip_before_on:recorded.schedule_skip_before_on}:{})});
  const realInitial=tasks.find(task=>task.cadence_id===cadence.id&&task.status==='sent'&&task.step_key==='D0')?.sent_on;
  const origin=payload.schedule_origin_on||procedure?.performed_on||quote?.presented_on||realInitial||((cadence.payload?.schedule_anchor_on&&validDay(lastContactOn))?lastContactOn:null)||cadence.started_on||cadence.first_sent_on||lastContactOn;
  return {...cadence,payload:{...payload,...(validDay(origin)?{schedule_origin_on:origin}:{})}};
}
export function relationshipLegacyScheduledOn(record,planning){
  const rebase=planning.legacyTaskRebases[record.id];
  return record.next_action_on&&record.next_action_on<planning.startedOn&&rebase?.signature===sourceSignature(record)&&validDay(rebase.scheduledOn)&&rebase.scheduledOn>=planning.startedOn?rebase.scheduledOn:record.next_action_on||null;
}

export async function readRelationshipSnapshot(db){
  const values=await db.transaction(Object.values(RELATIONSHIP_TABLES).map(table=>db.query(`SELECT * FROM geane_sheet.${table} ORDER BY id`)),{readOnly:true,isolationLevel:'RepeatableRead'});
  return Object.fromEntries(Object.keys(RELATIONSHIP_TABLES).map((key,index)=>[key,normalize(values[index])]));
}

function legacyTasks(legacy,data,profiles,planning){
  const tasks=[],cadences=[];
  for(const original of legacy.profiles){
    const profile=profiles.find(row=>row.person_id===original.id);
    if(original.archived||profile?.lost||profile?.contact_preference==='do_not_contact')continue;
    const owner=legacy.records.find(record=>record.person_id===original.id&&record.id===original.action?.record_id&&record.next_action?.trim()&&!record.next_action_done&&!record.archived);
    if(!owner)continue;
    const signature=sourceSignature(owner);
    if(data.tasks.some(task=>task.legacy_record_id===owner.id&&task.legacy_signature===signature))continue;
    const cadenceId='legacy-cadence:'+owner.id;
    cadences.push({id:cadenceId,person_id:original.id,kind:'manual',status:'active',payload:{legacy:true},version:0});
    tasks.push({id:'legacy:'+owner.id,cadence_id:cadenceId,person_id:original.id,kind:'manual',step_key:'manual',step_index:0,scheduled_on:relationshipLegacyScheduledOn(owner,planning),status:'pending',message:'',reason:owner.next_action,version:owner.version,legacy_record_id:owner.id,legacy_signature:signature,virtual_type:'legacy',record_id:owner.id,person_version:profile?.version||0});
  }
  return {tasks,cadences};
}

// Limpeza única do backlog (correção da Geane, 13/12/2026): só as tarefas
// antigas acumuladas (dia de envio até 11/12/2026) ganham um evento
// 'task:expired' no histórico da paciente — registro do que foi encerrado,
// sem apagar nada e sem tocar em recebíveis, renovações ou tarefas de hoje
// em diante. Idempotente: tarefa que já tem o evento não ganha outro.
// A exibição não depende disto (o motor expira na leitura); se o registro
// falhar, o estado continua correto e a próxima leitura tenta de novo.
export async function expireOverdueTasksInDatabase(db,{today=clinicToday(),tasks=null,events=null,actorName='Sistema'}={}){
 const savedTasks=tasks??await db`SELECT id,person_id,cadence_id,procedure_id,scheduled_on::text AS scheduled_on,status,step_key FROM geane_sheet.relationship_tasks WHERE status='pending' AND scheduled_on<${today}::date ORDER BY scheduled_on,id`;
 const overdue=(savedTasks||[]).filter(task=>isExpiredRelationshipTask(task,today)&&uuid(task.id)&&uuid(task.person_id));
 if(!overdue.length)return {expired:0,taskIds:[]};
 const savedEvents=events??await db`SELECT task_id FROM geane_sheet.relationship_events WHERE kind='task:expired'`;
 const already=new Set((savedEvents||[]).map(event=>event.task_id));
 const pending=overdue.filter(task=>!already.has(task.id));
 if(!pending.length)return {expired:0,taskIds:[],alreadyExpired:overdue.length};
 const values=[],params=[];
 pending.forEach((task,index)=>{
  const base=index*7;
  values.push(`($${base+1}::uuid,$${base+2}::uuid,'task:expired',$${base+3}::uuid,$${base+4}::uuid,$${base+5}::uuid,$${base+6},$${base+7}::jsonb)`);
  params.push(randomUUID(),task.person_id,task.id,uuid(task.cadence_id)?task.cadence_id:null,uuid(task.procedure_id)?task.procedure_id:null,actorName,
   JSON.stringify({reason:'Tarefa antiga encerrada na limpeza do backlog de 13/12/2026.',scheduled_on:task.scheduled_on,expired_on:today,step_key:task.step_key||null}));
 });
 await db.query(`INSERT INTO geane_sheet.relationship_events(id,person_id,kind,task_id,cadence_id,procedure_id,actor_name,payload) VALUES ${values.join(',')}`,params);
 return {expired:pending.length,taskIds:pending.map(task=>task.id),alreadyExpired:overdue.length-pending.length};
}

// Agendamentos antigos (sem horário) com a sobreposição da Agenda
// mesclada: cancelamento/edição/reagendamento valem na leitura inteira
// (agenda, próximo atendimento, classificação), sem apagar a linha.
export function applyLegacyAppointmentOverlays(appointments=[],legacyOverlays={}){
 return (appointments||[]).map(row=>legacyAppointmentWithOverlay(row,legacyOverlays[row.id]));
}

export async function readRelationship(db,{today=clinicToday()}={}){
  const [legacy,rows]=await Promise.all([
    readWorkflow(db,{full:true}),
    db.transaction([
      db`SELECT *,last_contact_on::text AS last_contact_on,last_response_on::text AS last_response_on FROM geane_sheet.relationship_profiles ORDER BY id`,
      db`SELECT *,performed_on::text AS performed_on,maintenance_on::text AS maintenance_on FROM geane_sheet.relationship_procedures p ORDER BY p.performed_on,p.id`,
      db`SELECT *,presented_on::text AS presented_on FROM geane_sheet.relationship_quotes q ORDER BY q.presented_on,q.id`,
      db`SELECT *,started_on::text AS started_on,first_sent_on::text AS first_sent_on,last_sent_on::text AS last_sent_on,initial_completed_on::text AS initial_completed_on,last_response_on::text AS last_response_on,manual_resume_on::text AS manual_resume_on,appointment_on::text AS appointment_on FROM geane_sheet.relationship_cadences ORDER BY created_at,id`,
      db`SELECT *,scheduled_on::text AS scheduled_on,sent_on::text AS sent_on,response_on::text AS response_on,next_scheduled_on::text AS next_scheduled_on FROM geane_sheet.relationship_tasks ORDER BY created_at,id`,
      db`SELECT * FROM geane_sheet.relationship_events ORDER BY created_at,id`,
      db`SELECT *,scheduled_on::text AS scheduled_on FROM geane_sheet.relationship_appointments a ORDER BY a.scheduled_on,a.id`,
      db`SELECT id,person_id,kind,version,CASE WHEN kind='identity' THEN jsonb_build_object('intake',data->'intake','birthDate',data->'birthDate','confirmedPatient',data->'confirmedPatient','confirmedPatientSource',data->'confirmedPatientSource','confirmedPatientOn',data->'confirmedPatientOn') ELSE data END AS data,archived,created_at,updated_at FROM geane_sheet.patient_chart_entries WHERE kind IN ('identity','appointment','combo-session','procedure-detail','contract','planning','budget') ORDER BY created_at,id`,
      db`SELECT id,data,archived FROM geane_sheet.finance_items WHERE kind='installment' ORDER BY id`,
      db`SELECT id,version,data FROM geane_sheet.clinic_catalog ORDER BY id`,
    ],{readOnly:true,isolationLevel:'RepeatableRead'}),
  ]);
  const normalized=normalize(rows);
  try{await expireOverdueTasksInDatabase(db,{today,tasks:normalized[4],events:normalized[5]});}
  catch(error){console.error('expire_overdue_tasks_failed',{code:error?.code||'unknown'});}
  return buildRelationshipRepositoryState(legacy,normalized,{today});
}
export function buildRelationshipRepositoryState(legacy,rows,{today=clinicToday()}={}){
  const [savedProfiles,rawProcedures,quotes,originalCadences,savedTasks,events,appointments,chartEntries=[],installments=[],clinicCatalog=[]]=rows;
  const chartActivities=chartEntries.filter(entry=>entry.kind!=='identity');
  const identityByPatient=new Map(chartEntries.filter(entry=>entry.kind==='identity'&&!entry.archived).map(entry=>[entry.person_id,entry]));
  const lostStage=CRM_STAGES.find(stage=>stage.id==='lost').label;
  const procedures=rawProcedures.map(procedure=>{
    const metadata=chartActivities.find(entry=>entry.kind==='procedure-detail'&&!entry.archived&&entry.data?.procedureId===procedure.id)?.data??{};
    const catalogId=metadata.catalogId||metadata.pricing?.catalogId;
    return {...procedure,...(catalogId?{catalog_id:catalogId}:{}),offer_key:relationshipOffer({...procedure,catalogId,pricing:metadata.pricing}),region:metadata.region??''};
  });
  const planning=relationshipPlanningBaseline(legacy),savedCadences=originalCadences.map(cadence=>relationshipCadenceForPlanning(cadence,planning,{tasks:savedTasks,events,procedure:procedures.find(row=>row.id===cadence.procedure_id),quote:quotes.find(row=>row.id===cadence.quote_id),lastContactOn:savedProfiles.find(row=>row.person_id===cadence.person_id)?.last_contact_on||legacy.profiles.find(row=>row.id===cadence.person_id)?.last_contact_on}));
  const people=legacy.people.map(person=>{const old=legacy.profiles.find(row=>row.id===person.id);return {...person,name:old?.name||'',phone:old?.phone||'',last_contact_on:old?.last_contact_on||null,archived:old?.archived||false,notes:[...new Set((legacy.rawRecords??legacy.records).filter(record=>record.person_id===person.id).map(record=>record.cells[3]).filter(Boolean))].join('\n\n')};});
  const sourceEvents=[...events].sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))),lastPreference=new Map();
  for(const event of sourceEvents){const request=event.payload?.request||{},personId=resolvePatientId(people,event.person_id)??event.person_id;
    if(event.kind==='profile'&&(has(request,'specialOfferOnly')||has(request,'contactPreference')||request.categoryOverride==='lost'))lastPreference.set(personId,request.specialOfferOnly===true);
    if(event.kind==='task:respond'&&request.outcome==='do_not_contact')lastPreference.set(personId,false);
  }
  const profiles=people.map(person=>{const profile=savedProfiles.find(row=>row.person_id===person.id)||profileDefault(person);
    return profile.contact_preference==='no_interest'&&lastPreference.get(person.id)?{...profile,special_offer_only:true}:profile;});
  for(const cadence of savedCadences){const person=people.find(person=>person.id===cadence.person_id),record=legacy.records.find(record=>record.id===person?.primary_record_id)||legacy.records.find(record=>record.person_id===person?.id&&!record.merged_into),offer=cadenceOffer(cadence,{procedure:procedures.find(row=>row.id===cadence.procedure_id),quote:quotes.find(row=>row.id===cadence.quote_id),events,interest:null});if(offer)cadence.payload={...cadence.payload,offer_key:offer,offer_name:cadence.payload?.offer_name||relationshipOfferLabel(offer)};}
  const {agendaEvents,waitlist,legacyOverlays}=extractAgendaCatalog(clinicCatalog);
  const mergedAppointments=applyLegacyAppointmentOverlays(appointments,legacyOverlays);
  const data={people,records:legacy.rawRecords??legacy.records,profiles,procedures,quotes,cadences:savedCadences,tasks:savedTasks,identityEntries:chartEntries.filter(entry=>entry.kind==='identity'),events:events.map(event=>({...event,original_person_id:event.person_id,person_id:resolvePatientId(people,event.person_id)??event.person_id})),appointments:mergedAppointments,chartActivities:chartActivities.map(entry=>({...entry,original_person_id:entry.person_id,person_id:resolvePatientId(people,entry.person_id)??entry.person_id})),installments:installments.map(row=>row.data?.personId?{...row,data:{...row.data,originalPersonId:row.data.personId,personId:resolvePatientId(people,row.data.personId)??row.data.personId}}:row),clinicCatalog:clinicCatalog.filter(row=>!isAgendaCatalogRow(row.id)&&!isRelationshipSettingsCatalogRow(row.id)),agendaEvents,waitlist};
  for(const task of savedTasks.filter(task=>task.status==='pending'&&task.legacy_record_id)){
    const original=legacy.records.find(record=>record.id===task.legacy_record_id);
    if(!original||original.archived||original.next_action_done||sourceSignature(original)!==task.legacy_signature){const cadence=data.cadences.find(cadence=>cadence.id===task.cadence_id);if(cadence)cadence.status='cancelled';task.legacy_superseded=true;}
  }
  const old=legacyTasks(legacy,data,profiles,planning);
  data.tasks=[...savedTasks,...old.tasks];data.cadences=[...savedCadences,...old.cadences];
  let state=buildRelationshipState(data,today);
  const virtualTasks=[],virtualCadences=[];
  for(const patient of state.patients){
    const person=people.find(person=>person.id===(patient.person_id||patient.id)),profile=profiles.find(profile=>profile.person_id===person?.id);
    if(!person||person.archived||person.pipeline_stage===lostStage||profile.lost||profile.contact_preference!=='allowed')continue;
    const ownTasks=state.tasks.filter(task=>task.person_id===person.id&&task.status==='pending'&&task.can_message);
    const expiredTasks=state.tasks.filter(task=>task.person_id===person.id&&task.status==='expired');
    const blockingTasks=[...ownTasks,...expiredTasks];
    const ownCadences=data.cadences.filter(cadence=>cadence.person_id===person.id);
    const category=patient.category_id||patient.category?.id;
    const expired=currentRelationshipProcedures(patient.procedures,today).filter(procedure=>{const plan=procedurePlanForCatalog(procedure,clinicCatalog);return plan.maintenance_on&&plan.maintenance_on<=today;});
    for(const procedure of expired){
      const offer=relationshipOffer(procedure);if(!offer)continue;
      const related=ownCadences.filter(cadence=>cadence.payload?.offer_key===offer);
      if(related.some(cadence=>cadence.kind!=='procedure'&&(['active','paused'].includes(cadence.status)||cadence.response==='no_interest'))||blockingTasks.some(task=>task.offer_key===offer))continue;
      const sent=data.tasks.filter(task=>related.some(cadence=>cadence.id===task.cadence_id)&&task.status==='sent').map(task=>task.sent_on).filter(validDay).sort().at(-1);
      const origin=[procedurePlanForCatalog(procedure,clinicCatalog).maintenance_on,sent].filter(Boolean).sort().at(-1),cadenceId='offer-reactivation-cadence:'+procedure.id,payload={...fixedPlanningPayload(planning,procedure),offer_key:offer,offer_name:procedure.procedure_name||relationshipOfferLabel(offer),offer_procedure_id:procedure.id,offer_region:procedure.region||'',schedule_origin_on:origin},cadence={id:cadenceId,person_id:person.id,kind:'reactivation',status:'active',started_on:origin,version:0,payload};
      const first=nextCadenceTask(cadence,{tasks:[],profile,today,procedures:patient.procedures});if(!first)continue;
      virtualCadences.push(cadence);virtualTasks.push({...first,id:'offer-reactivation:'+procedure.id,cadence_id:cadenceId,person_id:person.id,kind:'reactivation',status:'pending',version:0,message:'',reason:'Retomar '+payload.offer_name+' · esta oferta mantém seu próprio retorno.',virtual_type:'reactivation',person_version:profile.version});
    }
    const interests=interestOffers(patient.interest),initialOffers=interests.length?interests:category==='interested'&&!interestDeclined(patient.interest)?[null]:[];
    for(const offer of initialOffers){
      if(offer?patient.procedures.some(procedure=>relationshipOffer(procedure)===offer&&!['cancelled','superseded'].includes(procedure.status)&&procedure.performed_on<=today)||ownCadences.some(cadence=>cadence.payload?.offer_key===offer)||blockingTasks.some(task=>!task.offer_key):blockingTasks.length||ownCadences.some(cadence=>['interested','quote','manual','reactivation'].includes(cadence.kind)))continue;
      const suffix=initialOffers.length===1?'':':'+offer,cadenceId=(category==='inactive'?'reactivation-cadence:':'initial-cadence:')+person.id+suffix;
      const hasHistory=validDay(patient.last_contact_on)&&patient.last_contact_on<=today,payload={...(hasHistory?{...fixedPlanningPayload(planning,person),schedule_origin_on:patient.last_contact_on}:{}),...(offer?{offer_key:offer,offer_name:relationshipOfferLabel(offer)}:{})},cadence={id:cadenceId,person_id:person.id,kind:category==='inactive'?'reactivation':'interested',status:'active',started_on:hasHistory?patient.last_contact_on:null,version:0,payload};
      virtualCadences.push(cadence);
      const first=hasHistory?nextCadenceTask(cadence,{tasks:[],profile,today}):{step_key:'D0',step_index:0,scheduled_on:null,payload:{manual_schedule:true}};
      if(first)virtualTasks.push({...first,id:'initial:'+person.id+suffix,cadence_id:cadenceId,person_id:person.id,kind:first.kind||'interested',status:'pending',version:0,message:'',reason:hasHistory?first.reason:'Primeiro contato: escolha o momento ou confirme quando a mensagem for enviada.',virtual_type:category==='inactive'?'reactivation':'initial',person_version:profile.version});
    }
    if(category==='inactive'&&!initialOffers.length&&!expired.length&&!ownCadences.some(cadence=>cadence.kind!=='procedure'&&['active','paused'].includes(cadence.status))&&!blockingTasks.some(task=>task.kind!=='procedure')){
      const cadenceId='reactivation-cadence:'+person.id,origin=patient.last_contact_on||patient.procedures.filter(p=>p.status!=='cancelled').map(p=>p.performed_on).filter(validDay).sort().at(-1)||planning.skipBeforeOn,payload={...fixedPlanningPayload(planning,person),schedule_origin_on:origin},cadence={id:cadenceId,person_id:person.id,kind:'reactivation',status:'active',started_on:origin,version:0,payload};
      virtualCadences.push(cadence);
      const first=nextCadenceTask(cadence,{tasks:[],profile,today});
      if(first)virtualTasks.push({...first,id:'reactivation:'+person.id,cadence_id:cadenceId,person_id:person.id,kind:'reactivation',status:'pending',version:0,message:'',reason:first.reason,virtual_type:'reactivation',person_version:profile.version});
    }
  }
  data.tasks.push(...virtualTasks);data.cadences.push(...virtualCadences);
  if(virtualTasks.length)state=buildRelationshipState(data,today);
  const sources=new Map((legacy.sources??[]).map(source=>[source.id,source]));
  const patients=state.patients.map(patient=>{
    const person=people.find(person=>person.id===(patient.person_id||patient.id));
    const old=legacy.profiles.find(row=>row.id===person?.id);
    const profile=profiles.find(row=>row.person_id===person?.id);
    const ids=new Set([patient.id,...patientAliasIds(people,patient.id)]);
    const own=rows=>(rows??[]).filter(row=>ids.has(row.person_id));
    const crm_stage=classifyCrmStage(patient,{
      records:own(data.records),sources,today,conversations:own(legacy.conversations),
      tasks:own(savedTasks),events:own(data.events),entries:own(chartActivities),
    });
    const recordId=old?.primary_record_id??patient.record_id,identity=identityByPatient.get(patient.id);
    return {...patient,record_id:recordId,primary_record_id:recordId,notes:person?.notes||'',
      profile_version:profile?.version||0,relationship_profile:profile,archived:person?.archived||false,
      intake:identity?.data?.intake??{},intake_version:identity?.version??0,
      crm_stage,stage_version:person?.version,
    };
  });
  return {...state,patients,stages:CRM_STAGES,today,planning_started_on:planning.startedOn,planning_skip_before_on:planning.skipBeforeOn,planning_mode:'factual_alignment',records:legacy.records,_data:data,_legacy:legacy,_planning:planning};
}

export async function relationshipContactPolicy(db,id){
  if(!uuid(id))return {lost:false,no_interest:false,personId:null};
  const [row]=await db`SELECT p.id,to_jsonb(p)->>'merged_into' AS merged_into,r.lost,r.contact_preference FROM geane_sheet.people p LEFT JOIN geane_sheet.relationship_profiles r ON r.person_id=p.id WHERE p.id=${id}::uuid OR p.id=(SELECT person_id FROM geane_sheet.records WHERE id=${id}::uuid)`;
  if(row?.merged_into){const {canonicalId}=await readPatientAliasContext(db,row.id);return relationshipContactPolicy(db,canonicalId);}
  return {personId:row?.id||null,lost:Boolean(row?.lost||row?.contact_preference==='do_not_contact'),no_interest:row?.contact_preference==='no_interest'};
}

const findPatient=(state,id)=>{const record=state.records.find(record=>record.id===id),canonical=resolvePatientId(state._legacy?.people??state._data.people,record?.person_id||id),patient=state.patients.find(patient=>patient.person_id===canonical);if(!patient)fail('Paciente não encontrado.',404);return patient;};
function taskContext(state,id){
  const task=state.tasks.find(task=>task.id===id)||state._data.tasks.find(task=>task.id===id);if(!task)fail('Tarefa não encontrada. Atualize a tela.',404);
  const patient=findPatient(state,task.person_id),cadence=state._data.cadences.find(cadence=>cadence.id===task.cadence_id);
  if(!cadence)fail('A cadência desta tarefa não foi encontrada.',409);
  return {task,patient,cadence,profile:state._data.profiles.find(profile=>profile.person_id===patient.person_id),procedure:state._data.procedures.find(procedure=>procedure.id===task.procedure_id),quote:state._data.quotes.find(quote=>quote.id===task.quote_id)};
}
function publicState(state){
  const {_data,_legacy,_planning,patients,...result}=state;
  // The shared board only needs the fields used by its search. Full contact
  // preferences and email are loaded when opening a specific patient chart.
  return {...result,patients:patients.map(({intake,intake_version,...row})=>{
    const origin=intake?.origin,city=intake?.city;
    return origin||city?{...row,intake:{origin,city}}:row;
  })};
}
function eventHistory(event,state){
  const request=event.payload?.request||{},task=state._data.tasks.find(task=>task.id===event.task_id),cadence=state._data.cadences.find(cadence=>cadence.id===(event.cadence_id||task?.cadence_id)),procedure=state._data.procedures.find(procedure=>procedure.id===(event.procedure_id||task?.procedure_id||cadence?.procedure_id)),quote=state._data.quotes.find(quote=>quote.id===(event.quote_id||task?.quote_id||cadence?.quote_id));
  const titles={'profile':'Categoria ou selos atualizados','procedure':'Procedimento registrado','quote':'Orçamento registrado','start':'Cadência iniciada','task:sent':'Mensagem enviada','task:respond':'Resposta registrada','task:later':'Retomada agendada','task:edit':'Próxima mensagem ajustada','task:cancel':'Tarefa cancelada','task:expired':'Tarefa vencida encerrada'};
  return {id:event.id,kind:event.kind,title:titles[event.kind]||'Relacionamento atualizado',description:request.notes||request.reason||event.payload?.after?.reason||'',occurred_at:event.created_at,sent_on:event.kind==='task:sent'?request.date:null,type:task?.kind||cadence?.kind||null,procedure_name:procedure?.procedure_key||quote?.procedure_name||quote?.procedure_key||null,step_key:task?.step_key||null,outcome:request.outcome||null,next_scheduled_on:event.payload?.after?.next_scheduled_on||request.date||null,actor_name:event.actor_name,payload:event.payload};
}
export function projectImportedCatalogue(offers, catalog, {procedures=[], entries=[], installments=[], memberships=[]}={}) {
  const items = new Map(catalog.filter(item => item.active !== false).map(item => [item.id, item]));
  const procedureDetails = new Map(entries.filter(row => row.kind === 'procedure-detail' && !row.archived)
    .map(row => [row.data.procedureId, row.data]));
  const activeItems = [...items.values()];
  const canonicalId = id => findClinicCatalogItem(activeItems, id)?.id || id;
  const savedCatalogId = row => canonicalId(row?.catalogId || row?.pricing?.catalogId);
  const clubCatalogIds = new Set();
  const clubKinds = new Set(memberships.filter(row => row.automatic).map(row => row.kind));
  for (const row of entries) {
    const agreement = row.kind === 'contract' ? row.data?.chartData : row.kind === 'procedure-detail' ? row.data : null;
    if (row.archived || row.data?.status === 'cancelled' || agreement?.protocol?.type !== 'annual-club') continue;
    if (row.kind === 'procedure-detail' && !procedures.some(proc => proc.id === row.data.procedureId
        && !['cancelled','superseded'].includes(proc.status))) continue;
    const id = savedCatalogId(agreement);
    if (id) clubCatalogIds.add(id);
  }
  for (const row of installments) {
    const context = row.data?.context;
    if (!row.archived && context?.type === 'catalog' && items.get(canonicalId(context.id))?.type === 'annual-club') {
      clubCatalogIds.add(canonicalId(context.id));
    }
  }

  const candidates = new Map();
  const importedOffers = offers.flatMap(offer => {
    const item = items.get(canonicalId(offer.catalogId));
    if (!item && !offer.categoryOnly) return [];
    if (item?.type === 'annual-club' && ['membership','reference','performed'].includes(offer.status)
        && (clubCatalogIds.has(item.id) || (['skin','botox'].includes(item.clubKind) && clubKinds.has(item.clubKind)))) {
      return [];
    }
    let procedureId;
    if (offer.status === 'performed' && offer.date && item?.type === 'procedure') {
      const eligible = procedures.filter(proc => !['cancelled','superseded'].includes(proc.status)
        && proc.performed_on === offer.date && proc.procedure_key === item.procedureKey);
      if (eligible.length === 1) {
        const proc = eligible[0], saved = savedCatalogId(procedureDetails.get(proc.id));
        if (!saved || saved === item.id) {
          procedureId = proc.id;
          const ids = candidates.get(proc.id) || new Set();
          ids.add(item.id);
          candidates.set(proc.id, ids);
        }
      }
    }
    return [{
      catalogId: item?.id ?? null, name: item?.name?.trim() || offer.name,
      procedureKey: offer.procedureKey, status: offer.status, date: offer.date,
      sourceRecordIds: offer.sourceRecordIds,
      ...(item ? {catalogType:item.type, clubKind:item.clubKind ?? null, unitPrice:item.price ?? null} : {categoryOnly:true}),
      ...(procedureId ? {procedureId} : {}),
    }];
  });
  const procedureCatalog = new Map();
  for (const proc of procedures) {
    const saved = savedCatalogId(procedureDetails.get(proc.id));
    const ids = candidates.get(proc.id), inferred = ids?.size === 1 && [...ids][0];
    const item = items.get(saved || inferred);
    if (item) procedureCatalog.set(proc.id, {id:item.id, name:item.name.trim(), imported:!saved});
  }
  for (const offer of importedOffers) {
    if (offer.procedureId && procedureCatalog.get(offer.procedureId)?.id !== offer.catalogId) delete offer.procedureId;
  }
  return {importedOffers, procedureCatalog};
}

export async function getRelationshipPatient(db,id,state=null){
  const current=state||await readRelationship(db),patient=findPatient(current,id),personId=patient.person_id,aliases=patientAliasIds(current._legacy.people,personId),records=(current._legacy.rawRecords??current.records).filter(record=>record.person_id===personId);
  const old=records.length?await patientHistory(db,records[0].id):[];
  const removedBudgetIds=new Set((current._data.chartActivities??[]).filter(row=>aliases.includes(row.person_id)&&isRemovedBudget(row)).map(row=>row.id));
  const history=[...current._data.events.filter(event=>event.person_id===personId&&!isRemovedBudgetEvent(event,removedBudgetIds)).map(event=>eventHistory(event,current)),...old.map(event=>({id:'legacy:'+event.id+':'+event.entry_type,kind:'legacy',title:event.action||'Histórico anterior',description:event.note||event.payload?.reason||'',occurred_at:event.occurred_at,payload:event}))].sort((a,b)=>String(b.occurred_at).localeCompare(String(a.occurred_at)));
  const procedures=current._data.procedures.filter(row=>row.person_id===personId),ids=procedures.map(row=>row.id);
  // All installment roots are projection context only. Their current UUID
  // identity overrides an older copied identity on a payment child; only the
  // requested patient's projected rows are exposed below.
  const saved=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE (kind='revenue' AND (id=ANY(${ids}::uuid[]) OR data->>'crmProcedureId'=ANY(${ids}::text[]) OR data->>'personId'=${personId} OR data->>'installmentId' IN (SELECT id::text FROM geane_sheet.finance_items WHERE kind='installment' AND data->>'personId'=${personId}))) OR kind='installment'`;
  const contextEntries=current._data.chartActivities??[];
  const deleted=await db`SELECT DISTINCT result->>'id' AS id,person_id,'contract' AS kind,'{"status":"cancelled"}'::jsonb AS data FROM geane_sheet.patient_chart_requests WHERE person_id=${personId}::uuid AND operation='patient-chart-remove-contract'`;
  const projected=projectFinancialItems(saved,{patients:current.patients,procedures:current._data.procedures,
    contracts:[...contextEntries.filter(row=>row.kind==='contract'),...(deleted||[])],contextEntries});
  const financial=patientFinancialState(buildFinanceState(projected,{}, {today:current.today}),personId),receipts=financial.items;
  financial.quotes=current._data.quotes.filter(row=>row.person_id===personId);
  const sourceRecords = (current._legacy.rawRecords ?? current.records).filter(row => aliases.includes(row.person_id));
  const imports = importedOfferSourcesForRecords(sourceRecords, current._legacy.sources ?? []);
  let importedOffers = [], procedureCatalog = new Map();
  if (imports.length || sourceRecords.some(row => row.source_id && row.source_row != null)) {
    const {items} = await readClinicSettings(db);
    const offers = matchImportedOffers(sourceRecords, items, {imports, recordedProcedures:procedures, today:current.today});
    ({importedOffers,procedureCatalog} = projectImportedCatalogue(offers, items, {
      procedures, entries:contextEntries.filter(row => row.person_id === personId),
      installments:saved.filter(row => row.kind === 'installment' && row.data?.personId === personId),
      memberships:patient.club_memberships ?? [],
    }));
  }
  return {patient,records,financial,importedOffers,procedures:procedures.map(row=>({...row,...(procedureCatalog.has(row.id)?{catalogItem:procedureCatalog.get(row.id)}:{}),financeReceipt:receipts.find(receipt=>receipt.id===row.id||receipt.data?.crmProcedureId===row.id)||null})),quotes:financial.quotes,cadences:current._data.cadences.filter(row=>row.person_id===personId),appointments:current._data.appointments.filter(row=>row.person_id===personId),tasks:current.tasks.filter(row=>row.person_id===personId),history};
}

function requirePersonVersion(body){if(!uuid(body.personId)||!integer(body.personVersion))fail('Atualize a ficha antes de salvar as alterações.');}
export function validateRelationshipBody(action,body,today=clinicToday()){
  if(!body||typeof body!=='object'||Array.isArray(body))fail('Solicitação inválida.');
  if(has(body,'requestId')&&!uuid(body.requestId))fail('Identificador da alteração inválido. Reabra o formulário.');
  if(action==='relationship-save'){
    const version=body.personVersion??body.version;requirePersonVersion({...body,personVersion:version});
    if(has(body,'categoryOverride')&&body.categoryOverride!==null&&!categories.includes(body.categoryOverride))fail('Escolha uma categoria válida.');
    for(const key of ['clubBotox','clubSkin'])if(has(body,key)&&typeof body[key]!=='boolean')fail('Confira os selos da paciente.');
    if(has(body,'totalSpent')&&!amount(body.totalSpent))fail('Informe um total gasto válido.');
    if(has(body,'contactPreference')&&!['allowed','no_interest','do_not_contact'].includes(body.contactPreference))fail('Escolha uma preferência de contato válida.');
    if(has(body,'specialOfferOnly')&&(typeof body.specialOfferOnly!=='boolean'||body.specialOfferOnly&&(body.contactPreference!=='no_interest'||body.categoryOverride==='lost')))fail('Escolha a opção de condição especial como preferência de contato.');
  } else if(action==='relationship-procedure'){
    requirePersonVersion(body);if(body.id&&(!uuid(body.id)||!integer(body.version)))fail('Atualize o procedimento antes de editar.');
    if(!procedureKeys.includes(body.procedureKey)||!validDay(body.performedOn)||body.performedOn>today)fail('Selecione o procedimento e a data em que foi realizado.');
    if(has(body,'maintenanceOn')&&(!day(body.maintenanceOn)||body.maintenanceOn&&body.maintenanceOn<body.performedOn))fail('Confira a data de manutenção.');
    if(has(body,'amount')&&!amount(body.amount))fail('Informe o valor real do procedimento ou deixe vazio.');
    if(has(body,'receiptData')&&(!body.receiptData||typeof body.receiptData!=='object'||Array.isArray(body.receiptData)||!uuid(body.requestId)||body.receiptVersion!==undefined&&!integer(body.receiptVersion)))fail('Confira o recebimento e atualize a ficha antes de salvar.');
    if(has(body,'notes')&&!text(body.notes,8000))fail('As observações do procedimento são muito longas.');
    if(body.status&&!['active','cancelled'].includes(body.status))fail('Situação do procedimento inválida.');
    if(body.manualSteps!==undefined&&(!Array.isArray(body.manualSteps)||body.manualSteps.length>30||body.manualSteps.some(step=>!Number.isInteger(step.days)||step.days<0||step.days>3650||step.label!==undefined&&!text(step.label,200))))fail('Confira os dias da cadência manual.');
  } else if(action==='relationship-quote'){
    requirePersonVersion(body);if(body.id&&(!uuid(body.id)||!integer(body.version)))fail('Atualize o orçamento antes de editar.');
    if(!text(body.procedureName,240,true)||typeof body.amount!=='number'||!amount(body.amount)||!validDay(body.presentedOn)||body.presentedOn>today||!['open','scheduled','closed','lost'].includes(body.status||'open'))fail('Informe procedimento, valor e data de apresentação do orçamento.');
    if(body.procedureKey&&!procedureKeys.includes(body.procedureKey)||body.notes!==undefined&&!text(body.notes,8000))fail('Confira os dados do orçamento.');
    if(has(body,'presentedAt')&&body.presentedAt!==null&&(typeof body.presentedAt!=='string'||!Number.isFinite(Date.parse(body.presentedAt))||Date.parse(body.presentedAt)>Date.now()||clinicToday(new Date(body.presentedAt))!==body.presentedOn))fail('Confira a data e hora de apresentação do orçamento.');
  } else if(action==='relationship-start'){
    requirePersonVersion(body);if(!['interested','reactivation','manual','campaign'].includes(body.kind))fail('Escolha o tipo de acompanhamento.');
    if(has(body,'scheduledOn')&&!day(body.scheduledOn)||body.reason!==undefined&&!text(body.reason,2000)||body.message!==undefined&&!text(body.message,8000))fail('Confira a data e o motivo do contato.');
    if(body.offerKey!==undefined&&body.offerKey!==null&&!normalizeOffer(body.offerKey))fail('Escolha a oferta deste acompanhamento.');
    if(body.offerName!==undefined&&!text(body.offerName,240))fail('Confira o nome da oferta.');
  } else if(action==='relationship-task'){
    if(typeof body.id!=='string'||!integer(body.version)||!['sent','respond','later','edit','cancel'].includes(body.action))fail('Atualize a tarefa antes de salvar.');
    if(['sent','respond'].includes(body.action)&&!uuid(body.requestId))fail('Atualize a tarefa para registrar esta operação com segurança.');
    if(body.action==='respond'&&!RESPOND_OUTCOMES.includes(body.outcome))fail('Escolha o resultado da resposta.');
    if(has(body,'date')&&!day(body.date)||has(body,'scheduledOn')&&!day(body.scheduledOn)||has(body,'appointmentOn')&&!day(body.appointmentOn))fail('Informe uma data válida.');
    if(has(body,'manualRecord')&&(body.manualRecord!==true||body.action!=='sent'||!validDay(body.date)))fail('Informe a data real do envio registrado manualmente.');
    if(body.action==='sent'&&body.date&&body.date>today)fail('A mensagem enviada não pode ter data futura.');
    if(body.action==='later'||body.action==='respond'&&body.outcome==='wait'){if(!validDay(body.date)||body.date<today)fail('Escolha a data solicitada para retomar.');}
    if(body.action==='respond'&&body.outcome==='scheduled'&&(!validDay(body.appointmentOn)||body.appointmentOn<today))fail('Informe a data combinada para o agendamento.');
    for(const key of ['notes','message','reason'])if(has(body,key)&&!text(body[key],8000))fail('O texto ultrapassa o limite permitido.');
  } else fail('Operação de relacionamento não encontrada.',404);
  return true;
}

async function persist(db,op,body,raw,actor,receipt=null){
  const id=typeof actor?.actorId==='string'&&uuid(actor.actorId)?actor.actorId:null;
  const payload={...body,eventId:randomUUID(),actorId:id,actorName:actor?.actorName||'Acesso aberto',fingerprint:relationshipFingerprint(op,raw)};
  if(receipt){
    // Clinical and financial histories commit together, with their own
    // version checks and request identities inside the same transaction.
    const results=await db.transaction([
      db`SELECT geane_sheet.apply_relationship(${op},${JSON.stringify(payload)}::jsonb) AS result`,
      db`SELECT geane_sheet.apply_finance(${'save'},${JSON.stringify(receipt)}::jsonb) AS result`,
    ]);
    return {...results[0][0].result,receipt:results[1][0].result};
  }
  const [row]=await db`SELECT geane_sheet.apply_relationship(${op},${JSON.stringify(payload)}::jsonb) AS result`;
  return row.result;
}
const nextTaskFor=(cadence,state,extra={})=>nextCadenceTask(cadence,{tasks:state._data.tasks.filter(task=>task.cadence_id===cadence.id),profile:state._data.profiles.find(profile=>profile.person_id===cadence.person_id),procedures:state._data.procedures.filter(procedure=>procedure.person_id===cadence.person_id),procedure:state._data.procedures.find(procedure=>procedure.id===cadence.procedure_id),cadence:cadenceOverrideForProcedure(state._data.clinicCatalog,state._data.procedures.find(procedure=>procedure.id===cadence.procedure_id)),quote:state._data.quotes.find(quote=>quote.id===cadence.quote_id),today:state.today,...extra});

export async function mutateRelationship(db,action,raw,actor={}){
  validateRelationshipBody(action,raw);
  const operation=({'relationship-save':'profile','relationship-procedure':'procedure','relationship-quote':'quote','relationship-start':'start','relationship-task':'task'})[action];
  if(uuid(raw.requestId)){
    const [prior]=await db`SELECT * FROM geane_sheet.relationship_requests WHERE id=${raw.requestId}::uuid`;
    if(prior){if(prior.operation!==operation||prior.fingerprint!==relationshipFingerprint(operation,raw))fail('Este registro já foi usado em outra alteração. Reabra o formulário.',409);return {...await getRelationshipPatient(db,prior.person_id),result:{...prior.result,replayed:true}};}
  }
  const state=await readRelationship(db),body={...raw};let result;
  if(body.personId)body.personId=findPatient(state,body.personId).person_id;
  // Materialization metadata must come from the current server-side plan.
  for(const key of ['virtualType','virtualTask','cadencePayload','cadenceVersion','cadenceId','entityId','legacyRecordId','legacySignature','latestLegacyVersion','latestLegacySignature','nextTask','resumeTask','sentAt','initialCompleted'])delete body[key];
  const initialPersonId=raw.personId||state.tasks.find(task=>task.id===raw.id)?.person_id;
  body.initialContactPreference=state._data.profiles.find(profile=>profile.person_id===initialPersonId)?.contact_preference||'allowed';
  if(action==='relationship-save'){
    body.personVersion=body.personVersion??body.version;const patient=findPatient(state,body.personId);
    if(body.specialOfferOnly&&/\b(?:pediu (?:para )?n[aã]o (?:receber|mandar) (?:mais )?(?:mensagens?|contato)|n[aã]o (?:quer|deseja|aceita) mais (?:contato|mensagens?))\b/i.test(patient.notes||''))fail('O histórico registra um pedido para não receber mensagens. A condição especial não remove esse bloqueio.',409);
    result=await persist(db,'profile',body,raw,actor);
  } else if(action==='relationship-procedure'){
    const patient=findPatient(state,body.personId),id=body.id||(body.receiptData?financeReceiptIdentity(raw.requestId+':procedure'):randomUUID()),cadenceId=state._data.cadences.find(cadence=>cadence.procedure_id===id)?.id||randomUUID();
    const oldCadence=state._data.cadences.find(cadence=>cadence.id===cadenceId);
    const procedure={id,person_id:patient.person_id,procedure_key:body.procedureKey,performed_on:body.performedOn,maintenance_on:body.maintenanceOn||null,amount:body.amount??null,notes:body.notes||'',manual_steps:body.manualSteps||[],status:body.status||'active'};
    body.cadencePayload=fixedPlanningPayload(state._planning,oldCadence||{created_at:new Date().toISOString()},{...oldCadence?.payload,offer_key:relationshipOffer({...procedure,pricing:body.chartData?.pricing}),offer_name:body.chartData?.name||relationshipOfferLabel(procedure.procedure_key)});
    const plan=procedurePlanForCatalog(procedure,state._data.clinicCatalog,{skipBeforeOn:body.cadencePayload.schedule_skip_before_on});body.maintenanceOn=plan.maintenance_on;body.steps=plan.steps;body.entityId=id;body.cadenceId=cadenceId;body.amount=body.amount??null;
    const oldProcedure=state._data.procedures.find(row=>row.id===body.id&&row.person_id===patient.person_id);
    const metadata=state._data.chartActivities.find(entry=>entry.kind==='procedure-detail'&&!entry.archived&&entry.data?.procedureId===id)?.data;
    if(metadata?.contractId&&(Number(body.amount)!==Number(metadata.contractAmount)||body.receiptData))fail('O pagamento desta contratação é controlado pelo contrato. Edite somente os dados clínicos deste atendimento.');
    if(oldProcedure&&(oldProcedure.amount==null?null:Number(oldProcedure.amount))!==body.amount){
      const [linked]=await db`SELECT data FROM geane_sheet.finance_items WHERE id=${id}::uuid AND NOT archived`;
      if(linked?.data?.chartProtocolInstallmentId)fail('Edite o valor do protocolo pela ficha para manter o parcelamento vinculado.');
    }
    if(body.amount>0&&!oldProcedure&&!body.receiptData)fail('Informe a forma de recebimento ao registrar o valor do procedimento.');
    let receipt=null;
    if(body.receiptData){
      const [previous]=await db`SELECT id,kind,version,data,archived FROM geane_sheet.finance_items WHERE id=${id}::uuid`;
      if(previous&&previous.kind!=='revenue')fail('O vínculo financeiro deste procedimento precisa ser conferido.',409);
      if(previous?.archived)fail('Restaure a receita vinculada no financeiro antes de alterar o recebimento.');
      if(previous&&body.receiptVersion!==previous.version||!previous&&Number(body.receiptVersion||0)!==0){
        // A concurrent identical request can commit after the initial replay
        // lookup but before this linked row is read.
        const [completed]=await db`SELECT * FROM geane_sheet.relationship_requests WHERE id=${raw.requestId}::uuid`;
        if(completed){if(completed.operation!=='procedure'||completed.fingerprint!==relationshipFingerprint('procedure',raw))fail('Este registro já foi usado em outra alteração. Reabra o formulário.',409);return {...await getRelationshipPatient(db,completed.person_id),result:{...completed.result,replayed:true}};}
        fail('O recebimento mudou em outra janela. Atualize a ficha antes de salvar.',409);
      }
      const receiptData={...body.receiptData,patient:patient.name,procedure:procedure.procedure_key,sale:body.amount,crmProcedureId:id,personId:patient.person_id};
      for(const key of ['chartProcedureId','chartPaymentSplit','installmentId','installmentReceipt','chartProtocolInstallmentId'])delete receiptData[key];
      if(previous?.data?.chartProtocolInstallmentId)receiptData.chartProtocolInstallmentId=previous.data.chartProtocolInstallmentId;
      if(previous?.data?.chartPaymentSplit){if(Number(body.receiptData.gross)!==Number(previous.data.gross))fail('Preserve o valor bruto desta parte do pagamento para manter a soma das formas de recebimento.');receiptData.chartPaymentSplit=true;}
      receipt=financeSavePayload({id,version:previous?.version||0,data:receiptData,requestId:financeReceiptIdentity(raw.requestId+':procedure-receipt')},actor,previous);
    }
    result=await persist(db,'procedure',body,raw,actor,receipt);
  } else if(action==='relationship-quote'){
    findPatient(state,body.personId);const id=body.id||randomUUID(),cadenceId=state._data.cadences.find(cadence=>cadence.quote_id===id)?.id||randomUUID();
    const oldQuote=state._data.quotes.find(quote=>quote.id===id),oldCadence=state._data.cadences.find(cadence=>cadence.id===cadenceId);
    body.presentedAt=has(body,'presentedAt')?body.presentedAt:oldQuote?.presented_on===body.presentedOn?oldQuote.presented_at||null:body.presentedOn===state.today?new Date().toISOString():null;
    body.cadencePayload=fixedPlanningPayload(state._planning,oldCadence||{created_at:body.presentedAt||new Date().toISOString()},{...oldCadence?.payload,offer_key:relationshipOffer({procedureKey:body.procedureKey,procedureName:body.procedureName}),offer_name:body.procedureName});
    const cadence={...oldCadence,id:cadenceId,person_id:body.personId,kind:'quote',quote_id:id,status:'active',started_on:body.presentedOn,payload:body.cadencePayload},quote={id,person_id:body.personId,procedure_name:body.procedureName,procedure_key:body.procedureKey,amount:body.amount,presented_on:body.presentedOn,presented_at:body.presentedAt,status:body.status||'open'};
    body.entityId=id;body.cadenceId=cadenceId;body.status=body.status||'open';body.nextTask=nextTaskFor(cadence,state,{quote});
    result=await persist(db,'quote',body,raw,actor);
  } else if(action==='relationship-start'){
    const patient=findPatient(state,body.personId),kind=body.kind==='campaign'?'manual':body.kind,cadence={id:randomUUID(),person_id:patient.person_id,kind,status:'active',started_on:state.today,payload:{campaign:body.kind==='campaign',offer_key:normalizeOffer(body.offerKey),offer_name:body.offerName||relationshipOfferLabel(body.offerKey)}};
    if(patient.special_offer_only&&raw.kind!=='campaign')fail('Esta paciente só pode receber um contato manual de condição especial.');
    const hasHistory=validDay(patient.last_contact_on)&&patient.last_contact_on<=state.today;
    if(kind!=='manual')cadence.payload={...fixedPlanningPayload(state._planning,{created_at:new Date().toISOString()},cadence.payload),schedule_origin_on:state.today};
    body.cadencePayload=cadence.payload;
    body.kind=kind;body.campaign=raw.kind==='campaign';body.cadenceId=cadence.id;body.startedOn=state.today;
    body.nextTask=kind==='manual'?{step_key:'manual',step_index:0,scheduled_on:body.scheduledOn||null,reason:body.reason||'Contato escolhido pela clínica.',message:body.message||''}:nextTaskFor(cadence,state);
    if(kind==='interested'&&!hasHistory&&!has(body,'scheduledOn'))body.nextTask={...body.nextTask,scheduled_on:null,scheduled_at:null,payload:{manual_schedule:true}};
    if(has(body,'scheduledOn'))body.nextTask={...body.nextTask,scheduled_on:body.scheduledOn,scheduled_at:null,payload:{...body.nextTask?.payload,manual_schedule:true}};
    result=await persist(db,'start',body,raw,actor);
  } else {
    const {task,patient,cadence,profile,procedure,quote}=taskContext(state,body.id);
    if(body.action==='respond'){
      const plan=planRespondOutcome({kind:cadence.kind,outcome:body.outcome,date:body.date});
      if(!plan.allowed)fail(plan.reason);
      if(plan.resume)body.resumeTask={step_key:'manual_resume_'+randomUUID(),step_index:task.step_index||0,scheduled_on:body.date,reason:body.outcome==='interested'?'Próximo contato combinado após a resposta.':'Retomar na data escolhida pela paciente.',message:''};
      if(plan.advancePlan){
        // A etapa respondida sai da fila e o próximo passo do plano do
        // procedimento é projetado, sem pausar a cadência.
        const simulated=state._data.tasks.filter(row=>row.cadence_id===cadence.id).map(row=>row.id===task.id?{...row,status:'cancelled'}:row);
        body.nextTask=nextCadenceTask(cadence,{tasks:simulated,procedure,quote,profile,procedures:state._data.procedures.filter(row=>row.person_id===patient.person_id),today:state.today});
      }
    }
    if(patient.special_offer_only&&!task.campaign_specific&&body.action!=='cancel')fail('Este contato não é uma condição especial escolhida pela equipe.');
    if(task.legacy_record_id&&body.action!=='cancel'){
      const original=state.records.find(record=>record.id===task.legacy_record_id);
      if(!original||original.archived||original.next_action_done||sourceSignature(original)!==task.legacy_signature)fail('A ação anterior foi alterada na ficha. Atualize a tela para usar o combinado mais recente.',409);
      body.latestLegacyVersion=original.version;body.latestLegacySignature=sourceSignature(original);
    }
    if(task.status!=='pending'&&!['respond','cancel'].includes(body.action))fail('A tarefa já foi concluída ou cancelada. Atualize a tela.',409);
    body.personId=patient.person_id;body.personVersion=profile.version;body.taskVersion=body.version;body.entityId=randomUUID();body.cadenceId=uuid(cadence.id)?cadence.id:randomUUID();body.cadencePayload=cadence.payload||{};
    if(task.virtual_type){body.virtualType=task.virtual_type;body.virtualTask=task;body.cadenceVersion=cadence.version;body.legacyRecordId=task.legacy_record_id||null;body.legacySignature=task.legacy_signature||null;body.startedOn=cadence.started_on||state.today;body.cadencePayload=cadence.payload||{};}
    if(body.action==='edit'&&raw.offerKey){if(!normalizeOffer(raw.offerKey)||!text(raw.offerName||'',240))fail('Escolha a oferta deste retorno.');body.cadencePayload={...body.cadencePayload,offer_key:normalizeOffer(raw.offerKey),offer_name:raw.offerName||relationshipOfferLabel(raw.offerKey)};}
    if(body.action==='sent'){
      if(task.can_message===false||(!body.manualRecord&&task.can_send_now===false))fail('O contato não está disponível para registro nesta etapa. Atualize a ficha.',409);
      const date=body.date||state.today,sentAt=!body.manualRecord&&date===state.today?new Date().toISOString():null;
      body.date=date;body.sentAt=sentAt;body.message=body.message||task.message||personalizeMessage(patient,task).text;
      const sent={...task,id:body.entityId,status:'sent',sent_on:date,sent_at:sentAt},updated={...cadence,first_sent_on:!cadence.first_sent_on||date<cadence.first_sent_on?date:cadence.first_sent_on,first_sent_at:!cadence.first_sent_on||date<cadence.first_sent_on?sentAt:cadence.first_sent_at||null,last_sent_on:!cadence.last_sent_on||date>=cadence.last_sent_on?date:cadence.last_sent_on,last_sent_at:!cadence.last_sent_on||date>cadence.last_sent_on?sentAt:date===cadence.last_sent_on?sentAt||cadence.last_sent_at||null:cadence.last_sent_at||null,status:task.step_key.startsWith('manual_resume_')?'active':cadence.status,response:task.step_key.startsWith('manual_resume_')?null:cadence.response,manual_resume_on:task.step_key.startsWith('manual_resume_')?null:cadence.manual_resume_on};
      body.initialCompleted=['interested','quote'].includes(cadence.kind)&&task.step_key==='D7';if(body.initialCompleted)updated.initial_completed_on=date;
      body.nextTask=nextCadenceTask(updated,{tasks:[...state._data.tasks.filter(row=>row.cadence_id===cadence.id&&row.id!==task.id),sent],procedure,quote,profile,procedures:state._data.procedures.filter(row=>row.person_id===patient.person_id),today:state.today});
    }
    if(body.action==='later')body.resumeTask={step_key:'manual_resume_'+randomUUID(),step_index:task.step_index||0,scheduled_on:body.date,reason:'Retomar na data escolhida pela paciente.',message:''};
    if(body.action==='respond'&&body.outcome==='scheduled'){body.appointmentId=randomUUID();body.procedureName=quote?.procedure_name||procedure?.procedure_key||cadence.payload?.offer_name||'';}
    result=await persist(db,'task',body,raw,actor);
  }
  return {...await getRelationshipPatient(db,result.personId),result};
}

async function deletePatient(db,request,url){
  if(request.headers.get('origin')!==url.origin)fail('Origem não permitida.',403);
  const expected=process.env.PATIENT_DELETION_KEY_HASH;
  if(!/^[a-f0-9]{64}$/.test(expected||''))fail('A chave de exclusão ainda não foi configurada.',503);
  const raw=await request.text();
  if(raw.length>2048)fail('Solicitação inválida.',413);
  const body=JSON.parse(raw);
  if(!uuid(body?.personId)||!integer(body.personVersion)||body.personVersion<1)fail('Atualize a ficha antes de excluir.');
  const key=typeof body.key==='string'?body.key.trim():'';
  const supplied=createHash('sha256').update(key).digest();
  if(!timingSafeEqual(supplied,Buffer.from(expected,'hex')))fail('Chave de exclusão inválida.',403);
  try{
    const [row]=await db`SELECT geane_sheet.delete_patient_with_links(${body.personId}::uuid,${body.personVersion}::integer) AS result`;
    return {ok:true,deleted:row.result.deleted};
  }catch(error){
    if(['23503','40P01','55P03'].includes(error.code))fail('Há vínculos em atualização ou divergentes. Atualize a ficha antes de tentar novamente.',409);
    throw error;
  }
}

export async function relationshipRoute(db,action,request,url,actor={}){
  if(!action.startsWith('relationship-'))return null;
  if(['relationship-state','relationship-patient'].includes(action)){
    if(request.method!=='GET')fail('Método não permitido.',405);
    if(action==='relationship-state')return publicState(await readRelationship(db));
    return getRelationshipPatient(db,url.searchParams.get('id'));
  }
  // Modelos/etiquetas/regras da aba Relacionamento da ficha (auditoria
  // 14/12/2026): as 6 ações vivem em relationship-settings-repository —
  // antes caíam aqui e a leitura virava 405 e a gravação 404.
  if(['relationship-templates','relationship-tag-definitions','relationship-settings','relationship-templates-save','relationship-tag-definitions-save','relationship-settings-save'].includes(action)){
    return relationshipSettingsRoute(db,action,request,actor);
  }
  if(request.method!=='POST')fail('Método não permitido.',405);
  if(action==='relationship-expire-tasks')return {ok:true,result:await expireOverdueTasksInDatabase(db,{actorName:actor?.actorName||'Sistema'})};
  if(action==='relationship-delete-patient')return deletePatient(db,request,url);
  return mutateRelationship(db,action,await request.json(),actor);
}
