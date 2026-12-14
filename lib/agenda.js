// Backend da Agenda (Frente A, 13/12/2026) — corrige o bug grave em que
// salvar "Novo atendimento" caía no 404 "Operação não encontrada.": a tela
// (public/dashboard-ui.js) já chamava as ações agenda-*, mas nenhuma rota
// existia no servidor.
//
// Armazenamento, sem migração SQL manual (a publicação é só de código e o
// papel do backend só tem SELECT/INSERT nas tabelas — toda escrita passa
// pelas funções SECURITY DEFINER existentes):
//  - Atendimento de paciente: patient_chart_entries kind='appointment',
//    gravado por apply_patient_chart('patient-chart-save'). Os metadados da
//    agenda (duração, tipo de visita, procedimentos, profissional, sala,
//    histórico, motivo de cancelamento) moram no próprio data do registro.
//  - Eventos da agenda (bloqueio/pessoal/profissional/férias) e lista de
//    espera: linhas de clinic_catalog com prefixo "agenda-event-" /
//    "agenda-waitlist-", gravadas por apply_clinic_catalog — mesmo padrão
//    dos modelos de documentos ("doc-template-"), com versionamento,
//    idempotência por requestId e histórico de eventos. Remover = salvar
//    com archived:true (não há DELETE para o backend). As leituras do
//    catálogo de procedimentos ignoram esses prefixos.
//  - Recorrência: materializada em ocorrências (uma linha por data, teto
//    de 366), ligadas por recurrenceId; reagendar aceita escopo
//    single/following/series.
//
// Conflito de horário: sobreposição no mesmo dia com atendimento/evento
// ativo que bloqueia disponibilidade devolve erro "Conflito de horário: …"
// (a tela mostra o campo e oferece "Salvar mesmo assim"); com
// allowOverlap:true o encaixe é gravado. Cancelado/não compareceu libera.
import {createHash,randomUUID} from 'node:crypto';
import {validDay} from './workflow.js';
import {clinicToday} from './suggestions.js';

