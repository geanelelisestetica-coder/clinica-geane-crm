import test from 'node:test';
import assert from 'node:assert/strict';
import {RELATIONSHIP_CATEGORIES,PROCEDURE_CATALOG,addRelationshipDays,addRelationshipMonths,relationshipToday,classifyPatient,procedurePlan,nextCadenceTask,patientBadges,canMessagePatient,personalizeMessage,buildRelationshipState,relationshipScheduleAnchor,scheduleRelationshipTask,relationshipTaskDisplayName} from '../lib/relationship-engine.js';

const today='2026-10-26';
const procedure=(key='botox',extra={})=>({id:'procedure-'+key,person_id:'p',procedure_key:key,performed_on:'2026-10-01',status:'active',amount:1000,...extra});
const cadence=(kind='interested',extra={})=>({id:'cadence',person_id:'p',kind,status:'active',started_on:'2026-10-01',...extra});
const sent=(step_key,sent_on,extra={})=>({id:'task-'+step_key,cadence_id:'cadence',person_id:'p',step_key,status:'sent',sent_on,...extra});
const pending=(step_key,scheduled_on,extra={})=>({id:'task-'+step_key,cadence_id:'cadence',person_id:'p',step_key,status:'pending',scheduled_on,...extra});
const state=(extra={},date=today,now=new Date('2026-10-26T15:00:00Z'))=>buildRelationshipState({people:[{id:'p',primary_record_id:'record'}],records:[{id:'record',person_id:'p',cells:['Em andamento','Ana Silva','31987654321','Prefere conversar à tarde','','Botox'],archived:false}],profiles:[],procedures:[],cadences:[],quotes:[],tasks:[],...extra},date,now);

test('agenda keeps the original appointments, sorts real hours and excludes clinical sessions',()=>{
 const result=state({
  procedures:[procedure('botox')],
  appointments:[{id:'legacy',person_id:'p',scheduled_on:today,procedure_name:'Retorno antigo',status:'scheduled'}],
  chartActivities:[
   {id:'late',person_id:'p',kind:'appointment',data:{title:'Avaliação',scheduledOn:today,scheduledTime:'16:30',status:'confirmed'}},
   {id:'early',person_id:'p',kind:'appointment',data:{title:'Retorno',scheduledOn:today,scheduledTime:'09:00',status:'scheduled'}},
   {id:'hidden',person_id:'p',kind:'appointment',archived:true,data:{scheduledOn:today,scheduledTime:'07:00',status:'scheduled'}},
   {id:'session',person_id:'p',kind:'combo-session',data:{status:'completed',performedOn:today,items:[{procedureId:'procedure-botox'}]}},
  ],
 });
 assert.deepEqual(result.agenda.map(row=>[row.id,row.personId,row.time,row.editable]),[
  ['early','p','09:00',true],['late','p','16:30',true],['legacy','p',null,false],
 ]);
 assert.equal(result.agenda[1].status,'confirmed');
});

test('five exclusive categories, correct labels and fixed identity',()=>{
  assert.deepEqual(RELATIONSHIP_CATEGORIES.map(item=>item.id),['active','overdue','inactive','interested','lost']);
  assert.equal(classifyPatient({},today).id,'interested');
  assert.equal(classifyPatient({person:{name:'Cliente da manutenção',interest:'Botox'}},today).id,'interested','A list name or interest is not a performed procedure');
});
test('lost has absolute priority over manual and automatic categories',()=>{
  const procedures=[procedure('botox',{maintenance_on:'2026-01-01'})];
  for(const profile of [{lost:true,category_override:'active'},{contact_preference:'do_not_contact',category_override:'interested'},{category_override:'lost'}])assert.equal(classifyPatient({profile,procedures},today).id,'lost');
});
test('staff can override a category without altering procedure history',()=>{
  const procedures=[procedure('botox',{maintenance_on:'2026-01-01'})],copy=structuredClone(procedures);
  assert.deepEqual(classifyPatient({profile:{category_override:'active'},procedures},today),{...RELATIONSHIP_CATEGORIES[0],reason:'Categoria escolhida manualmente pela equipe.',automatic:false});
  assert.deepEqual(procedures,copy);
});
test('the maintenance date itself turns the patient overdue, even with another current procedure',()=>{
  assert.equal(classifyPatient({procedures:[procedure('botox',{maintenance_on:today}),procedure('filler',{maintenance_on:'2027-10-01'})]},today).id,'overdue');
});
test('inactive requires MORE than 90 days overdue and no real return',()=>{
  const maintenance=addRelationshipDays(today,-90);
  assert.equal(classifyPatient({procedures:[procedure('botox',{performed_on:'2026-01-01',maintenance_on:maintenance})]},today).id,'overdue');
  assert.equal(classifyPatient({procedures:[procedure('botox',{performed_on:'2026-01-01',maintenance_on:addRelationshipDays(maintenance,-1)})]},today).id,'inactive');
});
test('a recent different procedure keeps an old maintenance overdue but not inactive for no return',()=>{
  assert.equal(classifyPatient({procedures:[procedure('filler',{performed_on:'2025-01-01',maintenance_on:'2026-01-01'}),procedure('botox',{performed_on:'2026-10-01'})]},today).id,'overdue');
});
test('a repeated procedure renews only its own maintenance type',()=>{
  const botox=[procedure('botox',{id:'old',performed_on:'2025-01-01',maintenance_on:'2025-05-01'}),procedure('botox',{id:'new',performed_on:'2026-10-01'})];
  assert.equal(classifyPatient({procedures:botox},today).id,'active');
  assert.equal(classifyPatient({procedures:[...botox,procedure('filler',{performed_on:'2025-01-01',maintenance_on:'2026-10-25'})]},today).id,'overdue');
});
test('cancelled and future procedures never prove a real performed visit',()=>{
  assert.equal(classifyPatient({procedures:[procedure('botox',{status:'cancelled'}),procedure('filler',{performed_on:'2027-01-01'})]},today).id,'interested');
});
test('a real future appointment makes an otherwise interested patient active, never overrides overdue',()=>{
  const appointments=[{scheduled_on:'2026-11-02',status:'scheduled'}];
  assert.equal(classifyPatient({appointments},today).id,'active');
  assert.equal(classifyPatient({appointments,procedures:[procedure('botox',{maintenance_on:'2026-10-25'})]},today).id,'overdue');
});
test('only completed sent initial cadence, without a response, causes unresponsive inactive',()=>{
  const messages=[sent('D0','2026-10-01'),sent('D1','2026-10-02'),sent('D3','2026-10-04'),sent('D7','2026-10-08')];
  assert.equal(classifyPatient({cadences:[cadence()],tasks:messages.slice(0,3)},today).id,'interested');
  assert.equal(classifyPatient({cadences:[cadence()],tasks:messages},today).id,'inactive');
  assert.equal(classifyPatient({cadences:[cadence('interested',{response:'interested',last_response_on:'2026-10-12'})],tasks:messages},today).id,'interested');
});
test('a newly registered reply clears inactivity caused by any older unanswered negotiation',()=>{
  const old=cadence('quote',{id:'old',initial_completed_on:'2026-10-10'}),other=cadence('interested',{id:'other',response:'interested',last_response_on:'2026-10-25'});
  assert.equal(classifyPatient({profile:{last_response_on:'2026-10-25'},cadences:[old,other]},today).id,'interested');
  assert.equal(classifyPatient({profile:{last_response_on:'2026-10-25'},cadences:[old,other],procedures:[procedure('botox',{performed_on:'2025-01-01',maintenance_on:'2026-01-01'})]},today).id,'inactive','A reply alone does not constitute a real clinical return');
});
test('a real return clears an old unanswered sequence while other expired maintenance remains overdue',()=>{
  const cadences=[cadence('interested',{initial_completed_on:'2026-01-15'})],returned=procedure('botox',{performed_on:'2026-10-01'});
  assert.equal(classifyPatient({cadences,procedures:[returned]},today).id,'active');
  assert.equal(classifyPatient({cadences,procedures:[returned,procedure('filler',{performed_on:'2025-01-01',maintenance_on:'2026-01-01'})]},today).id,'overdue');
  assert.equal(classifyPatient({cadences,appointments:[{scheduled_on:'2026-10-01',status:'completed'}]},today).id,'active');
  assert.equal(classifyPatient({cadences,procedures:[procedure('botox',{performed_on:'2025-01-01',maintenance_on:'2026-01-01'})]},today).id,'inactive');
});
test('manual historical spending uses a snapshot to avoid double counting registered procedures',()=>{
  assert.equal(patientBadges({total_spent:20000,spent_procedure_total_at_override:20000},[procedure('botox',{amount:20000})],today).total_spent,20000);
  const result=patientBadges({total_spent:19000,spent_procedure_total_at_override:0},[procedure('botox',{amount:1000})],today);
  assert.equal(result.total_spent,20000);assert(result.badges.some(item=>item.id==='vip'));
  assert.equal(patientBadges({total_spent:20000,spent_procedure_total_at_override:20000},[procedure('botox',{amount:20000}),procedure('filler',{amount:1000})],today).total_spent,21000);
});
test('VIP is threshold inclusive, cancelled/future procedures and quotes do not count as spending',()=>{
  assert(!patientBadges({},[procedure('botox',{amount:19999.99})],today).badges.some(item=>item.id==='vip'));
  assert(patientBadges({},[procedure('botox',{amount:20000})],today).badges.some(item=>item.id==='vip'));
  assert(!patientBadges({},[procedure('botox',{amount:50000,status:'cancelled'}),procedure('filler',{amount:50000,performed_on:'2027-01-01'})],today).badges.some(item=>item.id==='vip'));
});
test('three badges are independent and can coexist',()=>{
  assert.deepEqual(patientBadges({club_botox:true,club_skin:true,total_spent:20000},[],today).badges.map(item=>item.id),['botox','skin','vip']);
});

