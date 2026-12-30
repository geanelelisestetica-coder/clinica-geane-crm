import {relationshipOffer,offerFulfilled,offerCompletions} from './relationship-offers.js';
import {relationshipMessageCopy} from './relationship-message-copy.js';
import {SKIN_CLUB_NAME} from './clinic-settings.js';
import {cadenceOverrideForCatalog,cadenceStepFor,normalizeProcedureCadence} from './procedure-costing.js';
/** Pure relationship rules from Geane's October 2026 specification.
 * No network, database mutations, automatic sending or clinical recommendations.
 */
export const RELATIONSHIP_CATEGORIES = [
  {id:'active',label:'Pacientes ativos',color:'#278b59'},
  {id:'overdue',label:'Pacientes atrasados',color:'#b88a12'},
  {id:'inactive',label:'Pacientes inativos',color:'#c74444'},
  {id:'interested',label:'Pacientes interessados',color:'#397bbb'},
  {id:'lost',label:'Pacientes perdidos',color:'#995d5d'},
];
export const RELATIONSHIP_BADGES = [
  {id:'botox',label:'Membro Clube do Botox',icon:'💉'},
  {id:'skin',label:'Membro '+SKIN_CLUB_NAME,icon:'✨'},
  {id:'vip',label:'Paciente VIP',icon:'💎'},
];
export const PROCEDURE_CATALOG = [
  {id:'botox',label:'Botox',days:[1,15,30,90],maintenance_months:4,window:{D15:28}},
  {id:'filler',label:'Preenchimento',days:[1,2,3,20,60,180,270,365],maintenance_months:12},
  {id:'biostimulator',label:'Bioestimulador',days:[1,3,7,90,180,270,365],maintenance_months:12},
  {id:'cleansing',label:'Limpeza de pele',days:[1,45],maintenance_days:120},
  {id:'peeling',label:'Peeling',days:[1,4,20,30,90],maintenance_evaluation:true},
  {id:'microneedling',label:'Microagulhamento',days:[1,4,20,30,90],maintenance_evaluation:true},
  {id:'hair',label:'Capilar',days:[],maintenance_evaluation:true,manual:true},
  {id:'other',label:'Outros procedimentos',days:[],maintenance_evaluation:true,manual:true},
];
/** Finalidade de cada contato (doc §5). Rótulo de leitura: não muda o
 * fluxo nem dispara envio; só explica por que a clínica está falando. */
export const RELATIONSHIP_PURPOSES = [
  {id:'assistencial',label:'Assistencial'},
  {id:'acompanhamento',label:'Acompanhamento'},
  {id:'manutencao',label:'Manutenção'},
  {id:'comercial',label:'Comercial'},
  {id:'relacionamento',label:'Relacionamento'},
];
export function relationshipPurposeFor({kind,stepKey='',offset=null,maintenance=false}={}){
  if(kind==='quote'||kind==='interested'||kind==='lead')return 'comercial';
  if(kind==='reactivation'||kind==='manual'||kind==='campaign')return 'relacionamento';
  if(kind==='procedure'){
    if(maintenance||/^maintenance$/i.test(String(stepKey)))return 'manutencao';
    const parsed=offset??Number(/^D(\d+)$/i.exec(String(stepKey))?.[1]??NaN);
    if(Number.isFinite(parsed))return parsed<=7?'assistencial':parsed>=120?'manutencao':'acompanhamento';
  }
  return 'relacionamento';
}
export const relationshipPurposeLabel=id=>RELATIONSHIP_PURPOSES.find(item=>item.id===id)?.label??'Relacionamento';
/** Nome humano da tarefa (só o que aparece na tela): procedimento, quantos
 * dias depois e o que fazer — ex.: "Pós-botox · 15 dias — ver como ficou
 * o resultado". A chave interna (step_key: D15, maintenance...) não muda
 * e continua sendo o que o fluxo usa; só o texto exibido muda. */
export function relationshipTaskDisplayName(task={},context={}){
  const key=String(task.step_key??'');
  const kind=task.kind??'';
  const procedure=task.procedure_name??context.procedure_name??null;
  const offset=Number.isInteger(task.offset_days)?task.offset_days:Number(/^D(\d+)$/i.exec(key)?.[1]??NaN);
  const performedOn=context.performed_on??task.performed_on??null;
  const days=Number.isFinite(offset)?offset:(performedOn&&task.scheduled_on?relationshipDaysBetween(day(performedOn),task.scheduled_on):null);
  const daysLabel=days==null?null:days===0?'no dia':days===1?'1 dia':`${days} dias`;
  const purposeId=task.purpose?.id??(typeof task.purpose==='string'?task.purpose:null)??relationshipPurposeFor({kind,stepKey:key,offset:Number.isFinite(offset)?offset:null,maintenance:task.maintenance===true});
  if(kind==='procedure'){
    if(/^D\d+$/i.test(key)){
      const action=purposeId==='assistencial'?'ver como está a recuperação':purposeId==='manutencao'?'ver se está na hora de uma nova sessão':'ver como ficou o resultado';
      const who=procedure||'procedimento';
      return `Pós-${who.charAt(0).toLowerCase()+who.slice(1)} · ${daysLabel??'acompanhamento'} — ${action}`;
    }
    if(key==='return')return `Retorno de ${procedure||'procedimento'}${daysLabel?' · '+daysLabel:''} — avaliar o resultado`;
    if(key==='expired-warning')return `${procedure?procedure+' venceu':'Procedimento venceu'} — avisar que está na hora de renovar`;
    if(key==='maintenance'||task.maintenance===true)return `Manutenção${procedure?' · '+procedure:''} — agendar nova sessão`;
  }
  if(kind==='quote')return `Orçamento${procedure?' de '+procedure:''}${daysLabel?' · '+daysLabel:''} — ver se ela decidiu`;
  if(kind==='interested'||kind==='lead'){
    if(offset===0)return 'Primeiro contato — falar com ela';
    return `Contato inicial${daysLabel?' · '+daysLabel:''} — retomar a conversa`;
  }
  if(kind==='reactivation'||/^reactivation/i.test(key)){
    const number=task.reactivation_index??Number(/^reactivation[_:-]?(\d+)$/i.exec(key)?.[1]??0);
    return `Reativação${number?' '+number:''} — retomar o contato`;
  }
  const reason=String(task.reason??'').trim();
  if(reason)return reason;
  return task.step_label??key??'Contato';
}
/** Situação do contato (doc §3): dimensão independente da fase do CRM.
 * As 8 fases continuam; isto só diz se a clínica precisa agir agora. */
export const CONTACT_SITUATIONS = [
  {id:'action_needed',label:'Ação necessária'},
  {id:'awaiting_response',label:'Aguardando resposta'},
  {id:'scheduled',label:'Contato programado'},
  {id:'none',label:'Sem ação pendente'},
];
export function contactSituationFor({tasks=[],today=relationshipToday()}={}){
  const pending=tasks.filter(task=>taskStatus(task)==='pending');
  if(pending.some(task=>relationshipTaskSendDay(taskDate(task))===today))return 'action_needed';
  if(tasks.some(task=>taskStatus(task)==='sent'&&!task.response&&!task.response_on))return 'awaiting_response';
  if(pending.length)return 'scheduled';
  return 'none';
}
export const contactSituationLabel=id=>CONTACT_SITUATIONS.find(item=>item.id===id)?.label??'Sem ação pendente';
/** Etiquetas genéricas (doc §3): características que podem coexistir.
 * Só as deriváveis do histórico entram aqui. Parceira, Noiva e Paciente
 * modelo não têm campo no sistema — dependem de decisão da Geane sobre
 * onde registrar (ver relatório dos Lotes 2 e 3). */