export const AGENDA_EVENT_ROW_PREFIX='agenda-event-';
export const AGENDA_WAITLIST_ROW_PREFIX='agenda-waitlist-';
// Agendamentos antigos (relationship_appointments, só data, sem horário):
// a tabela não tem operação de escrita exposta ao backend, então
// cancelar/editar grava uma sobreposição no catálogo e a leitura mescla.
export const AGENDA_LEGACY_ROW_PREFIX='agenda-legacy-';
export const AGENDA_ROW_PREFIXES=[AGENDA_EVENT_ROW_PREFIX,AGENDA_WAITLIST_ROW_PREFIX,AGENDA_LEGACY_ROW_PREFIX];
export const isAgendaCatalogRow=id=>AGENDA_ROW_PREFIXES.some(prefix=>String(id||'').startsWith(prefix));

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const stable=value=>Array.isArray(value)?value.map(stable):own(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const fingerprint=value=>createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
// UUID determinístico a partir do requestId: reenviar o mesmo pedido
// (duplo clique, retry de rede) mira nos mesmos registros e a função do
// banco devolve o resultado original em vez de duplicar.
export function agendaDerivedUuid(seed){
 const hash=createHash('sha256').update(String(seed)).digest('hex');
 return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
const text=(value,max,required=false)=>{
 if(value===undefined||value===null)value='';
 if(typeof value!=='string'||value.length>max||required&&!value.trim())fail('Confira os textos do agendamento.');
 return value.trim();
};
const timeValue=value=>{
 if(value===undefined||value===null||value==='')return null;
 if(typeof value!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))fail('Informe um horário válido (HH:MM).');
 return value;
};
const durationValue=(value,fallback=60)=>{
 if(value===undefined||value===null||value==='')return fallback;
 const minutes=Number(value);
 if(!Number.isInteger(minutes)||minutes<5||minutes>12*60)fail('Confira a duração prevista.');
 return minutes;
};
const dayValue=(value,label='a data')=>{
 if(!validDay(value))fail(`Informe ${label} do agendamento.`);
 return value;
};
const stringList=(value,max=30)=>{
 if(value===undefined||value===null)return [];
 if(!Array.isArray(value)||value.length>max||value.some(item=>typeof item!=='string'||item.length>200))fail('Confira os procedimentos do atendimento.');
 return [...new Set(value.map(item=>item.trim()).filter(Boolean))];
};
const addDays=(key,n)=>{const date=new Date(key+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+n);return date.toISOString().slice(0,10);};
const daysBetween=(from,to)=>Math.round((Date.parse(to+'T12:00:00Z')-Date.parse(from+'T12:00:00Z'))/86400000);
const minutesOf=time=>{const match=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(time||'');return match?Number(match[1])*60+Number(match[2]):null;};
const timeLabel=minutes=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');

export const APPOINTMENT_STATUSES=['scheduled','confirmed','arrived','in_progress','completed','cancelled','no_show'];
export const AGENDA_EVENT_KINDS=['block','personal','professional','vacation'];
const INACTIVE_STATUSES=['cancelled','no_show','missed'];

export function validateAppointmentInput(value){
 if(!own(value))fail('Informe os dados do atendimento.');
 const status=value.status===undefined||value.status===''?'scheduled':value.status==='missed'?'no_show':value.status;
 if(!APPOINTMENT_STATUSES.includes(status))fail('Escolha uma situação válida para o atendimento.');
 const visitType=value.visitType===undefined||value.visitType===''?'patient':value.visitType;
 if(!['first','return','patient'].includes(visitType))fail('Escolha o tipo de atendimento.');
 if(value.id!==undefined&&value.id!==null&&value.id!==''&&!uuid(value.id))fail('Atualize a agenda antes de salvar.');
 return {
  id:value.id||null,
  title:text(value.title,200,true),
  scheduledOn:dayValue(value.scheduledOn),
  scheduledTime:timeValue(value.scheduledTime),
  status,
  notes:text(value.notes,2000),
  durationMinutes:durationValue(value.durationMinutes,60),
  visitType,
  procedures:stringList(value.procedures),
  professional:text(value.professional,120),
  room:text(value.room,120),
 };
}

export function validateAgendaEventInput(value){
 if(!own(value))fail('Informe os dados do evento.');
 const kind=typeof value.kind==='string'?value.kind.trim().toLowerCase():'';
 if(!AGENDA_EVENT_KINDS.includes(kind))fail('Escolha o tipo do evento da agenda.');
 const on=dayValue(value.on);
 const allDay=kind==='vacation'||value.allDay===true;
 const endOn=value.endOn?dayValue(value.endOn,'a data final'):null;
 if(endOn&&endOn<on)fail('A data final deve ser a partir da data inicial.');
 if(value.id!==undefined&&value.id!==null&&value.id!==''&&typeof value.id!=='string')fail('Atualize a agenda antes de salvar.');
 let recurrence=null;
 if(own(value.recurrence)&&value.recurrence.frequency){
  const frequency=String(value.recurrence.frequency).toLowerCase();
  if(!['daily','weekly','biweekly','monthly','yearly','custom'].includes(frequency))fail('Confira a recorrência do evento.');
  const weekdays=Array.isArray(value.recurrence.weekdays)?[...new Set(value.recurrence.weekdays.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=6))].sort((a,b)=>a-b):null;
  const recurrenceEndOn=value.recurrence.endOn?dayValue(value.recurrence.endOn,'a data final da recorrência'):null;
  if(recurrenceEndOn&&recurrenceEndOn<on)fail('Confira o período da recorrência.');
  const count=value.recurrence.count===undefined||value.recurrence.count===null||value.recurrence.count===''?null:Number(value.recurrence.count);
  if(count!==null&&(!Number.isInteger(count)||count<1||count>366))fail('Confira o número de repetições (até 366).');
  recurrence={frequency,weekdays:weekdays&&weekdays.length?weekdays:null,endOn:recurrenceEndOn,count};
 }
 return {
  id:value.id||null,
  kind,on,endOn:allDay?endOn||on:endOn,allDay,
  time:allDay?null:timeValue(value.time),
  durationMinutes:allDay?null:durationValue(value.durationMinutes,60),
  title:text(value.title,200,true),
  professional:text(value.professional,120),
  room:text(value.room,120),
  location:text(value.location,200),
  notes:text(value.notes,2000),
  private:value.private===true,
  blocksAvailability:value.blocksAvailability!==false,
  recurrence,
  status:INACTIVE_STATUSES.includes(value.status)?value.status:'active',
  recurrenceId:typeof value.recurrenceId==='string'&&value.recurrenceId?value.recurrenceId:null,
 };
}

export function validateWaitlistInput(value){
 if(!own(value))fail('Informe os dados da lista de espera.');
 if(value.id!==undefined&&value.id!==null&&value.id!==''&&typeof value.id!=='string')fail('Atualize a lista de espera antes de salvar.');
 if(value.personId!==undefined&&value.personId!==null&&value.personId!==''&&!uuid(value.personId))fail('Confira a paciente da lista de espera.');
 return {
  id:value.id||null,
  patient:text(value.patient,200,true),
  personId:value.personId||null,
  procedure:text(value.procedure,200),
  preferredOn:value.preferredOn?dayValue(value.preferredOn,'o dia preferido'):null,
  preferredTime:text(value.preferredTime,40)||null,
  notes:text(value.notes,500),
 };
}