test('calendar month maintenance clamps month ends and leap dates',()=>{
  assert.equal(addRelationshipMonths('2024-02-29',12),'2025-02-28');
  assert.equal(addRelationshipMonths('2026-10-31',4),'2027-02-28');
  assert.equal(relationshipToday(new Date('2026-10-27T02:50:00Z')),'2026-10-26');
});
test('Botox has D1 D15 D30 D90 and four-month maintenance, D15 window remains editable',()=>{
  const plan=procedurePlan(procedure('botox',{performed_on:'2026-10-01'}));
  assert.deepEqual(plan.steps.map(item=>item.step_key),['D1','D15','D30','D90','maintenance']);
  assert.equal(plan.steps.find(item=>item.step_key==='D15').scheduled_on,'2026-10-16');
  assert.equal(plan.steps.find(item=>item.step_key==='D15').window_end_on,'2026-10-29');
  assert.equal(plan.maintenance_on,'2027-02-01');
  const edited=procedurePlan(procedure('botox',{manual_steps:[{step_key:'D15',scheduled_on:'2026-10-22'}]}));
  assert.equal(edited.steps.find(item=>item.step_key==='D15').scheduled_on,'2026-10-22');
  assert.equal(edited.steps.filter(item=>item.step_key==='D15').length,1);
});
test('each procedure table exactly matches the requested follow-up days',()=>{
  const expected={filler:[1,2,3,20,60,180,270,365],biostimulator:[1,3,7,90,180,270,365],cleansing:[1,45],peeling:[1,4,20,30,90],microneedling:[1,4,20,30,90],hair:[],other:[]};
  for(const [key,days]of Object.entries(expected))assert.deepEqual(procedurePlan(procedure(key)).steps.filter(step=>step.step_key!=='maintenance').map(step=>step.offset_days),days,key);
  assert.equal(PROCEDURE_CATALOG.length,8);
});
test('maintenance is 12 months for filler/bio, 120 days for cleansing and assessment-based for others',()=>{
  assert.equal(procedurePlan(procedure('filler')).maintenance_on,'2027-10-01');
  assert.equal(procedurePlan(procedure('biostimulator')).maintenance_on,'2027-10-01');
  assert.equal(procedurePlan(procedure('cleansing')).maintenance_on,'2027-01-29');
  for(const key of ['peeling','microneedling','hair'])assert.equal(procedurePlan(procedure(key)).maintenance_on,null);
  assert.equal(procedurePlan(procedure('peeling',{maintenance_on:'2027-02-10'})).steps.at(-1).step_key,'maintenance');
});
test('hair uses only manually supplied cadence and date; invalid manual steps do not invent dates',()=>{
  assert.equal(procedurePlan(procedure('hair')).steps.length,0);
  assert.deepEqual(procedurePlan(procedure('hair',{manual_steps:[{days:10},{step_key:'retorno',scheduled_on:'2026-11-01'},null,{days:-1}]})).steps.map(item=>item.scheduled_on),['2026-10-11','2026-11-01']);
});

