import assert from 'node:assert/strict';
import test from 'node:test';
import {classifyPatientType,buildRelationshipState} from '../lib/relationship-engine.js';
import {planConfirmedPatients,planMigrationDocuments,migrationUuid,normalizeMigrationPhone} from '../lib/migration-batch.js';
import {validateChartData} from '../lib/patient-chart.js';

const patient=(extra={})=>({id:'p1',name:'Ana Silva',phone:'31987654321',
  is_patient:false,patient_type:{id:'lead'},created_at:'2026-11-01T10:00:00-03:00',...extra});

test('paciente confirmada (Agenda HOF) não aparece como Lead',()=>{
  const type=classifyPatientType({confirmedPatient:true,confirmedPatientSource:'agenda-hof'},'2026-12-17');
  assert.equal(type.id,'patient');
  assert.match(type.reason,/Agenda HOF/);
  const state=buildRelationshipState({
    people:[{id:'p1',primary_record_id:'r1'}],
    records:[{id:'r1',person_id:'p1',cells:['','Ana Silva','31987654321','','',''],archived:false}],
    identityEntries:[{id:'i1',person_id:'p1',kind:'identity',archived:false,
      data:{birthDate:'1990-01-01',confirmedPatient:true,confirmedPatientSource:'agenda-hof'}}],
  },'2026-12-17',new Date('2026-12-17T15:00:00Z'));
  assert.equal(state.patients[0].patient_type.id,'patient');
  assert.equal(state.patients[0].is_patient,true);
  assert.equal(state.patients[0].confirmed_patient,true);
  assert.equal(state.patients[0].birth_date,'1990-01-01');
});

test('identidade preserva paciente confirmada e limpa ao voltar para automático',()=>{
  const saved=validateChartData('identity',{cpf:'',status:'active',birthDate:null,
    confirmedPatient:true,confirmedPatientSource:'agenda-hof',confirmedPatientOn:'2026-12-17'},{today:'2026-12-17'});
  assert.equal(saved.confirmedPatient,true);
  assert.equal(saved.confirmedPatientSource,'agenda-hof');
  const automatic=validateChartData('identity',{...saved,confirmedPatient:false},{today:'2026-12-17'});
  assert.equal(automatic.confirmedPatient,undefined);
});

test('lote das 62: só ficha antiga ainda Lead vira paciente; criada na importação fica Lead',()=>{
  const patients=[
    patient(),
    patient({id:'p2',name:'Bia Nova',phone:'31911112222',created_at:'2026-12-15T18:00:00-03:00'}),
    patient({id:'p3',name:'Cida Paciente',phone:'31933334444',is_patient:true,patient_type:{id:'patient'}}),
    patient({id:'p4',name:'Duda Telefone',phone:'31955556666'}),
  ];
  const plan=planConfirmedPatients({patients,sourcePatients:[
    {name:'Ana Silva',phone:'31987654321'},
    {name:'Bia Nova',phone:'31911112222'},
    {name:'Cida Paciente',phone:'31933334444'},
    {name:'Nome Trocado',phone:'3155556666'}, // sem o 9: casa pelo telefone
    {name:'Sem Ficha',phone:'31999990000'},
  ]});
  assert.deepEqual(plan.eligible.map(row=>row.name),['Ana Silva','Duda Telefone']);
  assert.equal(plan.createdInImport.length,1);
  assert.equal(plan.alreadyPatient.length,1);
  assert.equal(plan.exceptions.length,1);
  assert.equal(normalizeMigrationPhone('+55 (31) 98765-4321'),'31987654321');
});

test('nome e telefone em fichas diferentes viram exceção, sem chute',()=>{
  const plan=planConfirmedPatients({patients:[patient(),
    patient({id:'p2',name:'Outra Pessoa',phone:'31911112222'})],
    sourcePatients:[{name:'Ana Silva',phone:'31911112222'}]});
  assert.equal(plan.eligible.length,0);
  assert.match(plan.exceptions[0].reason,/fichas diferentes/);
});

test('documentos do manifesto casam pelo nome exato; ambíguo/sem ficha é exceção',()=>{
  const patients=[patient(),patient({id:'p2',name:'Ana Silva',phone:'31900001111'})];
  const plan=planMigrationDocuments({patients,items:[
    {_paciente:'Ana Silva',title:'Anamnese — Agenda HOF'},
    {_paciente:'Ninguém',title:'Termo — Clinicorp'},
    {personId:'p2',_paciente:'Ana Silva',title:'Termo — Clinicorp'},
  ]});
  assert.equal(plan.matched.length,1);
  assert.equal(plan.matched[0].personId,'p2');
  assert.equal(plan.exceptions.length,2);
});

test('uuid do lote é determinístico (repetir não duplica)',()=>{
  assert.equal(migrationUuid('x'),migrationUuid('x'));
  assert.notEqual(migrationUuid('x'),migrationUuid('y'));
  assert.match(migrationUuid('x'),/^[a-f\d]{8}-[a-f\d]{4}-5[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/);
});