// Datas de uma recorrência (mesma regra da grade no navegador:
// public/agenda-grade-lib.js expandRecurrence — teto 366, horizonte 24 meses).
export function expandAgendaRecurrence(rule,startOn){
 if(!rule||!validDay(startOn))return [startOn];
 const {frequency,weekdays,endOn,count}=rule;
 const horizon=addDays(startOn,731);
 const startWeekday=new Date(startOn+'T12:00:00Z').getUTCDay();
 const startDayOfMonth=new Date(startOn+'T12:00:00Z').getUTCDate();
 const dates=[];
 let current=startOn,guard=0;
 while(current<=horizon&&guard<900){
  guard++;
  const date=new Date(current+'T12:00:00Z');
  let match=false;
  if(frequency==='daily')match=true;
  else if(frequency==='weekly'||frequency==='biweekly'){
   match=weekdays?weekdays.includes(date.getUTCDay()):date.getUTCDay()===startWeekday;
   if(match&&frequency==='biweekly')match=Math.floor(daysBetween(startOn,current)/7)%2===0;
  }else if(frequency==='monthly')match=date.getUTCDate()===startDayOfMonth;
  else if(frequency==='yearly')match=current.slice(5)===startOn.slice(5);
  else match=weekdays?weekdays.includes(date.getUTCDay()):true;
  if(match){dates.push(current);if(count&&dates.length>=count)break;}
  if(endOn&&current>=endOn)break;
  current=addDays(current,1);
 }
 return dates.length?dates:[startOn];
}

// Linha normalizada da agenda para conflito/leitura. candidate e rows usam
// {id,on,endOn,time,durationMinutes,allDay,blocksAvailability,status,title,patient}.
export function findAgendaConflicts(rows,candidate){
 if(!candidate?.on)return [];
 const candidateEnd=candidate.endOn&&candidate.endOn>candidate.on?candidate.endOn:candidate.on;
 const active=(rows||[]).filter(row=>row&&row.id!==candidate.id&&row.blocksAvailability!==false
  &&!INACTIVE_STATUSES.includes(String(row.status||'').toLowerCase())
  &&row.on<=candidateEnd&&(row.endOn&&row.endOn>row.on?row.endOn:row.on)>=candidate.on);
 if(candidate.allDay)return active;
 const start=minutesOf(candidate.time);
 if(start===null)return [];
 const end=start+(candidate.durationMinutes||60);
 return active.filter(row=>{
  if(row.allDay)return true;
  if(row.on!==candidate.on)return false;
  const rowStart=minutesOf(row.time);
  if(rowStart===null)return false;
  return start<rowStart+(row.durationMinutes||60)&&rowStart<end;
 });
}
export function agendaConflictMessage(conflicts){
 const first=conflicts[0];
 if(!first)return '';
 const who=first.patient?`${first.patient} · `:'';
 const when=first.allDay?'dia todo':`${first.time||''}${first.time?'–'+timeLabel(minutesOf(first.time)+(first.durationMinutes||60)):''}`;
 const extra=conflicts.length>1?` e mais ${conflicts.length-1} item(ns)`:'';
 return `Conflito de horário: já existe "${who}${first.title||'item da agenda'}" (${when})${extra}.`;
}

// Sugestões da lista de espera para um horário liberado: quem prefere o dia
// liberado primeiro, depois quem não tem dia preferido; manhã/tarde casa
// com o horário. Nada é agendado automaticamente — é só sugestão.
export function waitlistSuggestions(waitlist,{on,time}={}){
 const period=time?(minutesOf(time)<12*60?'manhã':'tarde'):null;
 return (waitlist||[])
  .filter(item=>item&&!item.archived)
  .map(item=>{
   let score=0;
   if(item.preferredOn){if(item.preferredOn===on)score+=2;else return null;}
   if(item.preferredTime&&period){if(item.preferredTime===period)score+=1;else return null;}
   return {item,score};
  })
  .filter(Boolean)
  .sort((a,b)=>b.score-a.score||String(a.item.createdAt||'').localeCompare(String(b.item.createdAt||'')))
  .slice(0,5)
  .map(({item})=>({id:item.id,patient:item.patient,personId:item.personId||null,procedure:item.procedure||'',preferredOn:item.preferredOn||null,preferredTime:item.preferredTime||null}));
}