test('commercial stages advance only after a confirmed previous message',()=>{
  const lead=cadence('interested',{started_on:today});assert.equal(nextCadenceTask(lead,{today}).step_key,'D0');
  const current=pending('D0',today);assert.equal(nextCadenceTask(lead,{tasks:[current],today}).step_key,'D0');
  assert.equal(nextCadenceTask(lead,{tasks:[sent('D0','2026-10-25')],today}).scheduled_on,'2026-10-26');
  const late=nextCadenceTask(lead,{tasks:[sent('D0','2026-10-20'),sent('D1','2026-10-25')],today});
  assert.equal(late.step_key,'D7');assert.equal(late.scheduled_on,'2026-10-27','Late D1 does not move the first-contact anchor; elapsed D3 expires');
  // Sequência inicial toda vencida expira e cai na reativação futura.
  assert.equal(nextCadenceTask(cadence(),{today}).step_key,'reactivation_1');
});
test('D1/D3/D7 respect exact 24/72/168 hours when send timestamp is available',()=>{
  const lead=cadence('interested',{first_sent_on:'2026-10-26',first_sent_at:'2026-10-27T02:50:00Z'}),d0=sent('D0','2026-10-26',{sent_at:'2026-10-27T02:50:00Z'});
  const d1=nextCadenceTask(lead,{tasks:[d0],today});assert.equal(d1.scheduled_on,'2026-10-27');assert.equal(d1.scheduled_at,'2026-10-28T02:50:00.000Z');
  const d3=nextCadenceTask(lead,{tasks:[d0,sent('D1','2026-10-27')],today});assert.equal(d3.scheduled_at,'2026-10-30T02:50:00.000Z');
  const d7=nextCadenceTask(lead,{tasks:[d0,sent('D1','2026-10-27'),sent('D3','2026-10-29')],today});assert.equal(d7.scheduled_at,'2026-11-03T02:50:00.000Z');
});
test('quote follow-ups anchor to presentation, not a late D1 send',()=>{
  const quote={id:'quote',presented_on:'2026-10-25'},budget=cadence('quote',{quote_id:'quote',first_sent_on:'2026-10-26',first_sent_at:'2026-10-26T15:00:00Z'});
  assert.equal(nextCadenceTask(budget,{quote,today}).scheduled_on,'2026-10-26');
  assert.equal(nextCadenceTask(budget,{quote,tasks:[sent('D1','2026-10-26')],today}).scheduled_on,'2026-10-28');
});
test('initial unanswered sequence reactivates 60 days after its actual last send',()=>{
  const messages=[sent('D0','2026-10-01'),sent('D1','2026-10-02'),sent('D3','2026-10-04'),sent('D7','2026-10-20')];
  const next=nextCadenceTask(cadence(),{tasks:messages,today});assert.equal(next.step_key,'reactivation_1');assert.equal(next.scheduled_on,'2026-12-19');
  const another=nextCadenceTask(cadence(),{tasks:[...messages,sent('reactivation_1','2026-12-25')],today:'2027-01-01'});assert.equal(another.step_key,'reactivation_2');assert.equal(another.scheduled_on,'2027-02-23');
});
test('reactivation repeats with exact actual send timestamp when recorded',()=>{
  const task=nextCadenceTask(cadence('reactivation'),{tasks:[sent('reactivation_1','2026-10-26',{sent_at:'2026-10-27T02:50:00Z'})],today});
  assert.equal(task.step_key,'reactivation_2');assert.equal(task.scheduled_at,'2026-12-26T02:50:00.000Z');
});
test('all commercial responses suspend no-response sequence and do not stop independent procedure cadence',()=>{
  for(const response of ['scheduled','interested','responded','waiting','no_interest','lost']){
    assert.equal(nextCadenceTask(cadence('interested',{response}),{tasks:[sent('D0','2026-10-01')],today}),null,response);
    assert.equal(nextCadenceTask(cadence('procedure',{response}),{procedure:procedure('botox',{performed_on:'2026-10-25'}),today}).step_key,'D1',response);
  }
});
test('no interest excludes periodic commercial contact, but allows procedure care and explicit campaign',()=>{
  const profile={contact_preference:'no_interest'};
  assert.equal(nextCadenceTask(cadence('reactivation'),{profile,today}),null);
  assert.equal(nextCadenceTask(cadence('procedure'),{profile,procedure:procedure('botox',{performed_on:'2026-10-25'}),today}).step_key,'D1');
  assert(canMessagePatient(profile,{kind:'manual',payload:{campaign:true}}).allowed);
  assert(!canMessagePatient({lost:true},{kind:'manual',payload:{campaign:true}}).allowed);
});
test('saved campaign cadence is eligible in the full queue for no-interest contacts, while lost always blocks',()=>{
  for(const preference of [{contact_preference:'no_interest'},{no_interest:true}]){
    const input={profiles:[{person_id:'p',...preference}],cadences:[cadence('manual',{payload:{campaign:true}})],tasks:[pending('manual',today)]};
    const result=state(input);
    assert.equal(result.tasks[0].campaign_specific,true);assert.equal(result.tasks[0].can_message,true);assert.equal(result.tasks[0].draft.blocked,false);assert.equal(result.groups.today.length,1);
    assert.equal(state({...input,profiles:[{person_id:'p',...preference,lost:true}]}).groups.today.length,0);
    assert.equal(state({...input,cadences:[cadence('manual')]}).groups.today.length,0);
  }
});
test('lost cancels eligibility even for procedure follow-up',()=>{
  for(const kind of ['interested','quote','procedure','reactivation','manual'])assert.equal(nextCadenceTask(cadence(kind),{profile:{lost:true},procedure:procedure(),today}),null);
});
test('manual date overrides and a paused manual return does not revive old overdue D1',()=>{
  const pause=cadence('interested',{status:'paused',response:'waiting',manual_resume_on:'2026-11-10'}),task=pending('manual_resume_request','2026-11-10');
  assert.equal(nextCadenceTask(pause,{tasks:[sent('D0','2026-10-01'),task],today}).step_key,'manual_resume_request');
  const after=nextCadenceTask(cadence(),{tasks:[sent('D0','2026-10-01'),sent('manual_resume_request','2026-11-10')],today:'2026-11-10'});
  assert.equal(after.kind,'reactivation');assert.equal(after.scheduled_on,'2027-01-09');
});

