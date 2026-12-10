import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyPatientType,buildRelationshipState} from '../lib/relationship-engine.js';
import {RESPOND_OUTCOMES,RESPOND_OUTCOME_LABELS,planRespondOutcome} from '../lib/relationship-repository.js';

const today='2026-10-26';
const procedure=(extra={})=>({id:'procedure-botox',person_id:'p',procedure_key:'botox',performed_on:'2026-10-01',status:'active',amount:1000,...extra});
const state=(extra={},date=today)=>buildRelationshipState({people:[{id:'p',primary_record_id:'record'}],records:[{id:'record',person_id:'p',cells:['Em andamento','Ana Silva','31987654321','Prefere conversar à tarde','','Botox'],archived:false}],profiles:[],procedures:[],cadences:[],quotes:[],tasks:[],...extra},date,new Date('2026-10-26T15:00:00Z'));

test('procedimento realizado marca paciente; futuro ou cancelado continua lead',()=>{
 assert.equal(classifyPatientType({procedures:[procedure()]},today).id,'patient');
 assert.equal(classifyPatientType({procedures:[procedure({performed_on:'2026-11-01'})]},today).id,'lead');
 assert.equal(classifyPatientType({procedures:[procedure({status:'cancelled'})]},today).id,'lead');
 assert.equal(classifyPatientType({procedures:[procedure({status:'superseded'})]},today).id,'lead');
});

test('atendimento concluído marca paciente; só agendamento futuro continua lead',()=>{
 assert.equal(classifyPatientType({appointments:[{status:'completed',scheduled_on:'2026-10-20'}]},today).id,'patient');
 assert.equal(classifyPatientType({appointments:[{status:'attended',performed_on:'2026-10-20'}]},today).id,'patient');
 assert.equal(classifyPatientType({appointments:[{status:'scheduled',scheduled_on:'2026-11-01'}]},today).id,'lead');
 assert.equal(classifyPatientType({appointments:[]},today).id,'lead');
});

test('contrato registrado marca paciente mesmo sem atendimento realizado',()=>{
 assert.equal(classifyPatientType({contracts:[{id:'c1'}]},today).id,'patient');
 assert.match(classifyPatientType({contracts:[{id:'c1'}]},today).reason,/mesmo sem atendimento/);
});

test('buildRelationshipState marca patient_type e is_patient e conta pacientes e leads',()=>{
 const done=state({procedures:[procedure()]});
 assert.equal(done.patients[0].patient_type.id,'patient');
 assert.equal(done.patients[0].is_patient,true);
 assert.deepEqual(done.counts.patient_types,{patient:1,lead:0});
 const future=state({appointments:[{id:'a1',person_id:'p',scheduled_on:'2026-11-01',status:'scheduled'}]});
 assert.equal(future.patients[0].patient_type.id,'lead');
 assert.equal(future.patients[0].is_patient,false);
 assert.deepEqual(future.counts.patient_types,{patient:0,lead:1});
 const contracted=state({chartActivities:[{id:'c1',person_id:'p',kind:'contract',data:{title:'Combo',contractedOn:'2026-10-20',status:'active'}}]});
 assert.equal(contracted.patients[0].patient_type.id,'patient');
 assert.equal(contracted.patients[0].is_patient,true);
});

test('novos resultados de contato existem com rótulos em português',()=>{
 for(const outcome of ['no_response','satisfied','clinical_complaint'])assert(RESPOND_OUTCOMES.includes(outcome),outcome);
 assert.deepEqual(RESPOND_OUTCOME_LABELS,{
  scheduled:'Agendou',interested:'Continua interessado',wait:'Pediu para aguardar',no_interest:'Não tem interesse',do_not_contact:'Não quer mais contato',no_response:'Sem resposta',satisfied:'Está satisfeita',clinical_complaint:'Relatou queixa clínica'});
});

test('no pós-procedimento, agendar e encerrar a oferta são bloqueados',()=>{
 for(const outcome of ['scheduled','no_interest']){
  const plan=planRespondOutcome({kind:'procedure',outcome});
  assert.equal(plan.allowed,false,outcome);
  assert.match(plan.reason,/pós-procedimento/);
 }
});

test('no pós-procedimento, os novos resultados avançam o plano sem pausar a cadência',()=>{
 for(const outcome of ['no_response','satisfied','clinical_complaint']){
  const plan=planRespondOutcome({kind:'procedure',outcome});
  assert.deepEqual(plan,{allowed:true,resume:false,advancePlan:true});
 }
 const withDate=planRespondOutcome({kind:'procedure',outcome:'satisfied',date:'2026-11-05'});
 assert.equal(withDate.allowed,true);
 assert.equal(withDate.resume,false,'No pós-procedimento a data não retoma a etapa: o plano do procedimento continua.');
 assert.equal(withDate.advancePlan,true);
 const interested=planRespondOutcome({kind:'procedure',outcome:'interested'});
 assert.deepEqual(interested,{allowed:true,resume:false,advancePlan:true});
 const interestedWithDate=planRespondOutcome({kind:'procedure',outcome:'interested',date:'2026-11-05'});
 assert.deepEqual(interestedWithDate,{allowed:true,resume:true,advancePlan:false});
});

test('fora do pós-procedimento, a data retoma a etapa como nos resultados existentes',()=>{
 assert.deepEqual(planRespondOutcome({kind:'interested',outcome:'scheduled',date:'2026-11-05'}),{allowed:true,resume:true,advancePlan:false});
 assert.deepEqual(planRespondOutcome({kind:'interested',outcome:'no_response',date:'2026-11-05'}),{allowed:true,resume:true,advancePlan:false});
 assert.deepEqual(planRespondOutcome({kind:'interested',outcome:'no_response'}),{allowed:true,resume:false,advancePlan:false});
 assert.deepEqual(planRespondOutcome({kind:'interested',outcome:'bogus'}),{allowed:false,reason:'Escolha o resultado da resposta.'});
});