// ---- Leitura das linhas gravadas (para estado e conflito) ----
export function agendaEventFromCatalogRow(row){
 const data=row?.data||{};
 if(data.archived)return null;
 const id=String(row.id||'').slice(AGENDA_EVENT_ROW_PREFIX.length);
 if(!id||!validDay(data.on))return null;
 return {
  id,kind:data.kind||'block',on:data.on,endOn:data.endOn||null,allDay:data.allDay===true,
  time:data.allDay?null:data.time||null,durationMinutes:data.durationMinutes??null,
  title:data.title||'Evento',status:data.status||'active',professional:data.professional||null,
  room:data.room||null,location:data.location||'',notes:data.notes||'',private:data.private===true,
  blocksAvailability:data.blocksAvailability!==false,recurrenceId:data.recurrenceId||'',
  recurrence:data.recurrence||null,history:Array.isArray(data.history)?data.history:[],
  patient:'',personId:null,procedures:[],visitType:null,editable:true,version:row.version||0,
 };
}
export function waitlistFromCatalogRow(row){
 const data=row?.data||{};
 if(data.archived)return null;
 const id=String(row.id||'').slice(AGENDA_WAITLIST_ROW_PREFIX.length);
 if(!id||!data.patient)return null;
 return {
  id,patient:data.patient,personId:data.personId||null,procedure:data.procedure||'',
  preferredOn:data.preferredOn||null,preferredTime:data.preferredTime||null,notes:data.notes||'',
  createdAt:data.createdAt||null,version:row.version||0,
 };
}
export function extractAgendaCatalog(catalogRows=[]){
 const agendaEvents=[],waitlist=[],legacyOverlays={};
 for(const row of catalogRows||[]){
  if(String(row?.id||'').startsWith(AGENDA_EVENT_ROW_PREFIX)){const event=agendaEventFromCatalogRow(row);if(event)agendaEvents.push(event);}
  else if(String(row?.id||'').startsWith(AGENDA_WAITLIST_ROW_PREFIX)){const item=waitlistFromCatalogRow(row);if(item)waitlist.push(item);}
  else if(String(row?.id||'').startsWith(AGENDA_LEGACY_ROW_PREFIX)){
   const id=String(row.id).slice(AGENDA_LEGACY_ROW_PREFIX.length);
   if(id&&row.data&&typeof row.data==='object')legacyOverlays[id]={...row.data,version:row.version||0};
  }
 }
 agendaEvents.sort((a,b)=>a.on.localeCompare(b.on)||(a.time||'99').localeCompare(b.time||'99'));
 waitlist.sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||'')));
 return {agendaEvents,waitlist,legacyOverlays};
}
// Linha antiga + sobreposição gravada pela Agenda (cancelamento, edição,
// reagendamento). Sem sobreposição, devolve a linha como está.
export function legacyAppointmentWithOverlay(row,overlay){
 if(!overlay)return row;
 return {
  ...row,
  scheduled_on:overlay.scheduledOn||row.scheduled_on,
  scheduled_time:overlay.scheduledTime!==undefined?overlay.scheduledTime:(row.scheduled_time||null),
  status:overlay.status||row.status,
  procedure_name:overlay.title||row.procedure_name,
  notes:overlay.notes!==undefined?overlay.notes:(row.notes||''),
  durationMinutes:overlay.durationMinutes??null,
  visitType:overlay.visitType??null,
  procedures:Array.isArray(overlay.procedures)?overlay.procedures:[],
  professional:overlay.professional||null,
  room:overlay.room||null,
  history:Array.isArray(overlay.history)?overlay.history:[],
  cancelReason:overlay.cancelReason||'',
 };
}
const appointmentRow=entry=>{
 const data=entry.data||{};
 return {
  id:entry.id,personId:entry.person_id,on:data.scheduledOn,endOn:null,allDay:false,
  time:data.scheduledTime||null,durationMinutes:data.durationMinutes||60,
  title:data.title||'Atendimento',patient:'',status:data.status==='missed'?'no_show':data.status||'scheduled',
  blocksAvailability:true,kind:'appointment',
 };
};

// ---- Gravação ----
const actorOf=actor=>({actorId:uuid(actor?.actorId)?actor.actorId:null,actorName:actor?.actorName||'Equipe'});
const historyEntry=(action,actor,detail='')=>({action,at:new Date().toISOString(),actor:actorOf(actor).actorName,...(detail?{detail}:{})});
const requestUuid=(body,label)=>{
 if(body?.requestId===undefined||body?.requestId===null||body?.requestId==='')return randomUUID();
 if(!uuid(body.requestId))fail(`Identificador do ${label} inválido. Reabra o formulário.`);
 return body.requestId;
};