test('weekly work screen groups by send day and expired tasks leave the groups',()=>{
  const rows=[pending('old','2026-10-23'),pending('weekend','2026-10-25'),pending('today',today),pending('this-week','2026-11-01'),pending('future','2026-11-02'),pending('manual',null)];
  const result=state({tasks:rows});
  // 'old' (sexta) expirou; 'weekend' (domingo) envia hoje; grupos sem vencidas.
  assert.deepEqual(Object.values(result.groups).map(group=>group.length),[0,2,0,2,1]);
  assert.equal(result.groups.undated[0].scheduled_on,null);assert.equal(result.counts.overdue,0);
  assert.equal(result.tasks.find(t=>t.step_key==='old').status,'expired');
});
test('upcoming manual return remains visible even while negotiation cadence is paused',()=>{
  const result=state({cadences:[cadence('interested',{status:'paused',response:'waiting',manual_resume_on:'2026-11-10'})],tasks:[pending('manual_resume_request','2026-11-10'),pending('D1','2026-10-02')]});
  assert.equal(result.groups.upcoming.length,1);assert.equal(result.groups.overdue.length,0);assert.equal(result.groups.upcoming[0].can_message,true);
});
test('a timestamped follow-up cannot be confirmed before 24 hours even on its scheduled local day',()=>{
  const tasks=[pending('D1','2026-10-27',{scheduled_at:'2026-10-28T02:50:00Z'})];
  const early=state({tasks},'2026-10-27',new Date('2026-10-27T15:00:00Z'));
  assert.equal(early.groups.today.length,1);assert.equal(early.groups.today[0].due_now,false);assert.equal(early.groups.today[0].can_send_now,false);
  const due=state({tasks},'2026-10-27',new Date('2026-10-28T02:51:00Z'));assert.equal(due.groups.today[0].can_send_now,true);
});
test('coincident commercial messages are signalled while procedure tasks stay distinct',()=>{
  const result=state({tasks:[pending('D1',today,{id:'a',cadence_id:'a',kind:'interested'}),pending('D1',today,{id:'b',cadence_id:'b',kind:'quote'}),pending('D1',today,{id:'care',cadence_id:'c',kind:'procedure',procedure_id:'procedure-botox'})],procedures:[procedure()]});
  assert.equal(result.groups.today.length,3);assert.equal(result.tasks.find(item=>item.id==='a').collision_count,2);assert.equal(result.tasks.find(item=>item.id==='care').coincidence,false);
});
test('changing category never removes completed message history',()=>{
  const tasks=[sent('D0','2026-10-01',{message:'Mensagem realmente enviada',procedure_id:null})];
  const result=state({profiles:[{person_id:'p',lost:true,version:2}],tasks});
  assert.equal(result.patients[0].category_id,'lost');assert.equal(result.patients[0].tasks[0].message,'Mensagem realmente enviada');assert.equal(result.counts.tasks,0);
});
test('valid original last-contact date is preserved without treating a future or invalid date as a past contact',()=>{
  const records=[{id:'record',person_id:'p',cells:['Em andamento','Ana','','','20/10/2026','Botox'],archived:false},{id:'future',person_id:'p',cells:['','','','','02/11/2026','']},{id:'invalid',person_id:'p',cells:['','','','','31/02/2026','']}];
  assert.equal(state({records}).patients[0].last_contact_on,'2026-10-20');
  assert.equal(state({records}).patients[0].category_id,'interested','Last contact and interest do not prove a performed procedure');
});
test('renewed same-type maintenance reminder is suppressed without deleting its history or other follow-ups',()=>{
  const procedures=[procedure('botox',{id:'old',performed_on:'2025-01-01'}),procedure('botox',{id:'new',performed_on:'2026-10-01'})];
  const tasks=[pending('maintenance','2025-05-01',{id:'old-maintenance',kind:'procedure',procedure_id:'old'}),pending('D90','2025-04-01',{id:'old-followup',kind:'procedure',procedure_id:'old'})];
  const result=state({procedures,tasks});
  assert.equal(result.tasks.length,2);assert.equal(result.tasks.find(item=>item.id==='old-maintenance').can_message,false);
  assert.match(result.tasks.find(item=>item.id==='old-maintenance').suppression_reason,/renovada/);
  assert.equal(result.tasks.find(item=>item.id==='old-followup').status,'expired');assert.equal(result.tasks.find(item=>item.id==='old-followup').can_message,false);assert.equal(result.groups.overdue.length,0);
});
test('patient list remains A-Z and multiple procedure cadences stay linked to their own procedure',()=>{
  const result=state({people:[{id:'z',name:'Zélia'},{id:'a',name:'Ágata'}],records:[],procedures:[procedure('botox',{person_id:'z'}),procedure('filler',{person_id:'z'})],tasks:[pending('D1',today,{person_id:'z',procedure_id:'procedure-botox',kind:'procedure'}),pending('D1',today,{id:'filler-task',person_id:'z',procedure_id:'procedure-filler',kind:'procedure'})]});
  assert.deepEqual(result.patients.map(item=>item.name),['Ágata','Zélia']);assert.equal(result.tasks[0].procedure_name,'Botox');assert.equal(result.tasks[1].procedure_name,'Preenchimento');
});

test('personalized draft uses only registered name, procedure date and context',()=>{
  const patient={name:'Ana Silva',procedures:[procedure()],badges:[],interest:'Botox'},task={kind:'procedure',procedure_id:'procedure-botox',step_key:'D1',procedure_name:'Botox'};
  const draft=personalizeMessage(patient,task);assert(draft.text.includes('Ana'));assert(draft.body.includes('01/10/2026'));assert(draft.body.includes('Botox'));
  assert.equal(draft.automaticSending,false);assert.equal(draft.editable,true);assert(!draft.text.includes('319'));
  const empty=personalizeMessage({name:'Ana'},{kind:'manual'});assert(!empty.text.includes('Botox'));assert(!empty.body.includes('realizado'));
});
test('quote and previous interest select different factual message contexts',()=>{
  const patient={name:'Ana',interest:'bioestimulador',quotes:[{id:'quote',procedure_name:'Preenchimento',amount:2000}]};
  const quote=personalizeMessage(patient,{kind:'quote',quote_id:'quote'});assert(quote.body.includes('Preenchimento'));assert(quote.body.includes('orçamento'));
  const interested=personalizeMessage(patient,{kind:'interested'});assert(interested.body.includes('bioestimulador'));assert(!interested.body.includes('realizado'));
});
test('reactivation alternates respectful drafts rather than repeating the same message indefinitely',()=>{
  const patient={name:'Ana',procedures:[procedure()]};
  const first=personalizeMessage(patient,{kind:'reactivation',step_key:'reactivation_1'}),second=personalizeMessage(patient,{kind:'reactivation',step_key:'reactivation_2'});
  assert.notEqual(first.body,second.body);assert(first.body.includes('Botox'));assert(second.body.includes('Botox'));
  const repeated=personalizeMessage(patient,{kind:'reactivation',step_key:'reactivation_1'},{history:[{message:first.text}]});assert.notEqual(repeated.body,first.body);
});
test('reactivation prioritizes overdue maintenance over a newer procedure or an unrelated quote',()=>{
  const procedures=[procedure('botox',{performed_on:'2026-01-01',maintenance_on:'2026-05-01'}),procedure('filler',{performed_on:'2026-10-01'})],patient={name:'Ana',procedures,badges:[{id:'botox'}]};
  const draft=personalizeMessage(patient,{kind:'reactivation',step_key:'reactivation_1',procedure_id:'procedure-filler',procedure_name:'Preenchimento'},{today});
  assert(draft.body.includes('Botox'));assert(!draft.body.includes('Preenchimento'));assert(draft.body.includes('Clube do Botox'));
  assert(draft.context.includes('Manutenção vencida'));assert(draft.context.includes('01/10/2026'));assert(draft.context.includes('há 25 dias'));
  const another=personalizeMessage({...patient,badges:[{id:'botox'},{id:'skin'}],procedures:[...procedures,procedure('cleansing',{performed_on:'2026-10-10'})]},{kind:'reactivation',procedure_id:'procedure-cleansing',procedure_name:'Limpeza de pele'},{today});
  assert(another.body.includes('Clube do Botox'));assert(!another.body.includes('Clube da Pele'),'A recent unrelated skin procedure must not attach an incompatible club offer to the overdue Botox message');
  const empty=personalizeMessage({name:'Ana',interest:'Botox'},{kind:'reactivation'},{today});assert(!empty.context.includes('Última visita'));
  const copied=structuredClone(procedures);personalizeMessage(patient,{kind:'reactivation'},{today});assert.deepEqual(procedures,copied);
});
test('club benefits are considered without inventing a discount, entitlement or clinical promise',()=>{
  const draft=personalizeMessage({name:'Ana',interest:'Botox',badges:[{id:'botox'},{id:'vip'}]},{kind:'interested'});
  assert(draft.body.includes('acompanhamento no Clube do Botox'));assert(!/desconto|gratuit|garanti|exclusiv|benefício extra/i.test(draft.text));
});
test('lost and no-interest preferences control the message draft itself, not only the queue',()=>{
  assert.equal(personalizeMessage({lost:true,name:'Ana'},{kind:'procedure'}).text,'');
  assert.equal(personalizeMessage({contact_preference:'no_interest'},{kind:'reactivation'}).blocked,true);
  assert.equal(personalizeMessage({contact_preference:'no_interest'},{kind:'campaign',campaign_specific:true}).blocked,false);
});
test('building the full view does not mutate the input or invent historical message bodies',()=>{
  const input={people:[{id:'p',name:'Ana'}],records:[],profiles:[],procedures:[procedure()],cadences:[],tasks:[sent('D1','2026-10-02')]},copy=structuredClone(input);
  const result=buildRelationshipState(input,today);assert.deepEqual(input,copy);assert.equal(result.tasks[0].message,'');
});