export const PATIENT_TAG_LABELS = {vip:'VIP',botox:'Clube do Botox',skin:'Clube Pele em Dia',hair:'Capilar',inactive:'Inativo',do_not_contact:'Não contatar'};
export function patientTags({procedures=[],interest='',category_id,contact_preference,badges=[]}={}){
  const tags=[],has=id=>badges.some(badge=>(typeof badge==='string'?badge:badge.id)===id);
  if(has('vip'))tags.push({id:'vip',label:PATIENT_TAG_LABELS.vip});
  if(has('botox'))tags.push({id:'botox',label:PATIENT_TAG_LABELS.botox});
  if(has('skin'))tags.push({id:'skin',label:PATIENT_TAG_LABELS.skin});
  if(procedures.some(item=>procedureKey(item.procedure_key)==='hair')||/capilar/i.test(String(interest||'')))tags.push({id:'hair',label:PATIENT_TAG_LABELS.hair});
  if(category_id==='inactive')tags.push({id:'inactive',label:PATIENT_TAG_LABELS.inactive});
  if(contact_preference==='do_not_contact')tags.push({id:'do_not_contact',label:PATIENT_TAG_LABELS.do_not_contact});
  return tags;
}
export const CATEGORIES = RELATIONSHIP_CATEGORIES;
export const BADGES = RELATIONSHIP_BADGES;
const COMMERCIAL = new Set(['interested','lead','quote','reactivation','manual','campaign']);
const ANSWERS = new Set(['responded','interested','continues_interested','scheduled','waiting','wait','asked_to_wait','no_interest','not_interested','lost','do_not_contact']);
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function validRelationshipDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||+value.slice(0,4)<1)return false;
  const date=new Date(value+'T12:00:00Z');return !Number.isNaN(+date)&&date.toISOString().slice(0,10)===value;
}
export function relationshipToday(now=new Date()){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
const instant=value=>{
  if(value instanceof Date)return Number.isNaN(+value)?null:value.toISOString();
  if(typeof value!=='string'||!value.includes('T')||!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)||!validRelationshipDay(value.slice(0,10)))return null;
  const date=new Date(value);return Number.isNaN(+date)?null:date.toISOString();
};
const day=value=>typeof value==='string'&&validRelationshipDay(value)?value:instant(value)?relationshipToday(new Date(instant(value))):null;
export function addRelationshipDays(value,days){
  if(!validRelationshipDay(value)||!Number.isInteger(days))throw new Error('Data ou intervalo inválido.');
  const date=new Date(value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
}
export function addRelationshipMonths(value,months){
  if(!validRelationshipDay(value)||!Number.isInteger(months))throw new Error('Data ou intervalo inválido.');
  const date=new Date(value+'T12:00:00Z'),original=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
  const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0,12)).getUTCDate();date.setUTCDate(Math.min(original,last));return date.toISOString().slice(0,10);
}
export const relationshipDaysBetween=(from,to)=>validRelationshipDay(from)&&validRelationshipDay(to)?Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000):null;
const dateLabel=value=>day(value)?day(value).split('-').reverse().join('/'):'Sem data';
const legacyDay=value=>{const match=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value??'').trim());return match&&validRelationshipDay(`${match[3]}-${match[2]}-${match[1]}`)?`${match[3]}-${match[2]}-${match[1]}`:null;};
const procedureKey=value=>({preenchimento:'filler',bioestimulador:'biostimulator','limpeza de pele':'cleansing',microagulhamento:'microneedling',capilar:'hair'}[fold(value)]??fold(value));
const procedureName=procedure=>PROCEDURE_CATALOG.find(item=>item.id===procedureKey(procedure?.procedure_key??procedure?.kind??procedure?.name))?.label??procedure?.procedure_name??procedure?.name??'Procedimento registrado';
const cadenceKind=cadence=>cadence?.kind??cadence?.type??'manual';
const taskStatus=task=>task?.status??task?.state??'pending';
const taskDate=task=>day(task?.scheduled_on??task?.due_on);
const sentDate=task=>day(task?.sent_on??task?.sent_at);
const isSent=task=>taskStatus(task)==='sent'&&Boolean(sentDate(task));
// Correção da Geane (13/12/2026, noite): apagar só o passado acumulado
// (as 214 tarefas vencidas antigas). Daqui pra frente, tarefa que vencer
// CONTINUA visível como vencida em Avisos/Relacionamento, para ela agir
// (enviar, remarcar, descartar) — não expira sozinha. Limpeza única do
// backlog: expira só tarefa cujo dia de envio é até 11/12/2026 (último
// dia útil antes de 13/12); vencimento de fim de semana 12–13/12 tem
// envio na segunda 14/12 e fica visível normalmente.
const easterSunday=year=>{const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),dayOfMonth=((h+l-7*m+114)%31)+1;return `${year}-${String(month).padStart(2,'0')}-${String(dayOfMonth).padStart(2,'0')}`;};
const nationalHolidayCache=new Map();
const isNationalHoliday=key=>{const year=Number(key.slice(0,4));if(!nationalHolidayCache.has(year)){const easter=easterSunday(year);nationalHolidayCache.set(year,new Set([`${year}-01-01`,`${year}-04-21`,`${year}-05-01`,`${year}-09-07`,`${year}-10-12`,`${year}-11-02`,`${year}-11-15`,`${year}-11-20`,`${year}-12-25`,addRelationshipDays(easter,-48),addRelationshipDays(easter,-47),addRelationshipDays(easter,-2),addRelationshipDays(easter,60)]));}return nationalHolidayCache.get(year).has(key);};
// Mensagem só cai em dia útil (13/12/2026): tarefa de sábado/feriado tem
// dia de envio na segunda/próximo dia útil e só expira depois dele.
export function relationshipTaskSendDay(value){
 const date=day(value);if(!date)return null;
 let cursor=date;
 for(let guard=0;guard<31;guard++){const weekday=new Date(cursor+'T12:00:00Z').getUTCDay();if(weekday>=1&&weekday<=5&&!isNationalHoliday(cursor))return cursor;cursor=addRelationshipDays(cursor,1);}
 return cursor;
}
export const RELATIONSHIP_TASK_BACKLOG_SEND_CUTOFF='2026-12-11';
export const isBacklogRelationshipTaskDate=(value,today=relationshipToday())=>{const sendDay=relationshipTaskSendDay(value);return today>='2026-12-13'&&Boolean(sendDay)&&sendDay<=RELATIONSHIP_TASK_BACKLOG_SEND_CUTOFF;};
export const isExpiredRelationshipTask=(task,today=relationshipToday())=>taskStatus(task)==='pending'&&Boolean(taskDate(task))&&(isBacklogRelationshipTaskDate(taskDate(task),today)||today<'2026-12-13'&&relationshipTaskSendDay(taskDate(task))<today);
// Etapa virtual vencida: antes da correção de 13/12/2026 ela era pulada;
// daqui pra frente fica visível como vencida (só o backlog é pulado).
const elapsedStepSkipped=(value,today)=>isBacklogRelationshipTaskDate(value,today)||today<'2026-12-13'&&relationshipTaskSendDay(value)<today;
export function expireOverdueRelationshipTasks(tasks=[],today=relationshipToday()){
 return tasks.map(task=>isExpiredRelationshipTask(task,today)?{...task,status:'expired',expired_on:today,expired_reason:'Tarefa antiga encerrada na limpeza do backlog de 13/12/2026.'}:task);
}
const sortTasks=(a,b)=>(taskDate(a)??'9999-99-99').localeCompare(taskDate(b)??'9999-99-99')||Number(a.step_index??0)-Number(b.step_index??0)||String(a.id??a.step_key??'').localeCompare(String(b.id??b.step_key??''));
function categoryId(value){return ({ativo:'active',atrasado:'overdue',inativo:'inactive',interessado:'interested',perdido:'lost'}[fold(value)]??fold(value));}
function category(id,reason,automatic=true){return {...RELATIONSHIP_CATEGORIES.find(item=>item.id===id),reason,automatic};}
function profileOf(person={},profile={}){return {...person,...profile};}
export function isLost(profile={}){return profile.lost===true||profile.do_not_contact===true||profile.contact_preference==='do_not_contact'||categoryId(profile.category_override??profile.manual_category)==='lost';}
function hasResponse(cadence={}){return ANSWERS.has(cadence.response)||Boolean(day(cadence.last_response_on));}
function sentInitialComplete(cadence,tasks=[]){
  if(hasResponse(cadence))return false;
  if(day(cadence.initial_completed_on))return true;
  const keys=new Set(tasks.filter(task=>task.cadence_id===cadence.id&&isSent(task)).map(task=>String(task.step_key).toUpperCase()));
  const required=initialOffsets(cadence).map(offset=>'D'+offset);
  return required.every(key=>keys.has(key));
}
/** Old repeat procedures do not keep the same maintenance expired after a real return. */
export function currentRelationshipProcedures(procedures=[],today=relationshipToday()){
  const current=new Map();
  for(const procedure of procedures){
    const performed=day(procedure.performed_on);if(!performed||performed>today||['cancelled','superseded'].includes(procedure.status))continue;
    const key=(relationshipOffer(procedure)??('unidentified:'+procedure.id))+':'+fold(procedure.region??procedure.treatment_region??'');
    const prior=current.get(key);if(!prior||performed>day(prior.performed_on)||performed===day(prior.performed_on)&&String(procedure.created_at??'')>String(prior.created_at??''))current.set(key,procedure);
  }
  return [...current.values()];
}
/** Paciente x lead, pela definição da Geane: paciente é quem já fez algo
 * com ela OU contratou (mesmo sem ter sido atendida ainda); lead é quem só
 * entrou em contato ou só tem agendamento futuro. Derivado do histórico —
 * não é um campo editável nem muda a classificação clínica existente. */
export function classifyPatientType({procedures=[],appointments=[],contracts=[],confirmedPatient=false,confirmedPatientSource=null}={},today=relationshipToday()){
  if(confirmedPatient===true)return {id:'patient',label:'Paciente',reason:confirmedPatientSource==='agenda-hof'?'Paciente confirmada — já tinha dados no Agenda HOF.':'Paciente confirmada pela clínica.'};
  const performed=procedures.some(item=>!['cancelled','superseded'].includes(item.status)&&day(item.performed_on)&&day(item.performed_on)<=today);
  const attended=appointments.some(item=>['completed','attended'].includes(item.status)&&day(item.performed_on??item.scheduled_on??item.appointment_on)&&day(item.performed_on??item.scheduled_on??item.appointment_on)<=today);
  if(performed)return {id:'patient',label:'Paciente',reason:'Procedimento realizado registrado.'};
  if(attended)return {id:'patient',label:'Paciente',reason:'Atendimento concluído registrado.'};
  if(contracts.length)return {id:'patient',label:'Paciente',reason:'Contratação registrada, mesmo sem atendimento realizado.'};
  return {id:'lead',label:'Lead',reason:'Só entrou em contato; nenhum procedimento, atendimento ou contratação registrados.'};
}
export function procedurePlan(procedure={},options={}){
  const key=procedureKey(procedure.procedure_key??procedure.kind??procedure.name),definition=PROCEDURE_CATALOG.find(item=>item.id===key),performed=day(procedure.performed_on);
  const base={procedure_key:key,procedure_name:definition?.label??procedureName(procedure),maintenance_on:null,steps:[]};
  if(!definition||!performed||procedure.status==='cancelled')return base;
  // A cadência editada no catálogo (Procedimentos e precificação) prevalece
  // sobre a régua padrão; sem ela, vale o padrão. Valor inválido é ignorado.
  let override=null;
  try{override=normalizeProcedureCadence(options.cadence??null);}catch{override=null;}
  const planDays=override?.posDias??definition.days;
  // Protocol days always belong to the real procedure, including imported ones.
  // Adoption can omit an old stage; it must never move the procedure's clock.
  const anchor=performed,cutoff=day(options.skipBeforeOn??procedure.schedule_skip_before_on);
  const manual=Array.isArray(procedure.manual_steps)?procedure.manual_steps:[];
  let steps=planDays.map((offset,index)=>{const step=cadenceStepFor(override,offset);return {step_key:'D'+offset,step_index:index,scheduled_on:addRelationshipDays(anchor,offset),offset_days:offset,procedure_id:procedure.id,kind:'procedure',reason:`Acompanhamento de ${definition.label} · D${offset}`,step_label:offset===15&&key==='botox'?'D15–28 (inicialmente D15)':'D'+offset,purpose:step?.finalidade??relationshipPurposeFor({kind:'procedure',offset}),...(definition.window?.['D'+offset]?{window_end_on:addRelationshipDays(anchor,definition.window['D'+offset])}:{})};});
  for(const [index,item]of manual.entries()){
    if(item===null||typeof item!=='object'&&!Number.isInteger(item))continue;
    const offset=Number.isInteger(item)?item:Number(item.offset_days??item.days??item.day);
    const scheduled=day(item.scheduled_on??item.on)??(Number.isInteger(offset)&&offset>=0?addRelationshipDays(anchor,offset):null);
    if(!scheduled)continue;
    const stepKey=typeof item.step_key==='string'&&item.step_key.trim()?item.step_key.trim():Number.isInteger(offset)?'D'+offset:'manual_'+(index+1);
    const existing=steps.findIndex(step=>step.step_key===stepKey);
    const value={...(existing>=0?steps[existing]:{}),step_key:stepKey,step_index:existing>=0?steps[existing].step_index:steps.length,scheduled_on:scheduled,procedure_id:procedure.id,kind:'procedure',reason:typeof item.reason==='string'&&item.reason.trim()?item.reason.trim():`Acompanhamento de ${definition.label} definido pela equipe`,step_label:typeof item.label==='string'?item.label:stepKey,purpose:relationshipPurposeFor({kind:'procedure',stepKey}),manual:Boolean(day(item.scheduled_on??item.on))};
    if(existing>=0)steps[existing]=value;else steps.push(value);
  }
  if(override?.retornoDias!=null&&!planDays.includes(override.retornoDias))steps.push({step_key:'return',step_index:steps.length,scheduled_on:addRelationshipDays(anchor,override.retornoDias),procedure_id:procedure.id,kind:'procedure',reason:`Retorno de ${definition.label} · D${override.retornoDias}`,step_label:'Retorno',purpose:relationshipPurposeFor({kind:'procedure',offset:override.retornoDias})});
  if(override?.avisoVencimentoDias!=null)steps.push({step_key:'expired-warning',step_index:steps.length,scheduled_on:addRelationshipDays(anchor,override.avisoVencimentoDias),procedure_id:procedure.id,kind:'procedure',reason:`Avisar que ${definition.label} venceu · D${override.avisoVencimentoDias}`,step_label:'Aviso de vencimento',purpose:'manutencao'});
  const computedMaintenance=override?.novaSessaoDias!=null?addRelationshipDays(performed,override.novaSessaoDias):definition.maintenance_months?addRelationshipMonths(performed,definition.maintenance_months):definition.maintenance_days?addRelationshipDays(performed,definition.maintenance_days):null,maintenance=day(procedure.maintenance_on)??computedMaintenance;
  if(maintenance)steps.push({step_key:'maintenance',step_index:steps.length,scheduled_on:maintenance,procedure_id:procedure.id,kind:'procedure',maintenance:true,purpose:'manutencao',manual:procedure.manual_maintenance===true||procedure.payload?.manual_maintenance===true||Boolean(day(procedure.maintenance_on)&&maintenance!==computedMaintenance),reason:`Retomar o acompanhamento de manutenção de ${definition.label}.`,step_label:'Manutenção'});
  const unique=new Map(steps.map(step=>[step.step_key,step]));steps=[...unique.values()].filter(step=>!cutoff||step.manual||step.scheduled_on>=cutoff).sort(sortTasks);
  return {...base,maintenance_on:maintenance,maintenance_requires_evaluation:Boolean(definition.maintenance_evaluation&&!day(procedure.maintenance_on)),steps};
}
/** Plano de um procedimento com a cadência editada no catálogo, quando houver. */
export function procedurePlanForCatalog(procedure,clinicCatalog,options={}){
  return procedurePlan(procedure,{...options,cadence:cadenceOverrideForCatalog(clinicCatalog,procedureKey(procedure.procedure_key??procedure.kind??procedure.name))});
}
/** Cadência editada para um procedimento específico (ou null). */
export function cadenceOverrideForProcedure(clinicCatalog,procedure){
  if(!procedure)return null;
  return cadenceOverrideForCatalog(clinicCatalog,procedureKey(procedure.procedure_key??procedure.kind??procedure.name));
}
/** Mapa chave do procedimento -> cadência editada (só as que existem). */
export function cadenceOverridesByKey(clinicCatalog){
  const map={};
  if(!Array.isArray(clinicCatalog))return map;
  for(const item of clinicCatalog){
    const key=item.data?.procedureKey??item.procedureKey;
    if(!key||map[key])continue;
    try{const override=normalizeProcedureCadence(item.data?.cadencia??item.cadencia??null);if(override)map[key]=override;}catch{/* valor inválido: vale a régua padrão */}
  }
  return map;
}