async function readAgendaRows(db){
 const [appointments,catalog,legacyAppointments]=await Promise.all([
  db`SELECT id,person_id,version,data FROM geane_sheet.patient_chart_entries WHERE kind='appointment' AND NOT archived`,
  db`SELECT id,version,data FROM geane_sheet.clinic_catalog WHERE id LIKE ${'agenda-%'}`,
  db`SELECT id,person_id,quote_id,procedure_id,scheduled_on::text AS scheduled_on,to_jsonb(a)->>'scheduled_time' AS scheduled_time,procedure_name,status,notes FROM geane_sheet.relationship_appointments a`,
 ]);
 return {appointments:appointments||[],catalog:catalog||[],legacyAppointments:legacyAppointments||[]};
}
const legacyOverlayRow=(catalog,id)=>(catalog||[]).find(row=>row.id===AGENDA_LEGACY_ROW_PREFIX+id)||null;
async function saveLegacyOverlay(db,{legacyRow,overlayRow,patch,requestId,actor,actionLabel,detail=''}){
 const previous=overlayRow?.data||{};
 const data={
  ...previous,...patch,legacyAppointmentId:legacyRow.id,
  history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry(actionLabel,actor,detail)].slice(-30),
 };
 return saveCatalogRow(db,{rowId:AGENDA_LEGACY_ROW_PREFIX+legacyRow.id,version:overlayRow?.version||0,data,requestId,actor});
}
async function conflictRows(db,excludeIds=new Set()){
 const {appointments,catalog,legacyAppointments}=await readAgendaRows(db);
 const {agendaEvents,legacyOverlays}=extractAgendaCatalog(catalog);
 return [
  ...appointments.map(appointmentRow),
  ...(legacyAppointments||[]).map(row=>{
   const merged=legacyAppointmentWithOverlay(row,legacyOverlays[row.id]);
   return {id:merged.id,personId:merged.person_id,on:merged.scheduled_on,endOn:null,allDay:false,
    time:merged.scheduled_time||null,durationMinutes:merged.durationMinutes||60,
    title:merged.procedure_name||'Atendimento',patient:'',status:merged.status||'scheduled',
    blocksAvailability:true,kind:'appointment'};
  }),
  ...agendaEvents.map(event=>({...event,patient:''})),
 ].filter(row=>!excludeIds.has(row.id));
}
async function assertNoConflict(db,candidate,allowOverlap,excludeIds){
 if(allowOverlap)return;
 const conflicts=findAgendaConflicts(await conflictRows(db,excludeIds),candidate);
 if(conflicts.length)fail(agendaConflictMessage(conflicts),409);
}
async function resolvePersonId(db,personId){
 if(!uuid(personId))fail('Escolha a paciente do atendimento.');
 const [person]=await db`SELECT id FROM geane_sheet.people WHERE id=${personId}::uuid`;
 if(person)return person.id;
 const [record]=await db`SELECT person_id FROM geane_sheet.records WHERE id=${personId}::uuid`;
 if(record?.person_id)return record.person_id;
 fail('Paciente não encontrada. Atualize a agenda.',404);
}
async function saveAppointmentEntry(db,{personId,entryId,version,data,requestId,actor}){
 const payload={
  id:entryId,personId,version,kind:'appointment',data,requestId,
  fingerprint:fingerprint({op:'agenda-appointment',personId,entryId,data:{...data,history:undefined}}),
  eventId:agendaDerivedUuid(requestId+':event'),...actorOf(actor),
 };
 try{
  const [row]=await db`SELECT geane_sheet.apply_patient_chart(${'patient-chart-save'},${JSON.stringify(payload)}::jsonb) AS result`;
  return row.result;
 }catch(error){
  if(error?.code==='40001')fail('Este atendimento mudou em outra janela. Atualize a agenda antes de salvar.',409);
  if(error?.code==='P0002')fail('Paciente ou atendimento não encontrado. Atualize a agenda.',404);
  throw error;
 }
}
async function saveCatalogRow(db,{rowId,version,data,requestId,actor}){
 const payload={
  id:rowId,version,data,requestId,
  fingerprint:fingerprint({op:'agenda-catalog',rowId,data:{...data,history:undefined,createdAt:undefined,removedAt:undefined}}),
  eventId:agendaDerivedUuid(requestId+':event'),actorName:actorOf(actor).actorName,
 };
 try{
  const [row]=await db`SELECT geane_sheet.apply_clinic_catalog(${JSON.stringify(payload)}::jsonb) AS result`;
  return row.result;
 }catch(error){
  if(error?.code==='40001')fail('Este item da agenda mudou em outra janela. Atualize a agenda antes de salvar.',409);
  throw error;
 }
}
const catalogRowId=(prefix,id)=>{
 const raw=String(id||'');
 return raw.startsWith(prefix)?raw:prefix+raw;
};

async function saveAppointment(db,body,actor){
 const input=validateAppointmentInput(body.appointment);
 const personId=await resolvePersonId(db,body.personId);
 const requestId=requestUuid(body,'agendamento');
 const entryId=input.id||agendaDerivedUuid(requestId+':appointment');
 const {appointments,catalog,legacyAppointments}=await readAgendaRows(db);
 const existing=appointments.find(entry=>entry.id===entryId);
 if(input.id&&!existing){
  const legacyRow=(legacyAppointments||[]).find(row=>row.id===entryId);
  if(!legacyRow)fail('Atendimento não encontrado. Atualize a agenda.',404);
  if(legacyRow.person_id!==personId)fail('Este atendimento pertence a outra paciente. Atualize a agenda.',409);
  await assertNoConflict(db,{
   id:entryId,on:input.scheduledOn,time:input.scheduledTime,durationMinutes:input.durationMinutes,
   allDay:false,blocksAvailability:true,status:input.status,title:input.title,
  },body.allowOverlap===true,new Set([entryId]));
  const result=await saveLegacyOverlay(db,{
   legacyRow,overlayRow:legacyOverlayRow(catalog,entryId),requestId,actor,actionLabel:'editado',
   detail:`${input.scheduledOn}${input.scheduledTime?' '+input.scheduledTime:''}`,
   patch:{title:input.title,scheduledOn:input.scheduledOn,scheduledTime:input.scheduledTime||null,
    status:input.status,notes:input.notes,durationMinutes:input.durationMinutes,
    visitType:input.visitType,procedures:input.procedures,professional:input.professional,room:input.room},
  });
  return {ok:true,result:{id:entryId,personId,version:result?.version||null,replayed:result?.replayed===true,appointment:{...input,id:entryId,personId}}};
 }
 if(existing&&existing.person_id!==personId)fail('Este atendimento pertence a outra paciente. Atualize a agenda.',409);
 const previous=existing?.data||{};
 await assertNoConflict(db,{
  id:entryId,on:input.scheduledOn,time:input.scheduledTime,durationMinutes:input.durationMinutes,
  allDay:false,blocksAvailability:true,status:input.status,title:input.title,
 },body.allowOverlap===true,new Set([entryId]));
 const data={
  ...previous,
  title:input.title,scheduledOn:input.scheduledOn,scheduledTime:input.scheduledTime||'',
  status:input.status,notes:input.notes,durationMinutes:input.durationMinutes,
  visitType:input.visitType,procedures:input.procedures,professional:input.professional,room:input.room,
  history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry(existing?'editado':'agendado',actor,`${input.scheduledOn}${input.scheduledTime?' '+input.scheduledTime:''}`)].slice(-30),
 };
 const result=await saveAppointmentEntry(db,{personId,entryId,version:existing?.version||0,data,requestId,actor});
 return {ok:true,result:{id:entryId,personId,version:result?.version||null,replayed:result?.replayed===true,appointment:{...input,id:entryId,personId}}};
}

