import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PROCEDURE_CATALOG,procedurePlan,relationshipPurposeFor,relationshipPurposeLabel,contactSituationFor,patientTags,weekGridCategoryFor,buildWeekGrid,MESSAGE_TEMPLATE_CATEGORIES,MESSAGE_TEMPLATES,fillMessageTemplate,buildRelationshipState} from '../lib/relationship-engine.js';
import {CRM_STAGES} from '../lib/crm-stages.js';
import {clubRenewal,annualClubSummary,GLOW_365_STATUS,CLUB_RENEWAL_WINDOW_DAYS} from '../lib/botox-club.js';
import {validateProcedurePlanning,PLAN_STEP_STATUS_IDS} from '../lib/patient-chart-planning.js';
import {buildContractControl} from '../lib/contract-control.js';

const today='2026-12-08';
const procedure=(key='botox',extra={})=>({id:'procedure-'+key,person_id:'p',procedure_key:key,performed_on:'2026-12-01',status:'active',amount:1000,...extra});

test('Lote 2 (5): preenchimento e bioestimulador incluem o contato D365 explícito',()=>{
  assert.deepEqual(PROCEDURE_CATALOG.find(item=>item.id==='filler').days,[1,2,3,20,60,180,270,365]);
  assert.deepEqual(PROCEDURE_CATALOG.find(item=>item.id==='biostimulator').days,[1,3,7,90,180,270,365]);
  assert.equal(procedurePlan(procedure('filler',{performed_on:'2026-10-01'})).steps.find(step=>step.step_key==='D365').scheduled_on,'2027-10-01');
  assert.equal(procedurePlan(procedure('biostimulator',{performed_on:'2026-10-01'})).steps.find(step=>step.step_key==='D365').scheduled_on,'2027-10-01');
});

test('Lote 2 (5): cada contato da régua tem finalidade assistencial, acompanhamento ou manutenção',()=>{
  assert.equal(relationshipPurposeFor({kind:'procedure',offset:1}),'assistencial');
  assert.equal(relationshipPurposeFor({kind:'procedure',offset:7}),'assistencial');
  assert.equal(relationshipPurposeFor({kind:'procedure',offset:30}),'acompanhamento');
  assert.equal(relationshipPurposeFor({kind:'procedure',offset:90}),'acompanhamento');
  assert.equal(relationshipPurposeFor({kind:'procedure',offset:365}),'manutencao');
  assert.equal(relationshipPurposeFor({kind:'procedure',stepKey:'maintenance'}),'manutencao');
  assert.equal(relationshipPurposeFor({kind:'quote'}),'comercial');
  assert.equal(relationshipPurposeFor({kind:'interested'}),'comercial');
  assert.equal(relationshipPurposeFor({kind:'reactivation'}),'relacionamento');
  assert.equal(relationshipPurposeFor({kind:'manual'}),'relacionamento');
  assert.equal(relationshipPurposeLabel('manutencao'),'Manutenção');
  const plan=procedurePlan(procedure('filler'));
  assert.equal(plan.steps.find(step=>step.step_key==='D1').purpose,'assistencial');
  assert.equal(plan.steps.find(step=>step.step_key==='D60').purpose,'acompanhamento');
  assert.equal(plan.steps.find(step=>step.step_key==='D365').purpose,'manutencao');
  assert.equal(plan.steps.find(step=>step.step_key==='maintenance').purpose,'manutencao');
});

test('Lote 2 (4): situação do contato é independente da fase do CRM',()=>{
  const pending=(scheduled_on,extra={})=>({id:'t',person_id:'p',step_key:'D1',status:'pending',scheduled_on,...extra});
  assert.equal(contactSituationFor({tasks:[pending('2026-12-08')],today}),'action_needed');
  assert.equal(contactSituationFor({tasks:[pending('2026-12-01')],today}),'scheduled','tarefa vencida expira e não pede ação (regra de 13/12/2026)');
  assert.equal(contactSituationFor({tasks:[{id:'t',status:'sent',sent_on:'2026-12-07'}],today}),'awaiting_response');
  assert.equal(contactSituationFor({tasks:[{id:'t',status:'sent',sent_on:'2026-12-07',response:'interested',response_on:'2026-12-07'}],today}),'none');
  assert.equal(contactSituationFor({tasks:[pending('2026-12-20')],today}),'scheduled');
  assert.equal(contactSituationFor({tasks:[],today}),'none');
});