const adoption='2026-10-27';
const adopted=(kind='procedure',extra={})=>cadence(kind,{payload:{schedule_skip_before_on:adoption},...extra});
test('Botox on August20 continues at actual D90 on November18, without restarting D1',()=>{
  const source=procedure('botox',{performed_on:'2026-08-20'}),copy=structuredClone(source),plan=procedurePlan(source,{skipBeforeOn:adoption});
  assert.deepEqual(plan.steps.map(s=>[s.step_key,s.scheduled_on]),[['D90','2026-11-18'],['maintenance','2026-12-20']]);
  assert.equal(procedurePlan(source,{scheduleAnchorOn:adoption}).steps[0].scheduled_on,'2026-08-21','Even a stale restart payload cannot move procedure dates');
  assert.deepEqual(source,copy);
});
test('fully elapsed automatic procedure steps and maintenance are omitted, with factual maintenance retained',()=>{
  const source=procedure('botox',{performed_on:'2025-08-20',maintenance_on:'2025-12-20'}),plan=procedurePlan(source,{skipBeforeOn:adoption});
  assert.equal(plan.maintenance_on,'2025-12-20');assert.deepEqual(plan.steps,[]);
  const result=state({procedures:[source],cadences:[adopted('procedure',{procedure_id:source.id})],tasks:procedurePlan(source).steps.map(s=>({...s,id:s.step_key,cadence_id:'cadence',person_id:'p',status:'pending'}))},adoption);
  assert.equal(result.counts.overdue,0);assert.equal(result.counts.tasks,0);assert.equal(result.counts.sent,0);
  assert(result.tasks.every(t=>t.adoption_skipped&&!t.can_message&&!t.can_send_now&&t.status==='expired'));
  assert.equal(result.patients[0].procedures[0].computed_maintenance_on,'2025-12-20');
});
test('an automatic stage due on adoption day is retained, and later it expires instead of accumulating',()=>{
  const p=procedure('botox',{performed_on:'2026-10-26'}),c=adopted('procedure',{procedure_id:p.id}),t=pending('D1','2026-10-27',{procedure_id:p.id});
  const initial=state({procedures:[p],cadences:[c],tasks:[t]},adoption,new Date('2026-10-27T15:00:00Z'));
  const later=state({procedures:[p],cadences:[c],tasks:[t]},'2026-10-28',new Date('2026-10-28T15:00:00Z'));
  assert.equal(initial.tasks[0].scheduled_on,'2026-10-27');assert.equal(initial.counts.today,1);
  assert.equal(later.tasks[0].scheduled_on,'2026-10-27');assert.equal(later.tasks[0].status,'expired');assert.equal(later.counts.overdue,0);
});
test('future procedures retain their own future dates',()=>{
  const plan=procedurePlan(procedure('botox',{performed_on:'2026-11-05'}),{skipBeforeOn:adoption});assert.equal(plan.steps[0].scheduled_on,'2026-11-06');
});
test('capillary relative protocol uses real procedure date and only explicit dates override adoption',()=>{
  const source=procedure('hair',{performed_on:'2026-08-20',manual_steps:[{days:7},{days:90},{step_key:'agreed',scheduled_on:'2026-10-21'}]}),plan=procedurePlan(source,{skipBeforeOn:adoption});
  assert.deepEqual(plan.steps.map(s=>[s.step_key,s.scheduled_on]),[['agreed','2026-10-21'],['D90','2026-11-18']]);
});
test('projector retains real sends, explicit dates, undated manual actions and resumptions',()=>{
  const c=adopted(),p=procedure('botox',{performed_on:'2026-08-20'}),fixed=[sent('D1','2026-08-21'),pending('D15','2026-10-20',{payload:{manual_schedule:true}}),pending('D30',null,{manual:true}),pending('manual_resume_agreed','2026-10-20')];
  for(const task of fixed)assert.deepEqual(scheduleRelationshipTask(task,c,{procedure:p}),task);
  assert.equal(scheduleRelationshipTask(pending('D1','2026-10-28'),c,{procedure:p}).scheduled_on,'2026-08-21');
  assert.equal(nextCadenceTask(c,{procedure:p,tasks:[fixed[1]],today:adoption}).step_key,'D90','explicit manual date in the past expires; cadence continues in the future');
});
test('explicit maintenance override remains exact even if before adoption',()=>{
  const p=procedure('botox',{performed_on:'2026-06-01',maintenance_on:'2026-10-20'}),plan=procedurePlan(p,{skipBeforeOn:adoption});assert.deepEqual(plan.steps.map(s=>s.step_key),['maintenance']);assert.equal(plan.steps[0].scheduled_on,'2026-10-20');
});
test('pending old stages never preempt future D90 or reappear after actual D90 send',()=>{
  const p=procedure('botox',{performed_on:'2026-08-20'}),c=adopted('procedure',{procedure_id:p.id}),tasks=procedurePlan(p).steps.map(s=>({...s,id:s.step_key,cadence_id:'cadence',status:'pending'}));
  assert.equal(nextCadenceTask(c,{procedure:p,tasks,today:adoption}).step_key,'D90');
  const after=tasks.map(t=>t.step_key==='D90'?{...t,status:'sent',sent_on:'2026-11-18'}:t);
  assert.equal(nextCadenceTask(c,{procedure:p,tasks:after,today:'2026-11-18'}).step_key,'maintenance');
});
test('multiple procedures independently align by their own factual dates',()=>{
  const b=procedure('botox',{performed_on:'2026-08-20'}),f=procedure('filler',{performed_on:'2026-10-25'}),cadences=[adopted('procedure',{id:'b',procedure_id:b.id}),adopted('procedure',{id:'f',procedure_id:f.id})];
  const result=state({procedures:[b,f],cadences},adoption,new Date('2026-10-27T15:00:00Z'));
  assert.deepEqual(result.tasks.map(t=>[t.procedure_id,t.step_key,t.scheduled_on]),[[b.id,'D90','2026-11-18'],[f.id,'D2','2026-10-27']]);assert.equal(result.counts.sent,0);
});
test('missing future task is derived with a distinct aligned ID in its existing cadence',()=>{
  const p=procedure('botox',{performed_on:'2026-08-20'}),c=adopted('procedure',{procedure_id:p.id}),old=pending('D1','2026-08-21',{procedure_id:p.id}),input={procedures:[p],cadences:[c],tasks:[old]},copy=structuredClone(input),result=state(input,adoption);
  const next=result.patients[0].next_task;assert.equal(next.step_key,'D90');assert.equal(next.id,'aligned:cadence:D90');assert.equal(next.virtual_type,'aligned');assert.equal(next.projected_from_task,old.id);assert.equal(next.cadence_id,c.id);assert.equal(result.counts.sent,0);assert.deepEqual(input,copy);
});
test('interested on October25 starts at remaining D3 on October28 without a fictional D0 or D1 send',()=>{
  const c=adopted('interested',{started_on:'2026-10-25',payload:{schedule_skip_before_on:adoption,schedule_origin_on:'2026-10-25'}}),first=nextCadenceTask(c,{today:adoption});
  assert.equal(first.step_key,'D3');assert.equal(first.scheduled_on,'2026-10-28');assert.equal(c.first_sent_on,undefined);
  const sentD3=sent('D3','2026-10-28'),updated={...c,first_sent_on:'2026-10-28',first_sent_at:'2026-10-28T18:00:00Z',last_sent_on:'2026-10-28'};
  const next=nextCadenceTask(updated,{tasks:[sentD3],today:'2026-10-28'});assert.equal(next.step_key,'D7');assert.equal(next.scheduled_on,'2026-11-01');assert.equal(next.scheduled_at,null,'A new first actual send must not reset the historical clock');
});
test('historical quote skips elapsed D1/D3/D7 and uses the next60day reactivation point',()=>{
  const quote={id:'q',presented_on:'2026-08-20'},c=adopted('quote',{quote_id:'q',started_on:'2026-08-20'}),old=pending('D1','2026-08-21'),next=nextCadenceTask(c,{quote,tasks:[old],today:adoption});
  assert.equal(next.step_key,'reactivation_1');assert.equal(next.scheduled_on,'2026-12-25');assert.equal(quote.presented_on,'2026-08-20');
});
test('new quote timestamp still observes a full24hours and never skips a post-adoption miss',()=>{
  const quote={id:'q',presented_on:'2026-10-27',presented_at:'2026-10-28T02:50:00Z'},c=adopted('quote',{started_on:'2026-10-27'}),next=nextCadenceTask(c,{quote,today:adoption});
  assert.equal(next.step_key,'D1');assert.equal(next.scheduled_on,'2026-10-28');assert.equal(next.scheduled_at,'2026-10-29T02:50:00.000Z');assert.equal(nextCadenceTask(c,{quote,today:'2026-11-05'}).step_key,'reactivation_1','post-adoption miss expires instead of accumulating');
});
test('historical reactivation advances the existing60day timeline and actual send restarts only that60day interval',()=>{
  const c=adopted('reactivation',{started_on:'2026-08-20',payload:{schedule_skip_before_on:adoption,schedule_origin_on:'2026-08-20'}}),first=nextCadenceTask(c,{tasks:[],today:adoption});
  assert.equal(first.step_key,'reactivation_1');assert.equal(first.scheduled_on,'2026-12-18');
  const actual=sent('reactivation_1','2026-12-19'),next=nextCadenceTask(c,{tasks:[actual],today:'2026-12-19'});assert.equal(next.step_key,'reactivation_2');assert.equal(next.scheduled_on,'2027-02-17');
});
test('lost, no_interest, paused and cancelled cadences do not get aligned replacement tasks',()=>{
  const p=procedure('botox',{performed_on:'2026-08-20'}),c=adopted('procedure',{procedure_id:p.id});
  for(const profile of [{person_id:'p',lost:true},{person_id:'p',contact_preference:'do_not_contact'}])assert.equal(state({procedures:[p],cadences:[c],profiles:[profile]},adoption).counts.tasks,0);
  for(const status of ['paused','cancelled','completed'])assert.equal(state({procedures:[p],cadences:[{...c,status}]},adoption).counts.tasks,0);
  assert.equal(nextCadenceTask(adopted('interested',{started_on:'2026-08-20'}),{profile:{contact_preference:'no_interest'},today:adoption}),null);
});