async function saveEvent(db,body,actor){
 const input=validateAgendaEventInput(body.event);
 const requestId=requestUuid(body,'evento');
 const {catalog}=await readAgendaRows(db);
 const rowsById=new Map(catalog.map(row=>[row.id,row]));
 const existingRow=input.id?rowsById.get(catalogRowId(AGENDA_EVENT_ROW_PREFIX,input.id)):null;
 if(input.id&&!existingRow)fail('Evento não encontrado. Atualize a agenda.',404);
 const existing=existingRow?agendaEventFromCatalogRow(existingRow):null;
 const dates=input.recurrence?expandAgendaRecurrence(input.recurrence,input.on):[input.on];
 const recurrenceId=input.recurrence?(existing?.recurrenceId||agendaDerivedUuid(requestId+':series')):(existing?.recurrenceId||null);
 // Conflito de todas as ocorrências antes de gravar qualquer uma.
 if(body.allowOverlap!==true){
  const rows=await conflictRows(db,new Set(existing?[existing.id]:[]));
  for(const on of dates){
   const conflicts=findAgendaConflicts(rows,{
    id:existing?.id||'',on,endOn:input.allDay?input.endOn:null,time:input.time,
    durationMinutes:input.durationMinutes,allDay:input.allDay,
    blocksAvailability:input.blocksAvailability,status:input.status,title:input.title,
   });
   if(conflicts.length)fail(agendaConflictMessage(conflicts),409);
  }
 }
 const saved=[];
 for(const [index,on] of dates.entries()){
  const isExisting=index===0&&existing;
  const eventId=isExisting?existing.id:agendaDerivedUuid(`${requestId}:event:${index}`);
  const previous=isExisting?existingRow.data:{};
  const data={
   ...previous,kind:input.kind,on,endOn:input.allDay?input.endOn:null,allDay:input.allDay,
   time:input.time,durationMinutes:input.durationMinutes,title:input.title,
   professional:input.professional,room:input.room,location:input.location,notes:input.notes,
   private:input.private,blocksAvailability:input.blocksAvailability,status:input.status,
   recurrence:input.recurrence,recurrenceId:recurrenceId||null,archived:false,
   history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry(isExisting?'editado':'criado',actor,on)].slice(-30),
  };
  const result=await saveCatalogRow(db,{
   rowId:AGENDA_EVENT_ROW_PREFIX+eventId,version:isExisting?existingRow.version:0,data,
   requestId:index===0?requestId:agendaDerivedUuid(`${requestId}:save:${index}`),actor,
  });
  saved.push({id:eventId,on,version:result?.version||null,replayed:result?.replayed===true});
 }
 return {ok:true,result:{id:saved[0]?.id,occurrences:saved,recurrenceId:recurrenceId||null}};
}

async function findAgendaItem(db,id){
 if(!id||typeof id!=='string')fail('Escolha o item da agenda.');
 const {appointments,catalog,legacyAppointments}=await readAgendaRows(db);
 const entry=appointments.find(row=>row.id===id);
 if(entry)return {type:'appointment',entry,appointments,catalog};
 const row=catalog.find(item=>item.id===catalogRowId(AGENDA_EVENT_ROW_PREFIX,id));
 if(row){const event=agendaEventFromCatalogRow(row);if(event)return {type:'event',row,event,appointments,catalog};}
 const legacyRow=(legacyAppointments||[]).find(item=>item.id===id);
 if(legacyRow){
  const overlayRow=legacyOverlayRow(catalog,id);
  const merged=legacyAppointmentWithOverlay(legacyRow,overlayRow?.data);
  return {type:'legacy',legacyRow,overlayRow,merged,appointments,catalog};
 }
 fail('Item da agenda não encontrado. Atualize a agenda.',404);
}