/** Persisted operational anchor; never substitute the changing day on reads. */
export function relationshipScheduleAnchor(cadence={}){
  return day(cadence.payload?.schedule_anchor_on??cadence.schedule_anchor_on);
}
export const relationshipScheduleCutoff=cadence=>day(cadence?.payload?.schedule_skip_before_on??cadence?.schedule_skip_before_on);
const startsAtD1=cadence=>String(cadence.payload?.schedule_start_step??cadence.payload?.start_step??'').toUpperCase()==='D1';
const initialOffsets=cadence=>cadenceKind(cadence)==='quote'||startsAtD1(cadence)?[1,3,7]:[0,1,3,7];
const manualTaskSchedule=task=>task?.payload?.manual_schedule===true||task?.manual_schedule===true||task?.manual===true||/^manual_resume_|^resume_/.test(String(task?.step_key));
/** Skipped for adoption is a projection, never a confirmed or invented send. */
export function relationshipTaskSkipped(task={},cadence={}){
  const cutoff=relationshipScheduleCutoff(cadence),date=taskDate(task);
  return Boolean(cutoff&&date&&relationshipTaskSendDay(date)<cutoff&&taskStatus(task)==='pending'&&!manualTaskSchedule(task)&&['procedure','interested','lead','quote','reactivation'].includes(cadenceKind(cadence)));
}
function initialSchedule(cadence,offset,{procedure,quote,tasks=[],today=relationshipToday()}={}){
  const kind=cadenceKind(cadence),cutoff=relationshipScheduleCutoff(cadence),d0=tasks.find(task=>isSent(task)&&String(task.step_key).toUpperCase()==='D0');
  const factualOrigin=cutoff?day(cadence.payload?.schedule_origin_on):null,operationAnchor=cutoff?null:relationshipScheduleAnchor(cadence),first=factualOrigin??day(cadence.first_sent_on)??sentDate(d0);
  const anchor=operationAnchor??(kind==='quote'?day(quote?.presented_on)??day(cadence.payload?.presented_on)??first??day(cadence.started_on):first??day(cadence.started_on));
  const firstInstant=operationAnchor?instant(cadence.payload?.schedule_anchor_at):instant(kind==='quote'?quote?.presented_at??cadence.anchor_at??cadence.payload?.presented_at:factualOrigin?(cadence.first_sent_on===factualOrigin?cadence.first_sent_at:null)??(sentDate(d0)===factualOrigin?d0?.sent_at:null):cadence.first_sent_at??d0?.sent_at);
  const scheduledAt=offset!==0&&firstInstant?new Date(Date.parse(firstInstant)+offset*86400000).toISOString():null;
  return {scheduled_on:scheduledAt?day(scheduledAt):offset===0?anchor??day(cadence.started_on)??today:anchor?addRelationshipDays(anchor,offset):null,scheduled_at:scheduledAt};
}
/** Project only pending automatic dates; historical sends and agreements stay exact. */
export function scheduleRelationshipTask(task={},cadence={},options={}){
  if(taskStatus(task)!=='pending'||manualTaskSchedule(task))return {...task};
  const kind=cadenceKind(cadence),key=String(task.step_key??'');
  if(kind==='procedure'&&options.procedure){
    const step=procedurePlan(options.procedure,{cadence:options.cadence}).steps.find(item=>item.step_key===key);
    return step?{...task,scheduled_on:step.scheduled_on,scheduled_at:null,manual:step.manual===true,...(step.window_end_on?{window_end_on:step.window_end_on}:{})}:{...task};
  }
  const match=/^D(\d+)$/i.exec(key);
  if(['interested','lead','quote'].includes(kind)&&match){
    const schedule=initialSchedule(cadence,Number(match[1]),options);
    return schedule.scheduled_on?{...task,...schedule}:{...task};
  }
  if(kind==='reactivation'&&/^reactivation/i.test(key)){
    const planned=reactivationPlan(cadence,(options.tasks??[]).filter(isSent),{},options.today??relationshipToday());
    return {...task,scheduled_on:planned.scheduled_on,scheduled_at:planned.scheduled_at};
  }
  return {...task};
}
// A category selection has its own history. Editing a club badge, sending a
// message or updating a payment must not renew an old manual classification.
function categorySelectedAt(profile,events){
  const selections=events.filter(event=>{
    if((event.kind??event.type)!=='profile')return false;
    const payload=event.payload??{},request=payload.request??{};
    return Object.hasOwn(request,'categoryOverride')||payload.before?.category_override!==payload.after?.category_override;
  }).map(event=>instant(event.created_at??event.occurred_at)).filter(Boolean).sort();
  return selections.at(-1)??instant(profile.created_at);
}
function visitAfterSelection(visit,selectedAt){
  const performed=day(visit.performed_on??visit.scheduled_on??visit.appointment_on),selectedDay=day(selectedAt);
  if(!performed||!selectedDay)return false;
  if(performed!==selectedDay)return performed>selectedDay;
  // Dates alone cannot order two events on the same day. Only a visit recorded
  // on its real day can supersede a category selected earlier that day.
  const recordedAt=instant(visit.completed_at??visit.created_at);
  return Boolean(recordedAt&&day(recordedAt)===performed&&recordedAt>selectedAt);
}
export function classifyPatient({person={},profile={},procedures=[],cadences=[],tasks=[],appointments=[],events=[],contracts=[],cadenceByKey={}}={},today=relationshipToday()){
  const planFor=item=>procedurePlan(item,{cadence:cadenceByKey[procedureKey(item.procedure_key??item.kind??item.name)]??null});
  const data=profileOf(person,profile);
  const override=categoryId(data.category_override??data.manual_category);
  const manualClinicalStatus=['active','inactive'].includes(override)&&events.some(event=>(event.kind??event.type)==='profile'&&event.payload?.request?.categoryOverride===override);
  if(data.special_offer_only&&!manualClinicalStatus)return {...category('lost','Sem resposta após várias tentativas. Somente condição especial escolhida manualmente.',false),label:'Perdido · Somente condição especial'};
  if(isLost(data)&&!manualClinicalStatus)return category('lost','Preferência de não receber contato registrada.',false);
  const performed=procedures.filter(item=>!['cancelled','superseded'].includes(item.status)&&day(item.performed_on)&&day(item.performed_on)<=today);
  const attended=appointments.filter(item=>['completed','attended'].includes(item.status)&&day(item.performed_on??item.scheduled_on??item.appointment_on)&&day(item.performed_on??item.scheduled_on??item.appointment_on)<=today);
  const selectedAt=categorySelectedAt(data,events),superseded=['inactive','interested','overdue'].includes(override)&&[...performed,...attended].some(visit=>visitAfterSelection(visit,selectedAt));
  if(RELATIONSHIP_CATEGORIES.some(item=>item.id===override)&&!superseded)return category(override,'Categoria escolhida manualmente pela equipe.',false);
  const automatic=(id,reason)=>({...category(id,reason),...(superseded?{manual_override_superseded:true,reason:reason+' A classificação manual anterior foi atualizada após um novo atendimento realizado.'}:{})});
  const current=currentRelationshipProcedures(offerCompletions(procedures,attended),today),expired=current.map(item=>({procedure:item,maintenance:planFor(item).maintenance_on})).filter(item=>item.maintenance&&item.maintenance<=today);
  const visits=[...performed.map(item=>day(item.performed_on)),...attended.map(item=>day(item.performed_on??item.scheduled_on??item.appointment_on))];
  const lastReturn=visits.sort().at(-1)??null;
  const longExpired=expired.find(item=>relationshipDaysBetween(item.maintenance,today)>90&&(!lastReturn||lastReturn<=item.maintenance));
  const latestResponse=[day(data.resumed_at),day(data.last_response_on)].filter(value=>value&&value<=today).sort().at(-1);
  const unresponsive=cadences.find(item=>{
    if(!['interested','lead','quote'].includes(cadenceKind(item))||!sentInitialComplete(item,tasks))return false;
    const initialEnd=day(item.initial_completed_on)??tasks.filter(task=>task.cadence_id===item.id&&isSent(task)&&String(task.step_key).toUpperCase()==='D7').map(sentDate).sort().at(-1)??day(item.last_sent_on);
    if(initialEnd&&lastReturn&&lastReturn>=initialEnd)return false;
    return !latestResponse||!initialEnd||latestResponse<initialEnd;
  });
  if(longExpired)return automatic('inactive',`Mais de 90 dias desde a manutenção de ${procedureName(longExpired.procedure)}, sem retorno registrado.`);
  if(unresponsive)return automatic('inactive','Cadência inicial concluída sem resposta registrada; reativação permanece elegível.');
  if(expired.length)return automatic('overdue',`Manutenção de ${expired.map(item=>procedureName(item.procedure)).join(', ')} atingida ou vencida.`);
  const scheduled=appointments.some(item=>!['cancelled','no_show','completed','attended'].includes(item.status)&&day(item.scheduled_on??item.appointment_on)&&day(item.scheduled_on??item.appointment_on)>=today)||cadences.some(item=>['scheduled','agendou'].includes(item.response)&&day(item.appointment_on??item.payload?.appointment_on)&&day(item.appointment_on??item.payload?.appointment_on)>=today);
  if(performed.length||attended.length||scheduled||contracts.length)return automatic('active',contracts.length&&!performed.length&&!attended.length&&!scheduled?'Contratação registrada; a realização clínica permanece pendente.':scheduled?'Procedimento agendado e nenhuma manutenção vencida.':performed.length?'Procedimentos realizados sem manutenção vencida registrada.':'Atendimento realizado e nenhuma manutenção vencida registrada.');
  return automatic('interested','Ainda não há procedimento realizado registrado.');
}
export function patientBadges(profile={},procedures=[],today=relationshipToday()){
  const explicit=Number(profile.total_spent??profile.recorded_spend),hasExplicit=profile.total_spent!==null&&profile.total_spent!==undefined&&profile.total_spent!==''||profile.recorded_spend!==null&&profile.recorded_spend!==undefined&&profile.recorded_spend!=='';
  const computed=procedures.filter(item=>item.status!=='cancelled'&&day(item.performed_on)&&day(item.performed_on)<=today).reduce((total,item)=>total+(Number.isFinite(Number(item.amount))&&Number(item.amount)>0?Number(item.amount):0),0);
  const snapshot=Number(profile.spent_procedure_total_at_override??0);
  const total=(hasExplicit&&Number.isFinite(explicit)?Math.max(0,explicit-(Number.isFinite(snapshot)?Math.max(0,snapshot):0)):0)+computed;
  const selected=[];if(profile.club_botox??profile.botox_member)selected.push('botox');if(profile.club_skin??profile.skin_member)selected.push('skin');if(total>=20000)selected.push('vip');
  return {badges:RELATIONSHIP_BADGES.filter(item=>selected.includes(item.id)).map(item=>({...item})),total_spent:total};
}
/** Membership follows its current agreement; it never records a visit or a payment. */
export function patientClubMemberships(profile={},entries=[],procedures=[],today=relationshipToday()){
 const members=new Map(),known={botox:'Clube do Botox',skin:SKIN_CLUB_NAME},sources=new Map();
 const add=(kind,name,entry,dates={})=>{const id=known[kind]?kind:'club:'+(entry?.data?.chartData?.pricing?.catalogId||entry?.data?.pricing?.catalogId||fold(name)),previous=members.get(id),automatic=Boolean(entry);members.set(id,{...previous,id,kind:known[kind]?kind:'other',name:known[kind]||name,label:'Membro '+(known[kind]||name),automatic:automatic||Boolean(previous?.automatic),manual:!entry||Boolean(previous?.manual),...(entry?{entryId:entry.id,...dates}:{})});if(entry){const list=sources.get(id)||[];list.push(entry);sources.set(id,list);}};
 if(profile.club_botox??profile.botox_member)add('botox',known.botox);if(profile.club_skin??profile.skin_member)add('skin',known.skin);
 for(const entry of entries){const d=entry.data||{};if(entry.archived||['cancelled','inactive'].includes(d.status))continue;let protocol,name;
  if(entry.kind==='contract'){protocol=d.chartData?.protocol;name=d.title||d.chartData?.groupName||d.chartData?.name;}
  else if(entry.kind==='procedure-detail'){const agreement=entry.data?.contractId&&entries.find(row=>row.id===entry.data.contractId);if(agreement&&(agreement.archived||agreement.data?.status==='cancelled'))continue;const procedure=procedures.find(row=>row.id===d.procedureId);if(procedure&&['cancelled','superseded'].includes(procedure.status))continue;protocol=d.protocol;name=d.groupName||d.name;}
  else if(entry.kind==='planning'&&d.mode==='botox-club'){protocol={type:'annual-club',clubKind:'botox',startOn:d.startOn,endOn:d.endOn};name=known.botox;}
  // Contratação nascida quando o item do clube estava salvo como
  // Procedimento (caso Ingrid, 15/12/2026): o protocolo ficou sem
  // type/clubKind de clube e a ficha mostrava 1/3, mas Planos não
  // contava a paciente. Clube conhecido pelo título/preço do catálogo
  // entra mesmo assim; combo genérico continua fora.
  const pricing=d.chartData?.pricing||d.pricing||(d.terms?.items||[]).find(row=>row.pricing)?.pricing||{};
  const clubText=fold([name,pricing.name,d.chartData?.name].filter(Boolean).join(' '));
  const inferredKind=/clube do botox|glow 365|clube botox|^clube [23]x\b|clube full face/.test(clubText)?'botox':/pele em dia|clube da pele/.test(clubText)?'skin':null;
  const isClub=protocol?.type==='annual-club'||pricing.catalogType==='annual-club'||(entry.kind==='contract'&&inferredKind&&(d.terms?.items?.length||Number(d.amount)>0));
  if(!isClub)continue;const startOn=day(protocol?.startOn)||day(entry.kind==='contract'?d.contractedOn:entry.kind==='procedure-detail'?procedures.find(row=>row.id===d.procedureId)?.performed_on:d.startOn),endOn=day(protocol?.endOn)||(startOn?addRelationshipMonths(startOn,12):null);if(!startOn||startOn>today||!endOn||endOn<today)continue;
  const kind=['botox','skin'].includes(protocol?.clubKind)?protocol.clubKind:['botox','skin'].includes(pricing.clubKind)?pricing.clubKind:inferredKind||protocol?.clubKind||'other',title=known[kind]||String(name||'Clube anual').trim();add(kind,title,entry,{startOn,endOn});
 }
 // Progresso de sessões ("1/3 sessões realizadas", pedido da Geane): o
 // total do plano e quantas sessões já foram feitas, por membro. Glow 365
 // · Clube do Botox → ciclos do plano (a cada 4 meses = 3 atendimentos,
 // "3 aplicações"; semestral = 2, "2 aplicações") ou contrato anual com
 // 2 ou 3 itens (mesmos rótulos); clube anual por contrato → itens
 // contratados (terms) e utilizações vinculadas ao contrato (vínculo
 // contract-use, sessões do combo e agendamentos realizados). Sem plano
 // registrado, não há total conhecido — não inventar progresso.
 for(const member of members.values()){
  member.sessionsDone=null;member.sessionsTotal=null;member.planLabel=member.name;
  const src=sources.get(member.id)||[];
  const botoxPlan=src.find(row=>row.kind==='planning'&&row.data?.mode==='botox-club');
  if(botoxPlan){
   const total=botoxPlan.data.plan==='4-month'?3:2;
   const attended=new Set(entries.filter(row=>row.kind==='appointment'&&row.data?.botoxClubId===botoxPlan.id&&['attended','completed'].includes(row.data?.status)&&Number.isInteger(row.data?.botoxClubCycle)).map(row=>row.data.botoxClubCycle));
   member.sessionsTotal=total;member.sessionsDone=attended.size;member.planLabel=total===3?'3 aplicações':'2 aplicações';
   continue;
  }
  const contract=src.find(row=>row.kind==='contract');
  if(contract){
   // Vínculo com a variante do catálogo (caso Ingrid, 15/12/2026): a
   // contratação já tinha valores do 3x novos, mas a membership perdia
   // catalogId/total e Planos casava no Clube do Botox genérico.
   const cd=contract.data||{},item=(cd.terms?.items||[]).find(row=>row.catalogId||row.pricing?.catalogId)||{};
   member.catalogId=cd.chartData?.catalogId||cd.chartData?.pricing?.catalogId||cd.catalogId||cd.pricing?.catalogId||item.catalogId||item.pricing?.catalogId||null;
   member.catalogName=cd.chartData?.pricing?.name||cd.pricing?.name||item.pricing?.name||null;
   const total=Number(cd.amount??cd.chartData?.pricing?.finalPrice??item.pricing?.finalPrice);
   if(total>0)member.total=total;
   const installments=Number(cd.terms?.installments??cd.chartData?.protocol?.installments);
   if(total>0&&installments>0)member.monthlyPrice=Math.round(total/installments*100)/100;
   const items=contract.data?.terms?.items||[];
   if(items.length&&items.every(item=>Number.isInteger(item.quantity)&&item.quantity>0)){
    member.sessionsTotal=items.reduce((sum,item)=>sum+item.quantity,0);
    const usedProcedures=new Set();
    let linked=0;
    for(const row of entries){
     if(row.kind==='planning'&&row.data?.mode==='contract-use'&&row.data?.linked!==false&&row.data?.targetType==='contract'&&row.data?.targetId===contract.id){linked+=row.data.quantity||1;continue;}
     if(row.kind==='combo-session'&&row.data?.status==='completed')for(const item of row.data.items||[]){if(item.procedureId&&entries.some(detail=>detail.kind==='procedure-detail'&&detail.data?.contractId===contract.id&&detail.data?.procedureId===item.procedureId))usedProcedures.add(item.procedureId);}
     if(row.kind==='appointment'&&['attended','completed'].includes(row.data?.status)&&row.data?.contractSession?.targetType==='contract'&&row.data?.contractSession?.targetId===contract.id&&row.data?.procedureId)usedProcedures.add(row.data.procedureId);
    }
    member.sessionsDone=linked+usedProcedures.size;
    member.planLabel=member.kind==='botox'&&(member.sessionsTotal===2||member.sessionsTotal===3)?(member.sessionsTotal===3?'3 aplicações':'2 aplicações'):(contract.data?.title||member.name);
   }
  }
 }
 // Regra da Geane (15/12/2026): todas as sessões realizadas, clube encerrado.
 for(const member of members.values()){if(Number.isInteger(member.sessionsTotal)&&member.sessionsTotal>0&&Number.isInteger(member.sessionsDone)&&member.sessionsDone>=member.sessionsTotal){member.status='encerrado';member.closed=true;}}
 return [...members.values()];
}
export function canMessagePatient(patient={},task={}){
  const profile=patient.profile?profileOf(patient,patient.profile):patient;
  const explicitCampaign=task.campaign_specific===true||task.payload?.campaign_specific===true||task.payload?.campaign===true||task.campaign===true;
  if(profile.special_offer_only&&!isLost(profile))return explicitCampaign?{allowed:true,reason:''}:{allowed:false,reason:'Sem resposta após várias tentativas: somente condição especial escolhida manualmente.'};
  if(isLost(profile)||patient.category_id==='lost'||patient.category?.id==='lost')return {allowed:false,reason:'Paciente perdido: nenhum contato de mensagem deve ser criado.'};
  const kind=cadenceKind(task),commercial=COMMERCIAL.has(kind)&&kind!=='procedure';
  if(commercial&&(profile.contact_preference==='no_interest'||profile.no_interest===true)&&task.campaign_specific!==true&&task.payload?.campaign_specific!==true&&task.payload?.campaign!==true&&task.campaign!==true)return {allowed:false,reason:'Sem interesse: fora das negociações e da reativação periódica; somente campanha específica autorizada.'};
  return {allowed:true,reason:''};
}
/** Returns the current plan; a confirmed prior send is required before the next step. */
export function nextCadenceTask(cadence={},options={}){
  const {tasks=[],procedure=null,quote=null,profile={},today=relationshipToday()}=options;
  const kind=cadenceKind(cadence),permission=canMessagePatient(profile,{...cadence,kind});
  const own=tasks.filter(task=>!task.cadence_id||task.cadence_id===cadence.id),sent=own.filter(isSent),pending=own.filter(task=>taskStatus(task)==='pending'&&!isExpiredRelationshipTask(task,today)).sort(sortTasks);
  if(!permission.allowed||['completed','closed','cancelled'].includes(cadence.status)||offerFulfilled(cadence,options.procedures??[],today))return null;
  const context={cadence_id:cadence.id,person_id:cadence.person_id,procedure_id:cadence.procedure_id??procedure?.id??null,quote_id:cadence.quote_id??quote?.id??null,kind,campaign_specific:cadence.campaign_specific===true||cadence.payload?.campaign_specific===true||cadence.payload?.campaign===true||cadence.campaign===true};
  const resume=day(cadence.manual_resume_on??cadence.resume_on);
  if(resume){const key='resume_'+resume,existing=pending.find(task=>/^manual_resume_|^resume_/.test(String(task.step_key)));if(existing)return {...context,...existing,scheduled_on:taskDate(existing),scheduled_at:null,manual:true};if(sent.some(task=>task.step_key===key||/^manual_resume_/.test(String(task.step_key))&&sentDate(task)>=resume))return null;return {...context,step_key:key,step_index:Number(cadence.next_step??0),scheduled_on:resume,scheduled_at:null,reason:'Retomar na data escolhida pela equipe; prevalece sobre a cadência automática.',manual:true};}
  if(cadence.status==='paused')return null;
  if(kind!=='procedure'&&hasResponse(cadence)&&kind!=='manual'&&kind!=='campaign')return null;
  const availablePending=pending.map(task=>scheduleRelationshipTask(task,cadence,{procedure,quote,tasks:own,today})).filter(task=>!relationshipTaskSkipped(task,cadence)).sort(sortTasks);
  if(availablePending.length){const scheduled=availablePending[0];return {...context,...scheduled,scheduled_on:taskDate(scheduled)};}
  const sentKeys=new Set(sent.map(task=>String(task.step_key).toUpperCase()));
  if(kind==='procedure'){
    if(!procedure)return null;
    const plan=procedurePlan(procedure,{skipBeforeOn:relationshipScheduleCutoff(cadence),cadence:options.cadence}),next=plan.steps.find(step=>!sentKeys.has(step.step_key.toUpperCase())&&!(step.scheduled_on&&elapsedStepSkipped(step.scheduled_on,today))&&!own.some(task=>task.step_key===step.step_key&&['cancelled','expired'].includes(taskStatus(task))));
    return next?{...context,...next}:null;
  }
  if(kind==='manual'||kind==='campaign'){
    if(sent.length)return null;
    const date=day(cadence.scheduled_on??cadence.started_on??cadence.payload?.scheduled_on);
    if(date&&elapsedStepSkipped(date,today))return null;
    return {...context,step_key:'manual',step_index:0,scheduled_on:date,reason:cadence.reason??cadence.payload?.reason??'Contato definido manualmente pela equipe.'};
  }
  if(kind==='reactivation')return reactivationPlan(cadence,sent,context,today);
  if(!['interested','lead','quote'].includes(kind))return null;
  const offsets=initialOffsets(cadence),cutoff=relationshipScheduleCutoff(cadence);
  const skippedOffset=offset=>{const schedule=initialSchedule(cadence,offset,{procedure,quote,tasks:own,today});return Boolean(schedule.scheduled_on&&(elapsedStepSkipped(schedule.scheduled_on,today)||cutoff&&relationshipTaskSendDay(schedule.scheduled_on)<cutoff));};
  const lastActual=sent.slice().sort((a,b)=>(instant(a.sent_at)??sentDate(a)).localeCompare(instant(b.sent_at)??sentDate(b))).at(-1);
  const initialComplete=day(cadence.initial_completed_on)||offsets.every(offset=>sentKeys.has('D'+offset)||skippedOffset(offset))||/^manual_resume_|^resume_/.test(String(lastActual?.step_key));
  if(initialComplete){
    const adoptedEnd=cutoff?initialSchedule(cadence,Math.max(...offsets),{procedure,quote,tasks:own,today}).scheduled_on:null;
    return reactivationPlan(cadence,sent,context,today,adoptedEnd);
  }
  const offset=offsets.find(value=>!sentKeys.has('D'+value)&&!skippedOffset(value));
  const schedule=initialSchedule(cadence,offset,{procedure,quote,tasks:own,today});
  if(offset!==0&&!schedule.scheduled_on)return null;
  // Only stages prior to the fixed adoption cutoff can be dispensed with.
  const previousIndex=offsets.indexOf(offset)-1;
  if(previousIndex>=0&&!sentKeys.has('D'+offsets[previousIndex])&&!skippedOffset(offsets[previousIndex]))return null;
  return {...context,step_key:'D'+offset,step_index:offsets.indexOf(offset),...schedule,reason:kind==='quote'?`Retorno do orçamento · D${offset} desde a apresentação.`:`Contato inicial e follow-up · D${offset} desde a conversa registrada.`,step_label:offset===0?'Primeiro contato':`Follow-up D${offset}`};
}
function reactivationPlan(cadence,sent,context,today,adoptedInitialEnd=null){
  const reactivations=sent.map(task=>({task,number:Number(/^reactivation[_:-]?(\d+)$/i.exec(String(task.step_key))?.[1]??0)})).filter(item=>item.number>0);
  const last=sent.slice().sort((a,b)=>(instant(a.sent_at)??sentDate(a)).localeCompare(instant(b.sent_at)??sentDate(b))).at(-1);
  const lastKnown=[sentDate(last),day(cadence.last_sent_on),day(cadence.initial_completed_on),adoptedInitialEnd,day(cadence.payload?.schedule_origin_on),day(cadence.started_on)].filter(Boolean).sort().at(-1)??today,cutoff=relationshipScheduleCutoff(cadence),operationAnchor=cutoff?null:relationshipScheduleAnchor(cadence),lastOn=operationAnchor&&operationAnchor>lastKnown?operationAnchor:lastKnown;
  const initialRestart=!cutoff&&startsAtD1(cadence)&&sent.length===0,baseInterval=initialRestart?1:60,cycles=cutoff?Math.max(1,Math.ceil(relationshipDaysBetween(lastOn,cutoff)/60)):1,interval=baseInterval*cycles;
  const lastInstant=initialRestart?instant(cadence.payload?.schedule_anchor_at):operationAnchor&&operationAnchor>lastKnown?instant(cadence.payload?.schedule_anchor_at):sentDate(last)===lastKnown?instant(last?.sent_at):day(cadence.last_sent_on)===lastKnown?instant(cadence.last_sent_at):null,scheduledAt=lastInstant?new Date(Date.parse(lastInstant)+interval*86400000).toISOString():null;
  let number=Math.max(0,...reactivations.map(item=>item.number))+1;
  let scheduledOn=scheduledAt?day(scheduledAt):addRelationshipDays(lastOn,interval),nextScheduledAt=scheduledAt;
  // Ciclo de reativação do backlog antigo é pulado na limpeza única;
  // ciclo vencido daqui pra frente fica visível como vencido.
  while(scheduledOn&&elapsedStepSkipped(scheduledOn,today)){number++;scheduledOn=addRelationshipDays(scheduledOn,60);if(nextScheduledAt)nextScheduledAt=new Date(Date.parse(nextScheduledAt)+60*86400000).toISOString();}
  return {...context,kind:'reactivation',step_key:'reactivation_'+number,step_index:Number(cadence.next_step??0)+number,scheduled_on:scheduledOn,scheduled_at:nextScheduledAt,reason:initialRestart?'Primeira retomada a partir do início deste acompanhamento.':'Reaproximação respeitosa, 60 dias após a última tentativa enviada.',step_label:'Reativação '+number,reactivation_index:number};
}
const firstName=value=>String(value??'').trim().split(/\s+/)[0]??'';
const lastRecordedVisit=(procedures=[],appointments=[],today=relationshipToday())=>[...procedures.filter(item=>item.status!=='cancelled').map(item=>day(item.performed_on)),...appointments.filter(item=>['completed','attended'].includes(item.status)).map(item=>day(item.performed_on??item.scheduled_on??item.appointment_on))].filter(value=>value&&value<=today).sort().at(-1)??null;
/** Editable factual draft. Only the explicitly saved structured context is used. */
export function personalizeMessage(patient={},task={},options={}){
  const permission=canMessagePatient(patient,task);
  if(!permission.allowed)return {text:'',greeting:'',body:'',closing:'',context:'Contato bloqueado',reason:permission.reason,blocked:true,editable:true,automaticSending:false};
  const name=firstName(patient.name??patient.cells?.[1]),greeting=name?`Oi, ${name}!`:'Oi!';
  const procedures=patient.procedures??[],procedure=procedures.find(item=>item.id===task.procedure_id),quote=(patient.quotes??[]).find(item=>item.id===task.quote_id);
  const cadenceByKey=options.cadenceByKey??{},planFor=item=>procedurePlan(item,{cadence:cadenceByKey[procedureKey(item.procedure_key??item.kind??item.name)]??null});
  const related=task.procedure_name??(procedure?procedureName(procedure):quote?.procedure_name),kind=cadenceKind(task),key=String(task.step_key??''),badges=patient.badges??[];
  const member=id=>badges.some(item=>(typeof item==='string'?item:item.id)===id);
  const interest=String(patient.interest??patient.cells?.[5]??'').trim();
  let context,messageProcedure=related,reactivationPerformed=false;
  if(kind==='procedure'){
    context=relationshipTaskDisplayName(task,{performed_on:day(procedure?.performed_on)});
  } else if(kind==='quote'){
    context='Acompanhamento do orçamento'+(related?' de '+related:'');
  } else if(kind==='reactivation'||/^reactivation/i.test(key)){
    const today=options.today??relationshipToday(),current=currentRelationshipProcedures(procedures,today),expired=current.map(item=>({procedure:item,maintenance:planFor(item).maintenance_on})).filter(item=>item.maintenance&&item.maintenance<=today).sort((a,b)=>a.maintenance.localeCompare(b.maintenance));
    const recent=current.slice().sort((a,b)=>String(b.performed_on).localeCompare(String(a.performed_on)))[0];
    const focus=task.offer_key&&related?related:expired.length?procedureName(expired[0].procedure):related??(recent?procedureName(recent):interest||null);
    const savedVisit=day(patient.last_visit_on),lastVisit=savedVisit&&savedVisit<=today?savedVisit:lastRecordedVisit(procedures,patient.appointments??[],today),elapsed=lastVisit?relationshipDaysBetween(lastVisit,today):null;
    messageProcedure=focus;
    reactivationPerformed=current.some(item=>procedureKey(item.procedure_key)===procedureKey(focus)||fold(procedureName(item))===fold(focus));
    context='Reaproximação'+(focus?' · '+focus:'')+(expired.length?' · Manutenção vencida':'')+(lastVisit?` · Última visita registrada: ${dateLabel(lastVisit)} (há ${elapsed} ${elapsed===1?'dia':'dias'})`:'');
  } else {
    context=kind==='manual'?'Contato combinado':'Continuidade da conversa';
  }
  const messageProcedureKey=procedureKey(kind==='reactivation'||/^reactivation/i.test(key)?messageProcedure:procedure?.procedure_key??messageProcedure);
  const botoxMember=member('botox')&&(messageProcedureKey==='botox'||fold(messageProcedure??interest).includes('botox'));
  const skinMember=member('skin')&&(['cleansing','peeling','microneedling'].includes(messageProcedureKey)||/pele|peeling|microagulhamento/i.test(messageProcedure??interest));
  if(botoxMember)context+=' · Clube do Botox';if(skinMember)context+=' · '+SKIN_CLUB_NAME;
  const {body:generatedBody,closing,sender}=relationshipMessageCopy({kind,stepKey:key,related:messageProcedure,interest,performedLabel:day(procedure?.performed_on)?dateLabel(procedure.performed_on):'',variant:Number(options.variant??task.reactivation_index??/^reactivation[_:-]?(\d+)$/i.exec(key)?.[1]??1),history:options.history??[],maintenance:/maintenance|manutencao/i.test(key)||task.maintenance===true,botoxReview:procedureKey(procedure?.procedure_key)==='botox'&&/^D(?:15|2\d|28)$/i.test(key),reactivationPerformed,botoxMember,skinMember,vip:member('vip')});
  // Mensagem escrita pela Geane na cadência editada prevalece sobre o texto gerado.
  const customStep=kind==='procedure'?cadenceStepFor(cadenceByKey[messageProcedureKey]??null,Number(/^D(\d+)$/i.exec(key)?.[1]??NaN)):null;
  const body=customStep?.mensagem?fillMessageTemplate(customStep.mensagem,{name,procedure:messageProcedure||'',date:day(procedure?.performed_on)?dateLabel(procedure.performed_on):''}):generatedBody;
  return {text:[[greeting,sender].filter(Boolean).join(' '),body,closing].filter(Boolean).join('\n\n'),greeting,body,closing,sender,context,reason:task.reason??context,blocked:false,editable:true,automaticSending:false};
}
function weekEnd(today){const weekday=new Date(today+'T12:00:00Z').getUTCDay();return addRelationshipDays(today,(7-weekday)%7);}
function chartAppointments(entries,events,procedures){
  const activeProcedure=(id,entry)=>procedures.find(procedure=>procedure.id===id&&procedure.person_id===entry.person_id&&!['cancelled','superseded'].includes(procedure.status));
  const completionOffer=source=>({id:source.id,offer_key:relationshipOffer(source),procedure_key:source.procedure_key??source.procedureKey??null,procedure_name:source.procedure_name??source.name??source.title??procedureName(source),region:source.region??source.treatment_region??null});
  const linkedOffers=entry=>{
    const data=entry.data??{};
    if(entry.kind==='combo-session')return (data.items??[]).flatMap(item=>{const procedure=activeProcedure(item.procedureId,entry);return procedure?[completionOffer(procedure)]:[];});
    if(data.procedureId){const procedure=activeProcedure(data.procedureId,entry);return procedure?[completionOffer(procedure)]:[];}
    if(data.contractId){const contract=entries.find(row=>row.id===data.contractId&&row.person_id===entry.person_id&&row.kind==='contract'&&!row.archived&&row.data?.status!=='cancelled');return contract?[completionOffer({id:contract.id,...contract.data})]:[];}
    if(data.botoxClubId){const club=entries.find(row=>row.id===data.botoxClubId&&row.person_id===entry.person_id&&row.kind==='planning'&&!row.archived&&row.data?.mode==='botox-club'&&row.data.status!=='cancelled');return club?[completionOffer({id:club.id,procedure_key:'botox',procedure_name:'Botox'})]:[];}
    return undefined;
  };
  return entries.filter(entry=>!entry.archived&&['appointment','combo-session'].includes(entry.kind)).filter(entry=>entry.kind!=='combo-session'||entry.data?.status==='completed'&&entry.data?.items?.some(item=>procedures.some(procedure=>procedure.id===item.procedureId&&!['cancelled','superseded'].includes(procedure.status)))).map(entry=>{
    const data=entry.data??{},completion_offers=linkedOffers(entry),completed=events.filter(event=>event.kind==='chart:patient-chart-save'&&event.payload?.after?.id===entry.id&&event.payload.after.data?.status==='completed'&&event.payload.before?.data?.status!=='completed').map(event=>instant(event.created_at)).filter(Boolean).sort().at(-1);
    return {id:entry.id,source:entry.kind,procedure_name:data.title??data.name??completion_offers?.map(offer=>offer.procedure_name).filter(Boolean).join(' + ')??null,procedure_key:data.procedureKey??completion_offers?.[0]?.procedure_key??null,status:data.status==='missed'?'no_show':data.status,scheduled_on:data.performedOn??data.scheduledOn,scheduled_time:data.scheduledTime||null,created_at:entry.created_at,completed_at:completed,durationMinutes:data.durationMinutes??null,visitType:data.visitType??null,procedures:Array.isArray(data.procedures)?data.procedures:[],professional:data.professional||null,room:data.room||null,notes:data.notes||'',history:Array.isArray(data.history)?data.history:[],cancelReason:data.cancelReason||'',...(completion_offers?{completion_offers}:{})};
  });
}
/** Grade de planejamento semanal (doc §4): leitura sobre o estado
 * existente. Cada tarefa pendente cai em uma única categoria; o clique
 * no número abre a lista da categoria naquele dia (ids na célula). */