test('Lote 2 (4): etiquetas deriváveis coexistem sem substituir a fase',()=>{
  assert.deepEqual(patientTags({badges:[{id:'vip'},{id:'botox'},{id:'skin'}]}).map(tag=>tag.id),['vip','botox','skin']);
  assert.deepEqual(patientTags({procedures:[{procedure_key:'hair'}]}).map(tag=>tag.id),['hair']);
  assert.deepEqual(patientTags({interest:'quer capilar'}).map(tag=>tag.id),['hair']);
  assert.deepEqual(patientTags({category_id:'inactive'}).map(tag=>tag.id),['inactive']);
  assert.deepEqual(patientTags({contact_preference:'do_not_contact'}).map(tag=>tag.id),['do_not_contact']);
  assert.deepEqual(patientTags({}),[]);
});

test('Lote 2 (4): as 8 fases do kanban são mantidas — sem as 6 colunas do documento',()=>{
  assert.equal(CRM_STAGES.length,8);
  assert.deepEqual(CRM_STAGES.map(stage=>stage.id),['new','conversation','negotiation','scheduled','active','expired','unresponsive','lost']);
});

test('Lote 2 (2): cada tarefa cai em uma única categoria da grade semanal',()=>{
  const member={club_botox:true};
  assert.equal(weekGridCategoryFor({kind:'procedure',step_key:'D1'},{}),'post_procedure');
  assert.equal(weekGridCategoryFor({kind:'procedure',step_key:'D30'},{}),'follow_up');
  assert.equal(weekGridCategoryFor({kind:'procedure',step_key:'maintenance'},{}),'maintenance');
  assert.equal(weekGridCategoryFor({kind:'procedure',step_key:'D90',offer_key:'botox'},member),'clubs');
  assert.equal(weekGridCategoryFor({kind:'procedure',step_key:'D1',offer_key:'botox'},member),'post_procedure');
  assert.equal(weekGridCategoryFor({kind:'quote',step_key:'D1'},{}),'commercial');
  assert.equal(weekGridCategoryFor({kind:'interested',step_key:'D0'},{}),'commercial');
  assert.equal(weekGridCategoryFor({kind:'reactivation',step_key:'reactivation_1'},{}),'reactivation');
  assert.equal(weekGridCategoryFor({kind:'manual',step_key:'manual'},{}),'follow_up');
});

test('Lote 2 (2): a grade usa a categoria da tarefa decorada (manual comercial vai para acompanhamento, nao para comercial)',()=>{
  const grid=buildWeekGrid([
    {id:'m1',person_id:'p',kind:'manual',step_key:'manual',scheduled_on:'2026-12-08',status:'pending',commercial:true,week_category:'follow_up'},
  ],new Map([['p',{}]]),'2026-12-08');
  assert.equal(grid.rows.find(row=>row.id==='follow_up').counts[1],1);
  assert.equal(grid.rows.find(row=>row.id==='commercial').total,0);
  assert.deepEqual(grid.rows.find(row=>row.id==='follow_up').cells[1].task_ids,['m1']);
});

