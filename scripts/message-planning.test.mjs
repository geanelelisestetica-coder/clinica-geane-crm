import test from 'node:test';
import assert from 'node:assert/strict';
import {checksum} from '../lib/core.js';
import {nextCadenceTask} from '../lib/relationship-engine.js';
import {buildRelationshipRepositoryState,relationshipCadenceForPlanning,relationshipPlanningBaseline,relationshipLegacyScheduledOn} from '../lib/relationship-repository.js';

const today='2026-10-27',pid='10000000-0000-4000-8000-000000000001',rid='20000000-0000-4000-8000-000000000001';
const planning={version:1,startedOn:'2026-10-26',startedAt:'2026-10-26T21:00:00.000Z',legacyTaskRebases:{}};
function fixture({category='interested',lastContact='2026-08-20',createdAt='2026-09-01T12:00:00Z',nextAction='',nextActionOn=null,planningValue=planning}={}){
 const cells=['Não iniciada','Paciente de verificação','31987654321','Anotação original preservada',lastContact?lastContact.split('-').reverse().join('/'):'','Botox'];
 const record={id:rid,person_id:pid,version:3,cells,original_cells:[...cells],archived:false,merged_into:null,next_action:nextAction,next_action_on:nextActionOn,next_action_done:false};
 const person={id:pid,primary_record_id:rid,version:1,created_at:createdAt};
 const profile={id:pid,person_id:pid,version:1,category_override:category,lost:false,contact_preference:'allowed',club_botox:false,club_skin:false,total_spent:null,last_contact_on:null,last_response_on:null};
 const legacy={setting:{value:{relationshipPlanning:structuredClone(planningValue)}},people:[person],records:[record],profiles:[{id:pid,primary_record_id:rid,name:cells[1],phone:cells[2],last_contact_on:lastContact,archived:false,action:nextAction?{record_id:rid}:null}]};
 return {legacy,rows:[[profile],[],[],[],[],[],[]]};
}
const build=(f,date=today)=>buildRelationshipRepositoryState(f.legacy,f.rows,{today:date});
const realTask=(step,date,extra={})=>({id:'task-'+step,person_id:pid,cadence_id:'cadence',version:1,step_key:step,status:'pending',scheduled_on:date,scheduled_at:null,reason:'Acompanhamento',message:'',...extra});
const sourceProcedure=extra=>({id:'procedure',person_id:pid,version:1,procedure_key:'botox',performed_on:'2026-08-20',maintenance_on:'2026-12-20',amount:null,notes:'Histórico clínico preservado',manual_steps:[],status:'active',created_at:'2026-10-26T18:00:00Z',...extra});
const sourceCadence=(kind,extra={})=>({id:'cadence',person_id:pid,version:1,kind,status:'active',started_on:'2026-08-20',created_at:'2026-10-26T18:00:00Z',payload:{},...extra});
const eligible=s=>s.tasks.filter(t=>t.status==='pending'&&t.can_message);
function botoxFixture({steps=['D1','D15','D30','D90','maintenance'],extraProcedure={},extraCadence={}}={}){
 const f=fixture({category:'active'}),p=sourceProcedure(extraProcedure);
 f.rows[1]=[p];f.rows[3]=[sourceCadence('procedure',{procedure_id:p.id,...extraCadence})];
 const dates={D1:'2026-08-21',D15:'2026-09-04',D30:'2026-09-19',D90:'2026-11-18',maintenance:'2026-12-20'};
 f.rows[4]=steps.map(step=>realTask(step,dates[step],{procedure_id:p.id}));return f;
}