test('new real treatment expires an earlier inactive choice without rewriting history',()=>{
 const profile={category_override:'inactive',created_at:'2026-10-26T15:00:00Z',updated_at:'2026-11-06T22:30:00Z'},events=[{kind:'profile',created_at:'2026-10-26T15:00:00Z',payload:{request:{categoryOverride:'inactive'}}},{kind:'task:sent',created_at:'2026-11-06T22:30:00Z'}],procedures=[procedure('cleansing',{performed_on:'2026-11-06',created_at:'2026-11-06T21:00:00Z'})],before=structuredClone({profile,events,procedures});
 const result=classifyPatient({profile,events,procedures},'2026-11-06');assert.equal(result.id,'active');assert.equal(result.automatic,true);assert.equal(result.manual_override_superseded,true);assert.deepEqual({profile,events,procedures},before);
});
test('club profile edits and later sends do not renew a stale category selection',()=>{
 const profile={category_override:'inactive'},events=[{kind:'profile',created_at:'2026-10-26T15:00:00Z',payload:{request:{categoryOverride:'inactive'}}},{kind:'profile',created_at:'2026-11-06T23:00:00Z',payload:{request:{clubBotox:true},before:{category_override:'inactive'},after:{category_override:'inactive'}}}],procedures=[procedure('botox',{performed_on:'2026-11-06'})];
 assert.equal(classifyPatient({profile,events,procedures},'2026-11-06').id,'active');
 events.push({kind:'profile',created_at:'2026-11-07T15:00:00Z',payload:{request:{categoryOverride:'inactive'}}});assert.equal(classifyPatient({profile,events,procedures},'2026-11-07').automatic,false);
});
test('same-day visit supersedes a prior category but a later deliberate choice wins',()=>{
 const procedures=[procedure('botox',{performed_on:'2026-10-26',created_at:'2026-10-26T18:00:00Z'})],profile={category_override:'inactive'},selection=at=>[{kind:'profile',created_at:at,payload:{request:{categoryOverride:'inactive'}}}];
 assert.equal(classifyPatient({profile,procedures,events:selection('2026-10-26T15:00:00Z')},today).id,'active');assert.equal(classifyPatient({profile,procedures,events:selection('2026-10-26T19:00:00Z')},today).id,'inactive');
 const backfill=[procedure('botox',{performed_on:'2026-10-25',created_at:'2026-10-27T19:00:00Z'})];assert.equal(classifyPatient({profile,procedures:backfill,events:selection('2026-10-26T15:00:00Z')},today).id,'inactive');
});
test('only actual valid return releases old inactive interested or overdue choices, never no-contact',()=>{
 const base={created_at:'2026-10-01T15:00:00Z'},appointments=[{status:'completed',scheduled_on:'2026-10-20'}];
 for(const category_override of ['inactive','interested','overdue'])assert.equal(classifyPatient({profile:{...base,category_override},appointments},today).id,'active');
 for(const status of ['scheduled','cancelled','no_show'])assert.equal(classifyPatient({profile:{...base,category_override:'inactive'},appointments:[{status,scheduled_on:'2026-10-20'}]},today).id,'inactive');
 for(const status of ['cancelled','superseded'])assert.equal(classifyPatient({profile:{...base,category_override:'inactive'},procedures:[procedure('botox',{status})]},today).id,'inactive');
 for(const profile of [{...base,category_override:'lost'},{...base,category_override:'inactive',contact_preference:'do_not_contact'},{...base,category_override:'inactive',lost:true}])assert.equal(classifyPatient({profile,appointments},today).id,'lost');
});
test('new return still respects expired maintenance of another treatment',()=>{
 const profile={category_override:'inactive',created_at:'2026-09-01T15:00:00Z'},procedures=[procedure('botox'),procedure('filler',{performed_on:'2025-01-01',maintenance_on:'2026-01-01'})];
 const result=classifyPatient({profile,procedures},today);assert.equal(result.id,'overdue');assert.equal(result.automatic,true);assert.equal(result.manual_override_superseded,true);
});
test('state uses only exact patient category events',()=>{
 const result=state({profiles:[{person_id:'p',category_override:'inactive'}],procedures:[procedure('botox')],events:[{person_id:'p',kind:'profile',created_at:'2026-09-01T15:00:00Z',payload:{request:{categoryOverride:'inactive'}}},{person_id:'other-person',kind:'profile',created_at:'2026-10-25T15:00:00Z',payload:{request:{categoryOverride:'inactive'}}}]});assert.equal(result.patients[0].category_id,'active');assert.equal(result.patients[0].category_override,'inactive');
});