test('Lote 2 (2): a grade conta por categoria e dia, com os ids para abrir a lista',()=>{
  const tasks=[
    {id:'a',person_id:'p',kind:'procedure',step_key:'D1',status:'pending',scheduled_on:'2026-12-07'},
    {id:'b',person_id:'p',kind:'procedure',step_key:'D90',offer_key:'botox',status:'pending',scheduled_on:'2026-12-08'},
    {id:'c',person_id:'p',kind:'quote',step_key:'D1',status:'pending',scheduled_on:'2026-12-09'},
    {id:'d',person_id:'p',kind:'reactivation',step_key:'reactivation_1',status:'pending',scheduled_on:'2026-12-10'},
    {id:'e',person_id:'p',kind:'procedure',step_key:'maintenance',status:'pending',scheduled_on:'2026-12-11'},
    {id:'f',person_id:'p',kind:'procedure',step_key:'D30',status:'pending',scheduled_on:'2026-12-07'},
    {id:'g',person_id:'p',kind:'procedure',step_key:'D1',status:'sent',sent_on:'2026-12-07',scheduled_on:'2026-12-07'},
    {id:'h',person_id:'p',kind:'procedure',step_key:'D1',status:'pending',scheduled_on:'2026-12-12'},
  ];
  const grid=buildWeekGrid(tasks,new Map([['p',{club_botox:true}]]),today);
  assert.equal(grid.week_start,'2026-12-07');
  assert.equal(grid.week_end,'2026-12-11');
  assert.deepEqual(grid.days.map(day=>day.date),['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11']);
  assert.deepEqual(grid.totals,[2,1,1,1,1]);
  assert.equal(grid.total,6);
  const byId=id=>grid.rows.find(row=>row.id===id);
  assert.deepEqual(byId('post_procedure').counts,[1,0,0,0,0]);
  assert.deepEqual(byId('follow_up').counts,[1,0,0,0,0]);
  assert.deepEqual(byId('clubs').counts,[0,1,0,0,0]);
  assert.deepEqual(byId('clubs').cells[1].task_ids,['b']);
  assert.deepEqual(byId('commercial').counts,[0,0,1,0,0]);
  assert.deepEqual(byId('reactivation').counts,[0,0,0,1,0]);
  assert.deepEqual(byId('maintenance').counts,[0,0,0,0,1]);
});

test('Lote 2 (1): biblioteca de mensagens por categoria, com preenchimento dos dados da tarefa',()=>{
  assert.deepEqual(MESSAGE_TEMPLATE_CATEGORIES.map(item=>item.id),['first_contact','objections','commercial','post_procedure','maintenance','relationship','clubs']);
  for(const template of MESSAGE_TEMPLATES){
    assert.ok(MESSAGE_TEMPLATE_CATEGORIES.some(item=>item.id===template.category),template.id);
    assert.match(template.text,/\{nome\}/,template.id);
    assert.doesNotMatch(fillMessageTemplate(template.text,{name:'Ana',procedure:'Botox',date:'08/12/2026'}),/\{(nome|procedimento|data)\}/,template.id);
  }
  assert.equal(fillMessageTemplate('Oi, {nome}! Como está o {procedimento}? Te vejo em {data}.',{name:'Ana',procedure:'Botox',date:'08/12/2026'}),'Oi, Ana! Como está o Botox? Te vejo em 08/12/2026.');
  assert.equal(fillMessageTemplate('Oi, {nome}! Tudo bem?',{}),'Oi! Tudo bem?');
});

test('Lote 2 (2, 4 e 5): o estado expõe grade, modelos, situação, etiquetas e finalidade',()=>{
  const result=buildRelationshipState({
    people:[{id:'p',primary_record_id:'record'}],
    records:[{id:'record',person_id:'p',cells:['Em andamento','Ana Silva','31987654321','','','Botox'],archived:false}],
    profiles:[{person_id:'p',club_botox:true}],
    procedures:[procedure('botox',{performed_on:'2026-12-07'})],
    cadences:[{id:'cad',person_id:'p',kind:'procedure',procedure_id:'procedure-botox',status:'active',started_on:'2026-12-07',payload:{}}],
    tasks:[{id:'task-d1',cadence_id:'cad',person_id:'p',procedure_id:'procedure-botox',kind:'procedure',step_key:'D1',status:'pending',scheduled_on:'2026-12-08',version:0}],
    quotes:[],events:[],appointments:[],chartActivities:[],installments:[],clinicCatalog:[],
  },today,new Date('2026-12-08T15:00:00Z'));
  const patient=result.patients[0];
  assert.equal(patient.contact_status.id,'action_needed');
  assert.deepEqual(patient.tags.map(tag=>tag.id),['botox']);
  const task=result.tasks.find(row=>row.id==='task-d1');
  assert.equal(task.purpose.id,'assistencial');
  assert.equal(task.week_category,'post_procedure');
  assert.equal(result.week_grid.rows.find(row=>row.id==='post_procedure').counts[1],1);
  assert.equal(result.message_templates.categories.length,7);
  assert.ok(result.message_templates.templates.length>=14);
  assert.equal(result.procedure_catalog.find(item=>item.id==='filler').step_purposes.find(step=>step.offset_days===365).purpose,'manutencao');
});