async function updateAppointmentStatus(db,body,actor,{status,reason='',actionLabel}){
 const item=await findAgendaItem(db,body.id);
 const requestId=requestUuid(body,'atendimento');
 if(item.type==='appointment'){
  const previous=item.entry.data||{};
  const data={...previous,status,...(reason?{cancelReason:reason}:{}),
   history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry(actionLabel,actor,reason)].slice(-30)};
  const result=await saveAppointmentEntry(db,{personId:item.entry.person_id,entryId:item.entry.id,version:item.entry.version,data,requestId,actor});
  return {entry:item.entry,previous,result};
 }
 if(item.type==='legacy'){
  const result=await saveLegacyOverlay(db,{
   legacyRow:item.legacyRow,overlayRow:item.overlayRow,requestId,actor,actionLabel,detail:reason,
   patch:{status,...(reason?{cancelReason:reason}:{})},
  });
  return {legacyRow:item.legacyRow,previous:item.merged,result};
 }
 const previous=item.row.data||{};
 const data={...previous,status,...(reason?{cancelReason:reason}:{}),
  history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry(actionLabel,actor,reason)].slice(-30)};
 const result=await saveCatalogRow(db,{rowId:item.row.id,version:item.row.version,data,requestId,actor});
 return {event:item.event,previous,result};
}

async function eventStatus(db,body,actor){
 const status=body.status==='missed'?'no_show':body.status;
 if(!APPOINTMENT_STATUSES.includes(status))fail('Escolha uma situação válida.');
 const {result}=await updateAppointmentStatus(db,body,actor,{status,actionLabel:status});
 return {ok:true,result:{id:body.id,status,version:result?.version||null,replayed:result?.replayed===true}};
}

async function eventCancel(db,body,actor){
 const reason=text(body.reason,500,true);
 const status=body.noShow===true?'no_show':'cancelled';
 const item=await findAgendaItem(db,body.id);
 const on=item.type==='appointment'?item.entry.data?.scheduledOn:item.type==='legacy'?item.merged.scheduled_on:item.event.on;
 const time=item.type==='appointment'?item.entry.data?.scheduledTime||null:item.type==='legacy'?item.merged.scheduled_time||null:item.event.time;
 const {result}=await updateAppointmentStatus(db,body,actor,{status,reason,actionLabel:status});
 const {catalog}=await readAgendaRows(db);
 const {waitlist}=extractAgendaCatalog(catalog);
 const suggestions=status==='cancelled'?waitlistSuggestions(waitlist,{on,time}):[];
 return {ok:true,result:{id:body.id,status,version:result?.version||null,replayed:result?.replayed===true,suggestions}};
}

async function eventReschedule(db,body,actor){
 const on=dayValue(body.on,'a nova data');
 const time=body.time===undefined||body.time===null?null:timeValue(body.time);
 const scope=['single','following','series'].includes(body.scope)?body.scope:'single';
 const item=await findAgendaItem(db,body.id);
 const requestId=requestUuid(body,'reagendamento');
 if(item.type==='appointment'){
  const previous=item.entry.data||{};
  const newTime=time||previous.scheduledTime||null;
  await assertNoConflict(db,{
   id:item.entry.id,on,time:newTime,durationMinutes:previous.durationMinutes||60,
   allDay:false,blocksAvailability:true,status:previous.status||'scheduled',title:previous.title,
  },body.allowOverlap===true,new Set([item.entry.id]));
  const data={...previous,scheduledOn:on,scheduledTime:newTime||'',
   history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry('reagendado',actor,`${previous.scheduledOn||''} → ${on}`)].slice(-30)};
  const result=await saveAppointmentEntry(db,{personId:item.entry.person_id,entryId:item.entry.id,version:item.entry.version,data,requestId,actor});
  return {ok:true,result:{id:body.id,on,time:newTime,version:result?.version||null,replayed:result?.replayed===true}};
 }
 if(item.type==='legacy'){
  const newTime=time||item.merged.scheduled_time||null;
  await assertNoConflict(db,{
   id:item.legacyRow.id,on,time:newTime,durationMinutes:item.merged.durationMinutes||60,
   allDay:false,blocksAvailability:true,status:item.merged.status||'scheduled',title:item.merged.procedure_name,
  },body.allowOverlap===true,new Set([item.legacyRow.id]));
  const result=await saveLegacyOverlay(db,{
   legacyRow:item.legacyRow,overlayRow:item.overlayRow,requestId,actor,actionLabel:'reagendado',
   detail:`${item.merged.scheduled_on||''} → ${on}`,
   patch:{scheduledOn:on,scheduledTime:newTime},
  });
  return {ok:true,result:{id:body.id,on,time:newTime,version:result?.version||null,replayed:result?.replayed===true}};
 }
 const event=item.event;
 const deltaDays=daysBetween(event.on,on);
 const {catalog}=await readAgendaRows(db);
 const {agendaEvents}=extractAgendaCatalog(catalog);
 const targets=event.recurrenceId&&scope!=='single'
  ?agendaEvents.filter(row=>row.recurrenceId===event.recurrenceId&&(scope==='series'||row.on>=event.on))
  :[event];
 const targetIds=new Set(targets.map(row=>row.id));
 if(body.allowOverlap!==true){
  const rows=await conflictRows(db,targetIds);
  for(const target of targets){
   const newOn=addDays(target.on,deltaDays);
   const conflicts=findAgendaConflicts(rows,{
    id:target.id,on:newOn,endOn:target.endOn?addDays(target.endOn,deltaDays):null,
    time:target.id===event.id?(time||target.time):target.time,
    durationMinutes:target.durationMinutes,allDay:target.allDay,
    blocksAvailability:target.blocksAvailability,status:target.status,title:target.title,
   });
   if(conflicts.length)fail(agendaConflictMessage(conflicts),409);
  }
 }
 const moved=[];
 for(const [index,target] of targets.entries()){
  const row=catalog.find(itemRow=>itemRow.id===AGENDA_EVENT_ROW_PREFIX+target.id);
  const previous=row.data||{};
  const newOn=addDays(target.on,deltaDays);
  const data={...previous,on:newOn,endOn:target.endOn?addDays(target.endOn,deltaDays):null,
   time:target.allDay?null:(target.id===event.id?(time||target.time):target.time),
   history:[...(Array.isArray(previous.history)?previous.history:[]),historyEntry('reagendado',actor,`${target.on} → ${newOn}`)].slice(-30)};
  const result=await saveCatalogRow(db,{rowId:row.id,version:row.version,data,
   requestId:index===0?requestId:agendaDerivedUuid(`${requestId}:move:${index}`),actor});
  moved.push({id:target.id,on:newOn,version:result?.version||null});
 }
 return {ok:true,result:{id:body.id,on,time:time||event.time,scope,moved}};
}