test('completed chart appointments and actual combo sessions update classification only for their patient',()=>{
 const profile={person_id:'p',category_override:'inactive',created_at:'2026-09-01T15:00:00Z'},entry={id:'visit',person_id:'p',kind:'appointment',created_at:'2026-10-01T15:00:00Z',data:{scheduledOn:'2026-10-20',status:'completed'}};
 assert.equal(state({profiles:[profile],chartActivities:[entry]}).patients[0].category_id,'active');
 for(const patch of [{archived:true},{person_id:'other'},{data:{scheduledOn:'2026-10-27',status:'completed'}},{data:{scheduledOn:'2026-10-20',status:'cancelled'}},{kind:'budget'}])assert.equal(state({profiles:[profile],chartActivities:[{...entry,...patch}]}).patients[0].category_id,'inactive');
 const combo={...entry,kind:'combo-session',data:{performedOn:'2026-10-20',status:'completed',items:[{procedureId:'procedure-hair'}]}},procedures=[procedure('hair',{performed_on:'2026-08-01'})];
 assert.equal(state({profiles:[profile],procedures,chartActivities:[combo]}).patients[0].category_id,'active');
 for(const patch of [{data:{...combo.data,status:'cancelled'}},{archived:true},{data:{...combo.data,performedOn:'2026-10-27'}},{data:{...combo.data,items:[{procedureId:'someone-else'}]}}])assert.equal(state({profiles:[profile],procedures,chartActivities:[{...combo,...patch}]}).patients[0].category_id,'inactive');
});
test('completing an existing appointment today is a real return; later note edits do not renew it',()=>{
 const entry={id:'visit',person_id:'p',kind:'appointment',created_at:'2026-10-01T15:00:00Z',data:{scheduledOn:today,status:'completed'}},selection=at=>({person_id:'p',kind:'profile',created_at:at,payload:{request:{categoryOverride:'inactive'}}}),completion={person_id:'p',kind:'chart:patient-chart-save',created_at:'2026-10-26T18:00:00Z',payload:{before:{data:{status:'scheduled'}},after:entry}},note={person_id:'p',kind:'chart:patient-chart-save',created_at:'2026-10-26T22:00:00Z',payload:{before:entry,after:entry}},profiles=[{person_id:'p',category_override:'inactive'}];
 assert.equal(state({profiles,chartActivities:[entry],events:[selection('2026-10-26T15:00:00Z'),completion,note]}).patients[0].category_id,'active');
 assert.equal(state({profiles,chartActivities:[entry],events:[selection('2026-10-26T19:00:00Z'),completion,note]}).patients[0].category_id,'inactive');
});

test('clinical Ativo is independent of a real opt-out while all messages stay blocked',()=>{
 const profile={category_override:'active',lost:true,contact_preference:'do_not_contact'}, events=[{kind:'profile',payload:{request:{categoryOverride:'active'}}}];
 assert.equal(classifyPatient({profile,events},'2026-12-02').id,'active');
 assert.equal(canMessagePatient(profile,{kind:'manual',campaign_specific:true}).allowed,false);
});

test('repeated unanswered outreach has a distinct lost reason and permits only deliberately planned special offers',()=>{
 const profile={special_offer_only:true,contact_preference:'no_interest'};
 const classification=classifyPatient({profile},'2026-12-02');assert.equal(classification.id,'lost');assert.match(classification.reason,/Sem resposta/);
 for(const kind of ['manual','reactivation','interested','procedure'])assert.equal(canMessagePatient(profile,{kind}).allowed,false);
 assert.equal(canMessagePatient(profile,{kind:'manual',campaign_specific:true}).allowed,true);
 assert.equal(canMessagePatient({...profile,lost:true},{kind:'manual',campaign_specific:true}).allowed,false);
});

// --- Nomes humanos das tarefas (09/12/2026): o que aparece na tela é
// procedimento + dias + o que fazer; a chave interna (step_key) não muda. ---