test('Lote 3 (6): renovação do clube e resumo anual unificado',()=>{
  assert.equal(CLUB_RENEWAL_WINDOW_DAYS,45);
  assert.equal(GLOW_365_STATUS,'confirmed');
  assert.deepEqual(clubRenewal({endOn:'2027-01-10'},today),{status:'renewal_soon',daysLeft:33,label:'Renovação pendente · 33 dias restantes'});
  assert.equal(clubRenewal({endOn:'2026-12-08'},today).status,'renewal_soon');
  assert.equal(clubRenewal({endOn:'2026-12-08'},today).daysLeft,0);
  assert.deepEqual(clubRenewal({endOn:'2026-12-01'},today).status,'expired');
  assert.equal(clubRenewal({endOn:'2027-06-01'},today).status,'active');
  assert.equal(clubRenewal({},today).status,'unknown');
  const summary=annualClubSummary({club:'skin',title:'Clube Pele em Dia',startOn:'2026-01-10',endOn:'2027-01-10',total:3240,paid:270,balance:2970,paidInstallments:1,count:12,used:1,available:11},today);
  assert.equal(summary.name,'Clube Pele em Dia');
  assert.equal(summary.sessionsTotal,12);
  assert.equal(summary.sessionsUsed,1);
  assert.equal(summary.renewal.status,'renewal_soon');
  assert.equal(annualClubSummary({}),null);
});

test('Lote 3 (6): o controle de contrato carrega a renovação do clube',()=>{
  const id=randomUUID();
  const control=buildContractControl({
    entries:[{id,kind:'contract',version:1,archived:false,data:{title:'Clube Pele em Dia',status:'active',contractedOn:'2026-01-10',amount:3240,chartData:{protocol:{type:'annual-club',clubKind:'skin',startOn:'2026-01-10',endOn:'2027-01-10'}}}}],
    installments:[],revenue:[],procedures:[],today,
  });
  assert.equal(control.contracts.length,1);
  assert.equal(control.contracts[0].club,'skin');
  assert.equal(control.contracts[0].renewal.status,'renewal_soon');
  assert.equal(control.contracts[0].renewal.daysLeft,33);
});

test('Lote 3 (7): etapas Aguardando decisão e Futuro, com follow-up vinculado',()=>{
  assert.ok(PLAN_STEP_STATUS_IDS.includes('awaiting-decision'));
  assert.ok(PLAN_STEP_STATUS_IDS.includes('future'));
  const simple=validateProcedurePlanning({title:'Plano da avaliação',status:'awaiting-decision',followUpOn:'2026-12-15',followUpNote:'Ligar para decidir',items:[{id:randomUUID(),name:'Botox',status:'future',quantity:1}]});
  assert.equal(simple.status,'awaiting-decision');
  assert.equal(simple.followUpOn,'2026-12-15');
  assert.equal(simple.followUpNote,'Ligar para decidir');
  assert.equal(simple.items[0].status,'future');
  const plan=validateProcedurePlanning({title:'Plano completo',mode:'procedure-plan',downPayment:0,installments:1,paymentMethod:'Pix',items:[{id:randomUUID(),name:'Botox',procedureKey:'botox',quantity:1,unitPrice:1000,status:'awaiting-decision',followUpOn:'2026-12-20',followUpNote:'Decidir o mento'}]});
  assert.equal(plan.items[0].status,'awaiting-decision');
  assert.equal(plan.items[0].followUpOn,'2026-12-20');
  assert.equal(plan.items[0].followUpNote,'Decidir o mento');
  assert.throws(()=>validateProcedurePlanning({title:'Plano',status:'awaiting-decision',followUpOn:'2026-13-40',items:[]}),/follow-up/);
  assert.throws(()=>validateProcedurePlanning({title:'Plano',status:'bogus',items:[]}),/situação do planejamento/);
  assert.throws(()=>validateProcedurePlanning({title:'Plano',mode:'procedure-plan',downPayment:0,installments:1,paymentMethod:'Pix',items:[{id:randomUUID(),name:'Botox',procedureKey:'botox',quantity:1,unitPrice:1000,status:'bogus'}]}),/procedimentos/);
});