export const WEEK_GRID_CATEGORIES = [
  {id:'post_procedure',label:'Pós-procedimento'},
  {id:'follow_up',label:'Acompanhamento de resultados'},
  {id:'maintenance',label:'Manutenção'},
  {id:'commercial',label:'Comercial'},
  {id:'clubs',label:'Clubes'},
  {id:'reactivation',label:'Reativação'},
];
const WEEKDAY_LABELS=['Seg','Ter','Qua','Qui','Sex'];
export function weekGridCategoryFor(task={},patient={}){
  const kind=task.kind??'';
  const key=String(task.step_key??'');
  if(kind==='reactivation'||/^reactivation/i.test(key))return 'reactivation';
  if(key==='maintenance'||task.maintenance===true)return 'maintenance';
  if(task.commercial||['interested','lead','quote','campaign'].includes(kind))return 'commercial';
  if(kind==='procedure'){
    const procedure=procedureKey(task.procedure_key??task.offer_key??task.procedure_name);
    const offset=Number(/^D(\d+)$/i.exec(key)?.[1]??NaN);
    const clubMember=Boolean(patient.club_botox||patient.club_skin||(patient.badges||[]).some(badge=>['botox','skin'].includes(typeof badge==='string'?badge:badge.id)));
    if(clubMember&&['botox','cleansing','peeling','microneedling'].includes(procedure)&&Number.isFinite(offset)&&offset>=90)return 'clubs';
    if(Number.isFinite(offset))return offset<30?'post_procedure':'follow_up';
    return 'follow_up';
  }
  return 'follow_up';
}
export function buildWeekGrid(tasks=[],patientsById=new Map(),today=relationshipToday()){
  const weekday=new Date(today+'T12:00:00Z').getUTCDay();
  const weekStart=addRelationshipDays(today,-((weekday+6)%7));
  const days=Array.from({length:5},(_,index)=>{const date=addRelationshipDays(weekStart,index);return {date,label:WEEKDAY_LABELS[index]+' '+date.slice(8,10)+'/'+date.slice(5,7)};});
  const dayIndex=new Map(days.map((item,index)=>[item.date,index]));
  const rows=WEEK_GRID_CATEGORIES.map(({id,label})=>({id,label,counts:[0,0,0,0,0],total:0,cells:days.map(({date})=>({date,count:0,task_ids:[]}))}));
  const byId=new Map(rows.map(row=>[row.id,row]));
  for(const task of tasks){
    if(taskStatus(task)!=='pending')continue;
    const date=taskDate(task),index=date?dayIndex.get(date):undefined;
    if(index===undefined)continue;
    const patient=patientsById.get(task.person_id)??{};
    const category=task.week_category&&byId.has(task.week_category)?task.week_category:weekGridCategoryFor(task,patient);
    const row=byId.get(category);
    row.counts[index]++;row.total++;
    row.cells[index].count++;row.cells[index].task_ids.push(task.id);
  }
  const totals=days.map((_,index)=>rows.reduce((sum,row)=>sum+row.counts[index],0));
  return {week_start:weekStart,week_end:days[4].date,days,rows,totals,total:totals.reduce((sum,value)=>sum+value,0)};
}
/** Biblioteca de mensagens (doc §6): modelos editáveis por categoria.
 * Só texto: {nome}, {procedimento} e {data} são preenchidos com os dados
 * da tarefa na hora de usar. Nada é enviado automaticamente. */