test('nome da tarefa: pós-procedimento carrega procedimento, dias e ação', () => {
  const proc = (step_key, procedure_name, extra = {}) => ({ kind: 'procedure', step_key, procedure_name, ...extra });
  assert.equal(relationshipTaskDisplayName(proc('D0', 'Botox')), 'Pós-botox · no dia — ver como está a recuperação');
  assert.equal(relationshipTaskDisplayName(proc('D1', 'Botox')), 'Pós-botox · 1 dia — ver como está a recuperação');
  assert.equal(relationshipTaskDisplayName(proc('D15', 'Botox')), 'Pós-botox · 15 dias — ver como ficou o resultado');
  assert.equal(relationshipTaskDisplayName(proc('D30', 'Botox')), 'Pós-botox · 30 dias — ver como ficou o resultado');
  assert.equal(relationshipTaskDisplayName(proc('D90', 'Botox')), 'Pós-botox · 90 dias — ver como ficou o resultado');
  assert.equal(relationshipTaskDisplayName(proc('D180', 'Preenchimento')), 'Pós-preenchimento · 180 dias — ver se está na hora de uma nova sessão');
  assert.equal(relationshipTaskDisplayName(proc('D1', 'Limpeza de pele')), 'Pós-limpeza de pele · 1 dia — ver como está a recuperação');
});

test('nome da tarefa: manutenção, retorno e aviso de vencimento têm nome próprio', () => {
  assert.equal(relationshipTaskDisplayName({ kind: 'procedure', step_key: 'maintenance', procedure_name: 'Botox' }), 'Manutenção · Botox — agendar nova sessão');
  assert.equal(relationshipTaskDisplayName({ kind: 'procedure', step_key: 'return', procedure_name: 'Botox', scheduled_on: '2026-10-31' }, { performed_on: '2026-10-01' }), 'Retorno de Botox · 30 dias — avaliar o resultado');
  assert.equal(relationshipTaskDisplayName({ kind: 'procedure', step_key: 'expired-warning', procedure_name: 'Botox' }), 'Botox venceu — avisar que está na hora de renovar');
});

test('nome da tarefa: orçamento, contato inicial e reativação sem código', () => {
  assert.equal(relationshipTaskDisplayName({ kind: 'quote', step_key: 'D1', procedure_name: 'Botox' }), 'Orçamento de Botox · 1 dia — ver se ela decidiu');
  assert.equal(relationshipTaskDisplayName({ kind: 'quote', step_key: 'D3' }), 'Orçamento · 3 dias — ver se ela decidiu');
  assert.equal(relationshipTaskDisplayName({ kind: 'interested', step_key: 'D0' }), 'Primeiro contato — falar com ela');
  assert.equal(relationshipTaskDisplayName({ kind: 'interested', step_key: 'D3' }), 'Contato inicial · 3 dias — retomar a conversa');
  assert.equal(relationshipTaskDisplayName({ kind: 'reactivation', step_key: 'reactivation_2' }), 'Reativação 2 — retomar o contato');
  assert.equal(relationshipTaskDisplayName({ kind: 'manual', step_key: 'manual', reason: 'Ligar para confirmar o horário.' }), 'Ligar para confirmar o horário.');
});

test('nome da tarefa: chave interna e motivo registrado não mudam', () => {
  const plan = procedurePlan(procedure('botox'));
  const d15 = plan.steps.find(item => item.step_key === 'D15');
  assert.equal(d15.step_key, 'D15');
  assert.equal(d15.reason, 'Acompanhamento de Botox · D15');
  assert.equal(relationshipTaskDisplayName({ ...d15, procedure_name: 'Botox' }), 'Pós-botox · 15 dias — ver como ficou o resultado');
});

test('nome da tarefa: a visão decorada traz display_name e o rascunho usa ele', () => {
  const p = procedure('botox', { performed_on: '2026-10-11' });
  const result = state({
    procedures: [p],
    cadences: [cadence('procedure', { procedure_id: p.id })],
    tasks: [pending('D15', '2026-10-26', { kind: 'procedure', procedure_id: p.id, procedure_name: 'Botox' })],
  });
  assert.equal(result.tasks[0].step_key, 'D15');
  assert.equal(result.tasks[0].display_name, 'Pós-botox · 15 dias — ver como ficou o resultado');
  assert.equal(result.tasks[0].draft.context, 'Pós-botox · 15 dias — ver como ficou o resultado');
  assert.equal(result.patients[0].next_task.display_name, 'Pós-botox · 15 dias — ver como ficou o resultado');
});

test('mensagem escrita na cadência prevalece sobre o texto gerado, com {nome}, {procedimento} e {data}',()=>{
  const patient={name:'Ana Silva',procedures:[{id:'procedure-botox',procedure_key:'botox',performed_on:'2026-10-01'}]};
  const task={kind:'procedure',step_key:'D15',procedure_id:'procedure-botox'};
  const custom={botox:{posDias:[15],avisoVencimentoDias:null,retornoDias:null,novaSessaoDias:null,passos:[{dias:15,finalidade:'assistencial',mensagem:'Como está o {procedimento} que fez em {data}?'}]}};
  const result=personalizeMessage(patient,task,{cadenceByKey:custom});
  assert.equal(result.body,'Como está o Botox que fez em 01/10/2026?');
  assert.equal(result.greeting,'Oi, Ana!');
  // Sem mensagem personalizada, o texto gerado continua valendo.
  const standard=personalizeMessage(patient,task,{cadenceByKey:{botox:{...custom.botox,passos:[{dias:15,finalidade:'assistencial',mensagem:null}]}}});
  assert.match(standard.body,/Botox/);
  assert.notEqual(standard.body,result.body);
});

test('catálogo expõe mensagem padrão e personalizada por etapa; nome humano segue a finalidade editada',()=>{
  const catalog=[{id:'c1',version:3,data:{procedureKey:'botox',name:'Botox',cadencia:{passos:[{dias:15,finalidade:'assistencial',mensagem:'Mensagem da Geane'}]}}}];
  const result=state({clinicCatalog:catalog,procedures:[procedure('botox')],tasks:[pending('D15','2026-10-16',{procedure_id:'procedure-botox',kind:'procedure'})]});
  const botox=result.procedure_catalog.find(item=>item.id==='botox');
  const d15=botox.step_purposes.find(step=>step.offset_days===15);
  assert.equal(d15.mensagem,'Mensagem da Geane');
  assert.equal(d15.custom,true);
  assert.equal(d15.purpose,'assistencial');
  assert.match(d15.mensagem_padrao,/Botox/);
  assert.equal(result.clinic_catalog[0].id,'c1');
  assert.equal(result.clinic_catalog[0].version,3);
  assert.equal(result.clinic_catalog[0].data.procedureKey,'botox');
  const task=result.tasks.find(item=>item.step_key==='D15');
  assert.equal(task.purpose.id,'assistencial');
  assert.equal(task.display_name,'Pós-botox · 15 dias — ver como está a recuperação');
  assert.equal(task.draft.body,'Mensagem da Geane');
});