test('baseline v2 fixa o corte em 27/10 sem usar o dia móvel da leitura',()=>{
 assert.deepEqual(relationshipPlanningBaseline({}),{version:2,startedOn:'2026-10-26',startedAt:null,skipBeforeOn:today,legacyTaskRebases:{}});
 const invalid={setting:{value:{relationshipPlanning:{startedOn:'2026-02-30',startedAt:'inválido'}}}};
 assert.equal(relationshipPlanningBaseline(invalid).skipBeforeOn,today);
 const saved={setting:{value:{relationshipPlanning:{startedOn:'2026-11-01',startedAt:'2026-11-01T09:00:00-03:00'}}}};
 assert.equal(relationshipPlanningBaseline(saved).startedOn,'2026-11-01');assert.equal(relationshipPlanningBaseline(saved).skipBeforeOn,today);
 assert.equal(relationshipPlanningBaseline(saved).startedAt,'2026-11-01T12:00:00.000Z');
});
test('último contato histórico orienta a continuidade sem reiniciar D1 ou inventar envios',()=>{
 const f=fixture(),before=structuredClone(f),s=build(f),first=eligible(s)[0];
 assert.equal(first.kind,'reactivation');assert.equal(first.step_key,'reactivation_1');assert.equal(first.scheduled_on,'2026-12-25');
 assert.equal(s.counts.overdue,0);assert.equal(s.patients[0].last_contact_on,'2026-08-20');assert.equal(s.counts.sent,0);
 assert.equal(s._data.cadences[0].first_sent_on,undefined);assert.equal(s._data.cadences[0].initial_completed_on,undefined);assert.deepEqual(f,before);
});
test('contato sem histórico permanece em D0 sem data e não vira atraso',()=>{
 const s=build(fixture({lastContact:null})),first=eligible(s)[0];
 assert.equal(first.step_key,'D0');assert.equal(first.scheduled_on,null);assert.equal(first.group,'undated');assert.equal(s.counts.overdue,0);
});
test('inativo encaixa reativação no ciclo factual e depois conta 60 dias do envio real',()=>{
 const f=fixture({category:'inactive'}),s=build(f),first=eligible(s)[0],cadence=s._data.cadences.find(c=>c.id===first.cadence_id);
 assert.equal(first.kind,'reactivation');assert.equal(first.scheduled_on,'2026-12-18');assert.equal(s.counts.overdue,0);
 const sent={...first,id:'real-sent',virtual_type:undefined,status:'sent',sent_on:'2026-12-19',sent_at:'2026-12-19T18:00:00Z'};
 const next=nextCadenceTask(cadence,{tasks:[sent],profile:f.rows[0][0],today:'2026-12-19'});
 assert.equal(next.step_key,'reactivation_2');assert.equal(next.scheduled_on,'2027-02-17');assert.equal(next.scheduled_at,'2027-02-17T18:00:00.000Z');
});
test('Botox de 20/08 pula D1/D15/D30 e segue D90 em 18/11 sem atrasos retroativos',()=>{
 const f=botoxFixture(),before=structuredClone(f),s=build(f);
 assert.equal(s.patients[0].next_task.step_key,'D90');assert.equal(s.patients[0].next_task.scheduled_on,'2026-11-18');assert.equal(s.counts.overdue,0);
 for(const key of ['D1','D15','D30']){const task=s.tasks.find(t=>t.id==='task-'+key);assert.equal(task.adoption_skipped,true);assert.equal(task.can_message,false);assert.equal(task.can_send_now,false);assert.equal(task.status,'expired');}
 assert.equal(s.patients[0].procedures[0].performed_on,'2026-08-20');assert.equal(s.patients[0].procedures[0].computed_maintenance_on,'2026-12-20');
 assert.equal(s.counts.sent,0);assert.deepEqual(f,before);assert.equal(s._data.events.length,0);
});
test('etapa que vence expira e a cadência segue para a próxima futura, sem atraso acumulado',()=>{
 const f=botoxFixture(),first=build(f),later=build(f,'2026-11-19');
 assert.equal(first.patients[0].next_task.scheduled_on,'2026-11-18');
 assert.equal(later.tasks.find(t=>t.id==='task-D90').status,'expired');
 assert.equal(later.patients[0].next_task.step_key,'maintenance');assert.equal(later.patients[0].next_task.scheduled_on,'2026-12-20');
 assert.equal(later.counts.overdue,0);assert.equal(later._planning.skipBeforeOn,today);
});
test('entrada histórica criada em 01/11 fixa corte próprio; D3 de sábado envia na segunda e o vencido expira',()=>{
 const f=fixture({createdAt:'2026-11-01T12:00:00Z',lastContact:'2026-10-28'}),first=build(f,'2026-11-01'),later=build(f,'2026-11-10');
 assert.equal(first.patients[0].next_task.step_key,'D3');assert.equal(first.patients[0].next_task.scheduled_on,'2026-10-31');
 assert.equal(first._data.cadences[0].payload.schedule_skip_before_on,'2026-11-01');assert.equal(first._data.cadences[0].payload.schedule_origin_on,'2026-10-28');
 assert.ok(!later.tasks.some(t=>t.step_key==='D7'&&t.status==='pending'),'D7 vencido não ressuscita como pendente');
 assert.equal(later.counts.overdue,0);assert.ok(!later.patients[0].next_task||later.patients[0].next_task.scheduled_on>='2026-11-10');
});
test('só D1 salvo permite projetar D90 inexistente na mesma cadência sem regravar dados',()=>{
 const f=botoxFixture({steps:['D1']}),before=structuredClone(f),s=build(f),next=s.patients[0].next_task;
 assert.equal(next.step_key,'D90');assert.equal(next.scheduled_on,'2026-11-18');assert.equal(next.virtual_type,'aligned');assert.equal(next.cadence_id,'cadence');
 assert.equal(s._data.tasks.length,1);assert.equal(s._data.cadences.length,1);assert.deepEqual(f,before);
});
test('confirmar D90 não ressuscita D1/D15/D30 omitidos',()=>{
 const f=botoxFixture(),s=build(f),c=s._data.cadences[0],p=s._data.procedures[0],sent={...s.tasks.find(t=>t.step_key==='D90'),status:'sent',sent_on:'2026-11-18',sent_at:'2026-11-18T12:00:00Z'};
 const next=nextCadenceTask(c,{procedure:p,tasks:[...f.rows[4].filter(t=>t.step_key!=='D90'),sent],today:'2026-11-18'});
 assert.equal(next.step_key,'maintenance');assert.equal(next.scheduled_on,'2026-12-20');
});
test('manutenção histórica vencida é omitida sem alterar vencimento factual ou categoria clínica',()=>{
 const f=botoxFixture({steps:['maintenance'],extraProcedure:{performed_on:'2025-08-20',maintenance_on:'2025-12-20'}});f.rows[0][0].category_override='overdue';f.rows[4][0].scheduled_on='2025-12-20';
 const before=structuredClone(f),s=build(f),task=s.tasks.find(t=>t.id==='task-maintenance');
 assert.equal(task.scheduled_on,'2025-12-20');assert.equal(task.adoption_skipped,true);assert.equal(task.can_send_now,false);assert.equal(s.counts.overdue,0);
 assert.equal(s.patients[0].category_id,'overdue');assert.deepEqual(f,before);
});
test('datas manuais futuras, sem data e retomadas prevalecem sobre encaixe automático',()=>{
 const f=botoxFixture({steps:[]});f.rows[4]=[realTask('D15','2026-11-19',{procedure_id:'procedure',payload:{manual_schedule:true}}),realTask('D30',null,{procedure_id:'procedure',payload:{manual_schedule:true}}),realTask('manual_resume_test','2026-11-25',{procedure_id:'procedure'})];
 f.rows[6]=[{id:'appointment',person_id:pid,scheduled_on:'2026-11-03',procedure_name:'Botox',status:'scheduled'}];
 const before=structuredClone(f),s=build(f);
 for(const [key,date] of [['D15','2026-11-19'],['D30',null],['manual_resume_test','2026-11-25']]){const task=s.tasks.find(t=>t.id==='task-'+key);assert.equal(task.scheduled_on,date);assert.equal(task.adoption_skipped,false);}
 assert.deepEqual(s._data.appointments,before.rows[6]);assert.deepEqual(f,before);
});
test('orçamento histórico segue apresentação real e orçamento atual conserva 24 horas exatas',()=>{
 const p=relationshipPlanningBaseline({}),quote={id:'quote',person_id:pid,presented_on:'2026-08-20',presented_at:'2026-08-20T18:00:00Z'},historical=sourceCadence('quote',{quote_id:'quote',payload:{schedule_anchor_on:'2026-10-26'}});
 const c=relationshipCadenceForPlanning(historical,p,{quote}),next=nextCadenceTask(c,{quote,tasks:[],today});
 assert.equal(next.kind,'reactivation');assert.equal(next.scheduled_on,'2026-12-25');assert.equal(c.payload.schedule_origin_on,'2026-08-20');assert.equal(c.payload.schedule_anchor_on,undefined);
 const currentQuote={...quote,presented_on:today,presented_at:'2026-10-27T18:00:00Z'},current=relationshipCadenceForPlanning(sourceCadence('quote',{quote_id:'quote',started_on:today}),p,{quote:currentQuote});
 const exact=nextCadenceTask(current,{quote:currentQuote,tasks:[],today});assert.equal(exact.step_key,'D1');assert.equal(exact.scheduled_at,'2026-10-28T18:00:00.000Z');
});
test('D0 confirmado conserva relógio de 24 horas e histórico',()=>{
 const c=sourceCadence('interested',{started_on:today,first_sent_on:today,first_sent_at:'2026-10-27T19:30:00Z'}),sent=realTask('D0',today,{status:'sent',sent_on:today,sent_at:'2026-10-27T19:30:00Z'}),before=structuredClone(sent);
 const candidate=relationshipCadenceForPlanning(c,relationshipPlanningBaseline({}),{tasks:[sent],lastContactOn:'2026-08-20'}),next=nextCadenceTask(candidate,{tasks:[sent],today});
 assert.equal(candidate.payload.schedule_origin_on,today);assert.equal(next.step_key,'D1');assert.equal(next.scheduled_at,'2026-10-28T19:30:00.000Z');assert.equal(Date.parse(next.scheduled_at)-Date.parse(sent.sent_at),86400000);assert.deepEqual(sent,before);
});
test('âncora v1 persistida é substituída pela origem factual sem regravar cadência',()=>{
 const c=sourceCadence('interested',{payload:{schedule_anchor_on:'2026-10-26',schedule_anchor_at:'2026-10-26T18:00:00Z',schedule_start_step:'D1',campaign:false}}),before=structuredClone(c);
 const projected=relationshipCadenceForPlanning(c,relationshipPlanningBaseline({}),{lastContactOn:'2026-08-20'});
 assert.equal(projected.payload.schedule_anchor_on,undefined);assert.equal(projected.payload.schedule_anchor_at,undefined);assert.equal(projected.payload.schedule_start_step,undefined);
 assert.equal(projected.payload.schedule_origin_on,'2026-08-20');assert.equal(projected.payload.schedule_skip_before_on,today);assert.equal(projected.payload.campaign,false);assert.deepEqual(c,before);
});
test('ações legadas manuais mantêm datas e só reaplicam assinatura explicitamente revisada',()=>{
 const record={id:rid,next_action:'Retomar a conversa',next_action_on:'2026-08-21',next_action_done:false,version:2},signature=checksum(JSON.stringify([record.next_action,record.next_action_on,record.next_action_done])),p={...relationshipPlanningBaseline({}),legacyTaskRebases:{[rid]:{signature,scheduledOn:'2026-10-26'}}};
 assert.equal(relationshipLegacyScheduledOn(record,p),'2026-10-26');assert.equal(record.next_action_on,'2026-08-21');
 assert.equal(relationshipLegacyScheduledOn({...record,next_action_on:'2026-11-20'},p),'2026-11-20');assert.equal(relationshipLegacyScheduledOn({...record,next_action:'Outro combinado'},p),'2026-08-21');assert.equal(relationshipLegacyScheduledOn({...record,next_action_on:null},p),null);
 const f=fixture({nextAction:'Retomar conversa',nextActionOn:'2026-11-20'}),before=structuredClone(f),s=build(f);
 assert.equal(s.tasks.find(t=>t.virtual_type==='legacy').scheduled_on,'2026-11-20');assert.deepEqual(f,before);
});
test('perdido e opt-out impedem mensagens inclusive nas etapas projetadas',()=>{
 for(const patch of [{category_override:'lost',lost:true,contact_preference:'do_not_contact'},{contact_preference:'do_not_contact'}]){
  const f=botoxFixture({steps:['D1']});Object.assign(f.rows[0][0],patch);const s=build(f);
  assert.equal(eligible(s).length,0);assert.equal(s.tasks.some(t=>t.can_send_now),false);assert.equal(s.counts.sent,0);
 }
});
for(const [label,key,nextKey,virtualType] of [['etapa alinhada','reactivation_1','reactivation_2','aligned'],['etapa física','D7','reactivation_1',undefined]])test(`origem factual auditada permanece fixa após envio de ${label} atualizar último contato`,()=>{
 const f=fixture(),payload={schedule_origin_on:'2026-08-20',schedule_skip_before_on:today};
 f.rows[0][0].last_contact_on=today;
 f.rows[3]=[sourceCadence('interested',{started_on:'2026-10-26',first_sent_on:today,last_sent_on:today,...(key==='D7'?{initial_completed_on:today}:{}),payload:{schedule_anchor_on:'2026-10-26',schedule_start_step:'D1'}})];
 f.rows[4]=[realTask('D1','2026-08-21'),realTask(key,today,{status:'sent',sent_on:today,sent_at:'2026-10-27T18:00:00Z'})];
 const first={id:'first-audit',cadence_id:'cadence',person_id:pid,kind:'task:sent',task_id:'task-'+key,created_at:'2026-10-27T18:00:00Z',payload:{request:{cadencePayload:payload,...(virtualType?{virtualType}:{})}}};
 const later={...first,id:'later-audit',kind:'task:edit',created_at:'2026-10-28T18:00:00Z',payload:{request:{cadencePayload:{schedule_origin_on:today,schedule_skip_before_on:'2026-11-01'}}}};
 const unrelated={...first,id:'other-cadence-audit',cadence_id:'other',created_at:'2026-10-26T18:00:00Z',payload:{request:{cadencePayload:{schedule_origin_on:'2026-10-01',schedule_skip_before_on:'2026-10-26'}}}};
 f.rows[5]=[later,unrelated,first];
 const before=structuredClone(f),s=build(f),next=s.patients[0].next_task,c=s._data.cadences[0];
 assert.equal(c.payload.schedule_origin_on,'2026-08-20');assert.equal(c.payload.schedule_skip_before_on,today);
 assert.equal(s.patients[0].last_contact_on,today);assert.equal(next.kind,'reactivation');assert.equal(next.step_key,nextKey);assert.equal(next.scheduled_on,'2026-12-26');
 assert.equal(eligible(s).some(task=>/^D[0137]$/.test(task.step_key)),false);assert.equal(s.counts.sent,1);assert.deepEqual(f,before);
});