export const MESSAGE_TEMPLATE_CATEGORIES = [
  {id:'first_contact',label:'Primeiro contato'},
  {id:'objections',label:'Objeções'},
  {id:'commercial',label:'Comercial'},
  {id:'post_procedure',label:'Pós-procedimento'},
  {id:'maintenance',label:'Manutenção'},
  {id:'relationship',label:'Relacionamento'},
  {id:'clubs',label:'Clubes'},
];
export const MESSAGE_TEMPLATES = [
  {id:'welcome',category:'first_contact',label:'Boas-vindas',text:'Oi, {nome}! Tudo bem? Aqui é da Geane Lelis Estética Avançada. Que bom falar com você! Me conta o que você está buscando para o seu rosto?'},
  {id:'evaluation_invite',category:'first_contact',label:'Convite para avaliação',text:'Oi, {nome}! Tudo bem? Aqui é da Geane Lelis Estética Avançada. Que tal agendar uma avaliação para conversarmos sobre o que você deseja? Me diz um dia e horário que funcione para você.'},
  {id:'price_objection',category:'objections',label:'Preço',text:'Oi, {nome}! Entendo que o valor é um ponto importante. Na avaliação a Dra. Geane monta um plano só para você, e a gente conversa sobre as formas de pagamento disponíveis. Quer agendar para entender o que faria sentido no seu caso?'},
  {id:'advance_objection',category:'objections',label:'Pagamento antecipado',text:'Oi, {nome}! Entendo a sua dúvida sobre o pagamento antecipado. Ele garante a reserva do seu horário e dos materiais do procedimento. Se preferir, me conta o que ficaria confortável para você e a gente vê juntas.'},
  {id:'installments_objection',category:'objections',label:'Parcelamento',text:'Oi, {nome}! Sobre o parcelamento, a gente pode conversar sobre as opções disponíveis para o seu plano. Me diz o que você tinha em mente que eu verifico aqui.'},
  {id:'quote_followup',category:'commercial',label:'Follow-up de orçamento',text:'Oi, {nome}! Tudo bem? Passando para saber se ficou alguma dúvida sobre o orçamento. Se quiser, conversamos sobre ele por aqui.'},
  {id:'negotiation',category:'commercial',label:'Negociação',text:'Oi, {nome}! Tudo bem? Queria retomar nossa conversa sobre o seu plano. Ficou alguma dúvida ou quer ajustar alguma coisa antes de decidir?'},
  {id:'post_botox_d1',category:'post_procedure',label:'Pós-botox · D1',text:'Oi, {nome}! Tudo bem? Aqui é da Geane Lelis Estética Avançada. Como você está se sentindo depois do Botox? Qualquer dúvida, pode me chamar por aqui.'},
  {id:'post_filler_d1',category:'post_procedure',label:'Pós-preenchimento · D1',text:'Oi, {nome}! Tudo bem? Aqui é da Geane Lelis Estética Avançada. Como você está depois do preenchimento? Me conta como tem se sentido.'},
  {id:'post_generic',category:'post_procedure',label:'Acompanhamento geral',text:'Oi, {nome}! Tudo bem? Aqui é da Geane Lelis Estética Avançada. Queria saber como você está depois do procedimento. Ficou com alguma dúvida?'},
  {id:'botox_maintenance',category:'maintenance',label:'Manutenção do Botox',text:'Oi, {nome}! Tudo bem? Já faz um tempo desde o seu Botox e a Dra. pediu para saber como está a durabilidade do resultado. Quer conversar sobre a manutenção?'},
  {id:'skin_maintenance',category:'maintenance',label:'Manutenção da pele',text:'Oi, {nome}! Tudo bem? Passando para saber como está a sua pele depois do tratamento. Quer conversar sobre a manutenção?'},
  {id:'birthday',category:'relationship',label:'Aniversário',text:'Oi, {nome}! Feliz aniversário! A equipe da Dra. Geane deseja um ano lindo para você. Quando quiser, passa aqui para um cuidado com você.'},
  {id:'thank_referral',category:'relationship',label:'Agradecimento e indicação',text:'Oi, {nome}! Tudo bem? Queremos agradecer a confiança e lembrar que, se você conhecer alguém que queira cuidar da pele ou do rosto, pode indicar a clínica. Será um prazer atender!' },
  {id:'club_welcome',category:'clubs',label:'Boas-vindas ao clube',text:'Oi, {nome}! Bem-vinda ao clube! A partir de agora você tem acompanhamento e condições especiais com a Dra. Geane. Qualquer dúvida sobre o plano, pode me chamar.'},
  {id:'club_renewal',category:'clubs',label:'Renovação do clube',text:'Oi, {nome}! Tudo bem? Seu plano do clube está chegando ao fim da vigência. Quer conversar sobre a renovação para manter seus benefícios?'},
];
export function fillMessageTemplate(text,{name='',procedure='',date=''}={}){
  return String(text??'').replaceAll('{nome}',String(name||'').trim()).replaceAll('{procedimento}',String(procedure||'').trim()).replaceAll('{data}',String(date||'').trim()).replace(/,\s*([!?])/g,'$1').replace(/,\s*,/g,',').replace(/\s+([,.!?])/g,'$1').replace(/\s{2,}/g,' ').trim();
}
export function relationshipTaskGroup(task,today=relationshipToday()){
  const date=taskDate(task);if(!date)return 'undated';const sendDay=relationshipTaskSendDay(date);if(sendDay<today)return 'overdue';if(sendDay===today)return 'today';return sendDay<=weekEnd(today)?'week':'upcoming';
}
export function buildRelationshipState({people=[],records=[],profiles=[],procedures=[],quotes=[],cadences=[],tasks=[],events=[],appointments=[],chartActivities=[],identityEntries=[],installments=[],clinicCatalog=[],agendaEvents=[],agendaEventMeta={},waitlist=[],viewerCanSeePrivate=true}={},today=relationshipToday(),now=new Date()){
  tasks=expireOverdueRelationshipTasks(tasks,today);
  const cadenceByKey=cadenceOverridesByKey(clinicCatalog),cadenceFor=item=>item?cadenceByKey[procedureKey(item.procedure_key??item.kind??item.name)]??null:null,planFor=item=>procedurePlan(item,{cadence:cadenceFor(item)});
  const patientRows=[],profileMap=new Map(profiles.map(item=>[item.person_id??item.id,item])),procedureMap=new Map(procedures.map(item=>[item.id,item])),cadenceMap=new Map(cadences.map(item=>[item.id,item]));
  const aligned=[];
  for(const cadence of cadences.filter(item=>relationshipScheduleCutoff(item))){
    const own=tasks.filter(task=>task.cadence_id===cadence.id),person=people.find(item=>(item.id??item.person_id)===cadence.person_id);
    const next=nextCadenceTask(cadence,{tasks:own,procedure:procedureMap.get(cadence.procedure_id),cadence:cadenceFor(procedureMap.get(cadence.procedure_id)),quote:quotes.find(item=>item.id===cadence.quote_id),profile:profileOf(person??{},profileMap.get(cadence.person_id)??{}),procedures:procedures.filter(item=>item.person_id===cadence.person_id),today});
    if(!next||own.some(task=>task.step_key===next.step_key&&['pending','expired'].includes(taskStatus(task))))continue;
    aligned.push({...next,id:'aligned:'+cadence.id+':'+next.step_key,cadence_id:cadence.id,person_id:cadence.person_id,status:'pending',version:0,message:'',virtual_type:'aligned',projected_from_task:own.filter(task=>['pending','expired'].includes(taskStatus(task))).sort(sortTasks)[0]?.id??null,adoption_cutoff_on:relationshipScheduleCutoff(cadence)});
  }
  tasks=[...tasks,...aligned];
  for(const person of people.filter(person=>!person.merged_into)){
    const id=person.id??person.person_id,profile=profileOf(person,profileMap.get(id)??{}),members=records.filter(record=>record.person_id===id&&!record.merged_into),active=members.filter(record=>!record.archived),primary=active.find(record=>record.id===person.primary_record_id)??active[0]??members.find(record=>record.id===person.primary_record_id)??members[0];
    if(!primary&&!person.name&&!person.full_name)continue;
    const ownProcedures=procedures.filter(item=>item.person_id===id),ownQuotes=quotes.filter(item=>item.person_id===id),ownCadences=cadences.filter(item=>item.person_id===id),ownTasks=tasks.filter(item=>item.person_id===id);
    const ownEvents=events.filter(item=>item.person_id===id),visits=[...appointments.filter(item=>item.person_id===id),...chartAppointments(chartActivities.filter(item=>item.person_id===id),ownEvents,ownProcedures)];
    const ledgerClubs=installments.filter(row=>!row.archived&&!row.data?.clubCancellation&&row.data?.collectionPlan?.mode!=='cancelled'&&row.data?.personId===id).flatMap(row=>{const d=row.data,snapshot=d.contextSnapshot||{},catalog=d.context?.type==='catalog'?clinicCatalog.find(item=>item.id===d.context.id):null,item=catalog?.data||catalog||{},label=snapshot.label||item.name||d.description||'',labelKind=/clube do botox|glow 365|clube botox/.test(fold(label))?'botox':/pele em dia|clube da pele/.test(fold(label))?'skin':null,annual=snapshot.catalogType==='annual-club'||item.type==='annual-club'||item.classification==='plano-recorrencia'||Boolean(labelKind),startOn=day(d.saleDate);if(!annual||!startOn)return [];return [{id:row.id,kind:'contract',data:{title:label||'Clube anual',contractedOn:startOn,status:'active',amount:Number(d.total)>0?Number(d.total):null,terms:{installments:Number(d.installments)>0?Number(d.installments):null,items:Number.isInteger(item.sessions)&&item.sessions>0?[{id:row.id+'-item',name:label,quantity:item.sessions}]:[]},chartData:{pricing:{catalogId:d.context?.id||row.id,name:item.name||label,clubKind:item.clubKind||snapshot.clubKind||labelKind},protocol:{type:'annual-club',clubKind:['botox','skin'].includes(snapshot.clubKind)?snapshot.clubKind:['botox','skin'].includes(item.clubKind)?item.clubKind:labelKind||'other',startOn,endOn:addRelationshipMonths(startOn,12)}}}}];}),ownChart=chartActivities.filter(entry=>entry.person_id===id),contracts=ownChart.filter(entry=>entry.kind==='contract'&&!entry.archived&&entry.data?.status!=='cancelled'&&day(entry.data?.contractedOn)<=today),clubMemberships=patientClubMemberships(profile,[...ownChart,...ledgerClubs],ownProcedures,today);
    const ownIdentity=[...identityEntries.filter(entry=>entry.person_id===id),...ownChart.filter(entry=>entry.kind==='identity')].filter(entry=>!entry.archived).sort((a,b)=>String(a.updated_at??a.created_at??'').localeCompare(String(b.updated_at??b.created_at??''))).at(-1);
    const classification=classifyPatient({person,profile,procedures:ownProcedures,cadences:ownCadences,tasks:ownTasks,appointments:visits,events:ownEvents,quotes:ownQuotes,contracts,cadenceByKey},today),patientType=classifyPatientType({procedures:ownProcedures,appointments:visits,contracts,confirmedPatient:ownIdentity?.data?.confirmedPatient===true,confirmedPatientSource:ownIdentity?.data?.confirmedPatientSource??null},today),badges=patientBadges({...profile,club_botox:clubMemberships.some(item=>item.kind==='botox'&&item.status!=='encerrado'),club_skin:clubMemberships.some(item=>item.kind==='skin'&&item.status!=='encerrado')},ownProcedures,today);badges.badges.push(...clubMemberships.filter(item=>item.kind==='other'&&item.status!=='encerrado').map(item=>({id:item.id,label:item.label,automatic:item.automatic})));badges.club_memberships=clubMemberships;badges.club_botox=clubMemberships.some(item=>item.kind==='botox'&&item.status!=='encerrado');badges.club_skin=clubMemberships.some(item=>item.kind==='skin'&&item.status!=='encerrado');
    const lastContacts=[day(person.last_contact_on),day(profile.last_contact_on),day(profile.last_response_on),...members.map(record=>legacyDay(record.cells?.[4])),...events.filter(event=>event.person_id===id&&['sent','message_sent','response','responded'].includes(event.kind??event.type)).map(event=>day(event.occurred_on??event.created_at)),...ownTasks.filter(isSent).map(sentDate)].filter(value=>value&&value<=today).sort();
    const activity=[...lastContacts.map(on=>({on,kind:'contact',label:'Contato registrado'})),...contracts.map(entry=>({on:day(entry.data.contractedOn),kind:'contract',label:'Contratação registrada · '+entry.data.title})),...ownProcedures.filter(item=>!['cancelled','superseded'].includes(item.status)).map(item=>({on:day(item.performed_on),kind:'procedure',label:'Procedimento realizado · '+procedureName(item)})),...visits.filter(item=>!['cancelled','no_show','missed'].includes(item.status)).map(item=>({on:day(item.scheduled_on??item.appointment_on),kind:['completed','attended'].includes(item.status)?'visit':'appointment',label:['completed','attended'].includes(item.status)?'Atendimento confirmado':'Agendamento previsto · realização não confirmada'}))].filter(item=>item.on&&item.on<=today).sort((a,b)=>a.on.localeCompare(b.on)||Number(a.kind==='procedure')-Number(b.kind==='procedure')).at(-1)??null;
    const nextAppointment=visits.filter(item=>!['completed','attended','cancelled','no_show','missed'].includes(item.status)&&day(item.scheduled_on??item.appointment_on)>=today).sort((a,b)=>String(a.scheduled_on??a.appointment_on).localeCompare(String(b.scheduled_on??b.appointment_on)))[0]??null;
    // Aniversariantes (13/12/2026): a data de nascimento mora na ficha
    // (registro identity do prontuário); o estado do Relacionamento só a
    // expõe — sem data cadastrada, birth_date fica null e ninguém é
    // inventado na lista do mês.
    const identityEntry=ownIdentity&&day(ownIdentity.data?.birthDate)?ownIdentity:ownChart.filter(entry=>entry.kind==='identity'&&!entry.archived&&day(entry.data?.birthDate)).sort((a,b)=>String(a.updated_at??a.created_at??'').localeCompare(String(b.updated_at??b.created_at??''))).at(-1);
    const birthDate=identityEntry?day(identityEntry.data.birthDate):day(person.birth_date??person.birthDate??profile.birth_date??profile.birthDate);
    patientRows.push({...person,...profile,id,person_id:id,birth_date:birthDate,record_id:primary?.id??person.primary_record_id??null,name:primary?.cells?.[1]??person.name??person.full_name??'Paciente',phone:primary?.cells?.[2]??person.phone??'',interest:primary?.cells?.[5]??person.interest??'',notes:primary?.cells?.[3]??person.notes??'',category:classification,category_id:classification.id,patient_type:patientType,is_patient:patientType.id==='patient',confirmed_patient:ownIdentity?.data?.confirmedPatient===true,...badges,contact_status:(()=>{const id=contactSituationFor({tasks:ownTasks,today});return {id,label:contactSituationLabel(id)};})(),tags:patientTags({procedures:ownProcedures,interest:primary?.cells?.[5]??person.interest??'',category_id:classification.id,contact_preference:profile.contact_preference??'allowed',badges:badges.badges}),recorded_total_spent:profile.total_spent??profile.recorded_spend??null,total_spent_calculated:badges.total_spent,profile_version:profileMap.get(id)?.version??0,contact_preference:profile.contact_preference??'allowed',procedures:ownProcedures.map(item=>({...item,procedure_name:procedureName(item),computed_maintenance_on:planFor(item).maintenance_on})),quotes:ownQuotes,appointments:visits,contracts,cadences:ownCadences,tasks:[],last_contact_on:lastContacts.at(-1)??null,last_activity_on:activity?.on??null,last_activity:activity,next_appointment:nextAppointment,archived:members.length?active.length===0:Boolean(person.archived)});
  }
  const patientsById=new Map(patientRows.map(item=>[item.id,item]));
  const decorated=tasks.map(original=>{
    const patient=patientsById.get(original.person_id),cadence=cadenceMap.get(original.cadence_id),kind=original.kind??cadenceKind(cadence??original),procedure=procedureMap.get(original.procedure_id??cadence?.procedure_id),quote=quotes.find(item=>item.id===(original.quote_id??cadence?.quote_id));
    const scheduled=scheduleRelationshipTask(original,cadence,{procedure,cadence:cadenceFor(procedure),quote,tasks:tasks.filter(item=>item.cadence_id===original.cadence_id),today});
    const normalized={...original,kind,procedure_id:original.procedure_id??cadence?.procedure_id??null,quote_id:original.quote_id??cadence?.quote_id??null,scheduled_on:taskDate(scheduled)??day(scheduled.scheduled_at),scheduled_at:instant(scheduled.scheduled_at??scheduled.not_before),manual:scheduled.manual===true,status:taskStatus(original)==='pending'&&(taskDate(scheduled)??day(scheduled.scheduled_at))&&isExpiredRelationshipTask({status:taskStatus(original),scheduled_on:taskDate(scheduled)??day(scheduled.scheduled_at)},today)?'expired':taskStatus(original),step_label:original.step_label??(/^reactivation/i.test(String(original.step_key))?'Reativação '+String(original.step_key).replace(/\D/g,''):original.step_key??'Contato'),procedure_name:procedure?procedureName(procedure):quote?.procedure_name??original.procedure_name??cadence?.payload?.offer_name??null,offer_key:cadence?.payload?.offer_key??null,campaign_specific:original.campaign_specific===true||cadence?.campaign_specific===true||cadence?.payload?.campaign_specific===true||cadence?.payload?.campaign===true||cadence?.campaign===true};
    const adoptionSkipped=relationshipTaskSkipped({...normalized,status:['pending','expired'].includes(taskStatus(original))?'pending':taskStatus(original)},cadence);
    const manualResumption=/^manual_resume_|^resume_/.test(String(original.step_key));
    const fulfilled=offerFulfilled(cadence,offerCompletions(patient?.procedures,patient?.appointments),today);
    const maintenanceRenewed=String(original.step_key)==='maintenance'&&procedure&&patient&&currentRelationshipProcedures(offerCompletions(patient.procedures,patient.appointments),today).some(current=>current.id!==procedure.id&&relationshipOffer(current)===relationshipOffer(procedure)&&fold(current.region??current.treatment_region??'')===fold(procedure.region??procedure.treatment_region??'')&&day(current.performed_on)>day(procedure.performed_on));
    const permission=canMessagePatient(patient??{},normalized),blockedByCadence=cadence&&(['cancelled','completed','closed'].includes(cadence.status)||cadence.status==='paused'&&!manualResumption||kind!=='procedure'&&hasResponse(cadence)&&!manualResumption),history=tasks.filter(item=>item.person_id===original.person_id&&isSent(item));
    const dueNow=normalized.scheduled_at?Date.parse(normalized.scheduled_at)<=+new Date(now):!normalized.scheduled_on||normalized.scheduled_on<=today;
    const draft=personalizeMessage(patient??{},normalized,{history,today,cadenceByKey});
    const purpose=(()=>{const offset=Number(/^D(\d+)$/i.exec(String(original.step_key??''))?.[1]??NaN);const step=kind==='procedure'&&Number.isInteger(offset)?cadenceStepFor(cadenceFor(procedure),offset):null;const id=step?.finalidade??relationshipPurposeFor({kind,stepKey:String(original.step_key??''),maintenance:original.maintenance===true||String(original.step_key)==='maintenance'});return {id,label:relationshipPurposeLabel(id)};})();
    return {...normalized,status:adoptionSkipped?'expired':normalized.status,adoption_skipped:adoptionSkipped,display_name:relationshipTaskDisplayName({...normalized,purpose},{performed_on:day(procedure?.performed_on)}),patient_name:patient?.name??'Paciente',phone:patient?.phone??'',record_id:patient?.record_id??null,category:patient?.category??category('interested','Sem histórico de procedimentos.'),category_id:patient?.category_id??'interested',badges:patient?.badges??[],message:typeof original.message==='string'&&original.message.trim()?original.message:normalized.status==='pending'?draft.text:'',draft,can_message:normalized.status==='pending'&&permission.allowed&&!blockedByCadence&&!maintenanceRenewed&&!fulfilled&&!patient?.archived&&!adoptionSkipped,due_now:normalized.status==='pending'&&dueNow,can_send_now:normalized.status==='pending'&&permission.allowed&&!blockedByCadence&&!maintenanceRenewed&&!fulfilled&&!patient?.archived&&!adoptionSkipped&&dueNow,suppression_reason:!permission.allowed?permission.reason:adoptionSkipped?'Etapa anterior à adoção do CRM, dispensada sem registrar envio.':fulfilled?'Oferta realizada; retorno desta oferta encerrado.':maintenanceRenewed?'Manutenção renovada por procedimento posterior da mesma oferta.':blockedByCadence?'Cadência suspensa ou encerrada.':patient?.archived?'Paciente arquivado.':'',commercial:COMMERCIAL.has(kind),group:adoptionSkipped||normalized.status==='expired'?'expired':relationshipTaskGroup(normalized,today),expired_on:adoptionSkipped||normalized.status==='expired'?(original.expired_on??today):null,purpose,week_category:weekGridCategoryFor(normalized,patient??{}),coincidence:false,collision_count:0};
  });
  const collisions=new Map();for(const task of decorated.filter(item=>item.status==='pending'&&item.can_message&&item.commercial&&item.scheduled_on)){const key=task.person_id+':'+task.scheduled_on;if(!collisions.has(key))collisions.set(key,[]);collisions.get(key).push(task);}
  for(const group of collisions.values())if(group.length>1)for(const task of group){task.coincidence=true;task.collision_count=group.length;task.collision_note='Há '+group.length+' contatos comerciais para esta paciente no mesmo dia. Confira para evitar mensagens repetidas.';}
  const groups={overdue:[],today:[],week:[],upcoming:[],undated:[]};
  const eligible=decorated.filter(item=>item.status==='pending'&&item.can_message);
  for(const task of eligible)groups[task.group].push(task);
  const collator=new Intl.Collator('pt-BR',{sensitivity:'base',numeric:true});
  for(const group of Object.values(groups))group.sort((a,b)=>(a.scheduled_on??'9999').localeCompare(b.scheduled_on??'9999')||collator.compare(a.patient_name,b.patient_name)||String(a.id).localeCompare(String(b.id)));
  for(const patient of patientRows){patient.tasks=decorated.filter(item=>item.person_id===patient.id).sort(sortTasks);patient.next_task=eligible.filter(item=>item.person_id===patient.id).sort(sortTasks)[0]??null;patient.pending_count=eligible.filter(item=>item.person_id===patient.id).length;}
  patientRows.sort((a,b)=>collator.compare(a.name,b.name));
  const counts={patients:patientRows.length,patient_types:{patient:patientRows.filter(patient=>patient.is_patient).length,lead:patientRows.filter(patient=>!patient.is_patient).length},tasks:eligible.length,overdue:groups.overdue.length,expired:decorated.filter(item=>item.status==='expired').length,today:groups.today.length,week:groups.week.length,upcoming:groups.upcoming.length,undated:groups.undated.length,sent:decorated.filter(item=>item.status==='sent').length,categories:Object.fromEntries(RELATIONSHIP_CATEGORIES.map(item=>[item.id,patientRows.filter(patient=>patient.category_id===item.id).length]))};
  // Agenda: atendimentos do prontuário (com metadados da Agenda:
  // duração, tipo de visita, procedimentos, profissional, sala,
  // histórico) + eventos próprios da agenda (bloqueios, compromissos
  // pessoais/profissionais, férias). Compromisso pessoal privado sem
  // autorização vira só "Indisponível" — aqui no motor, não só na tela.
  const agendaAppointments=patientRows.filter(patient=>!patient.archived).flatMap(patient=>patient.appointments.flatMap(appointment=>{
    const on=day(appointment.scheduled_on??appointment.appointment_on);
    if(!appointment.id||!on||appointment.source==='combo-session')return [];
    const time=/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(appointment.scheduled_time||'')?appointment.scheduled_time.slice(0,5):null;
    const meta=agendaEventMeta[appointment.id]??{};
    return [{id:appointment.id,personId:patient.id,patient:patient.name,on,time,title:appointment.procedure_name||'Atendimento',status:appointment.status||'scheduled',editable:true,kind:'appointment',durationMinutes:meta.durationMinutes??appointment.durationMinutes??null,visitType:meta.visitType??appointment.visitType??'patient',procedures:meta.procedures??appointment.procedures??[],professional:meta.professional??appointment.professional??null,room:meta.room??appointment.room??null,notes:meta.notes??appointment.notes??'',history:meta.history??appointment.history??[],cancelReason:appointment.cancelReason||'',blocksAvailability:true,allDay:false}];
  }));
  const agendaExtras=(agendaEvents||[]).filter(event=>event&&event.id&&event.on).map(event=>({
    id:event.id,personId:event.personId??null,patient:event.patient??'',on:day(event.on),time:event.allDay?null:(event.time||null),endOn:event.endOn??null,title:event.title||'Evento',status:event.status||'active',editable:true,
    kind:event.kind||'block',durationMinutes:event.durationMinutes??null,visitType:null,procedures:[],professional:event.professional??null,room:event.room??null,location:event.location??'',notes:event.notes??'',private:event.private===true,blocksAvailability:event.blocksAvailability!==false,allDay:event.allDay===true,recurrenceId:event.recurrenceId??'',recurrence:event.recurrence??null,cancelReason:event.cancelReason||'',history:event.history??[],
  }));
  const agendaRedacted=viewerCanSeePrivate?[...agendaAppointments,...agendaExtras]:[...agendaAppointments,...agendaExtras.map(row=>row.kind==='personal'&&row.private?{...row,patient:'',title:'Indisponível',location:'',notes:'',procedures:[],redacted:true}:row)];
  const agenda=agendaRedacted.sort((a,b)=>a.on.localeCompare(b.on)||(a.time||'99').localeCompare(b.time||'99')||collator.compare(a.patient,b.patient)||String(a.id).localeCompare(String(b.id)));
  return {today,patients:patientRows,agenda,waitlist:(waitlist||[]).map(item=>({...item})),tasks:decorated,groups,categories:RELATIONSHIP_CATEGORIES.map(item=>({...item})),procedure_catalog:PROCEDURE_CATALOG.map(item=>{const cadence=cadenceByKey[item.id]??null,effectiveDays=cadence?.posDias??item.days;return {...item,days:[...item.days],effective_days:[...effectiveDays],cadence,step_purposes:effectiveDays.map(offset=>{const step=cadenceStepFor(cadence,offset);const copy=relationshipMessageCopy({kind:'procedure',stepKey:'D'+offset,related:item.label,variant:1,botoxReview:item.id==='botox'&&/^D(?:15|2\d|28)$/.test('D'+offset)});return {offset_days:offset,purpose:step?.finalidade??relationshipPurposeFor({kind:'procedure',offset}),mensagem:step?.mensagem??null,mensagem_padrao:copy.body??'',custom:step!=null};}),maintenance_purpose:(item.maintenance_months||item.maintenance_days)?'manutencao':null};}),clinic_catalog:clinicCatalog.map(item=>({id:item.id,version:item.version??0,data:item.data??item})),badges:RELATIONSHIP_BADGES.map(item=>({...item})),week_grid:buildWeekGrid(decorated,patientsById,today),message_templates:{categories:MESSAGE_TEMPLATE_CATEGORIES,templates:MESSAGE_TEMPLATES},contact_situations:CONTACT_SITUATIONS,counts};
}