async function waitlistSave(db,body,actor){
 const input=validateWaitlistInput(body);
 const requestId=body.requestId?requestUuid(body,'lista de espera'):randomUUID();
 const {catalog}=await readAgendaRows(db);
 const existingRow=input.id?catalog.find(row=>row.id===catalogRowId(AGENDA_WAITLIST_ROW_PREFIX,input.id)):null;
 if(input.id&&!existingRow)fail('Item da lista de espera não encontrado. Atualize a agenda.',404);
 const itemId=input.id?String(input.id).replace(AGENDA_WAITLIST_ROW_PREFIX,''):agendaDerivedUuid(requestId+':waitlist');
 const previous=existingRow?.data||{};
 const data={
  ...previous,patient:input.patient,personId:input.personId,procedure:input.procedure,
  preferredOn:input.preferredOn,preferredTime:input.preferredTime,notes:input.notes,
  archived:false,createdAt:previous.createdAt||new Date().toISOString(),
 };
 const result=await saveCatalogRow(db,{rowId:AGENDA_WAITLIST_ROW_PREFIX+itemId,version:existingRow?.version||0,data,requestId,actor});
 return {ok:true,result:{id:itemId,version:result?.version||null,replayed:result?.replayed===true,item:{...input,id:itemId}}};
}

async function waitlistRemove(db,body,actor){
 if(!body.id||typeof body.id!=='string')fail('Escolha o item da lista de espera.');
 const {catalog}=await readAgendaRows(db);
 const row=catalog.find(item=>item.id===catalogRowId(AGENDA_WAITLIST_ROW_PREFIX,body.id));
 if(!row)fail('Item da lista de espera não encontrado. Atualize a agenda.',404);
 if(row.data?.archived)return {ok:true,result:{id:body.id,removed:true,replayed:true}};
 const requestId=body.requestId?requestUuid(body,'lista de espera'):randomUUID();
 const data={...row.data,archived:true,removedAt:new Date().toISOString(),removedBy:actorOf(actor).actorName};
 const result=await saveCatalogRow(db,{rowId:row.id,version:row.version,data,requestId,actor});
 return {ok:true,result:{id:body.id,removed:true,version:result?.version||null}};
}

export async function agendaRoute(db,action,request,url,actor={}){
 if(!action.startsWith('agenda-'))return null;
 if(request.method!=='POST')fail('Método não permitido.',405);
 const raw=await request.text();
 if(raw.length>60000)fail('Solicitação da agenda muito grande.',413);
 let body;
 try{body=JSON.parse(raw||'{}');}catch{fail('Solicitação da agenda inválida.');}
 if(!own(body))fail('Solicitação da agenda inválida.');
 switch(action){
  case 'agenda-appointment-save':return saveAppointment(db,body,actor);
  case 'agenda-event-save':return saveEvent(db,body,actor);
  case 'agenda-event-status':return eventStatus(db,body,actor);
  case 'agenda-event-cancel':return eventCancel(db,body,actor);
  case 'agenda-event-reschedule':return eventReschedule(db,body,actor);
  case 'agenda-waitlist-save':return waitlistSave(db,body,actor);
  case 'agenda-waitlist-remove':return waitlistRemove(db,body,actor);
  default:fail('Operação da agenda não encontrada.',404);
 }
}
export {clinicToday as agendaToday};
