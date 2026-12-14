import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
function setup(){
 const dom=new JSDOM('<body></body>',{runScripts:'outside-only'}),w=dom.window;
 w.eval(metricsScript);
 return {w,metrics:w.GeaneClinicMetrics,close:()=>dom.window.close()};
}
const catalog=[{id:'botox',label:'Botox'},{id:'peeling',label:'Peeling'},{id:'filler',label:'Preenchimento'}];
const patient=(id,fields)=>({id,name:'Paciente '+id,archived:false,intake:{origin:'',city:''},appointments:[],procedures:[],contracts:[],...fields});
const appointment=(on,status='attended',extra={})=>({id:'appt-'+on+'-'+status,scheduled_on:on,status,...extra});
const procedure=(on,key,amount=0,extra={})=>({id:'proc-'+on+'-'+key,performed_on:on,procedure_key:key,procedure_name:key,amount,status:'performed',...extra});
const commercial=(personId,sale,date='2026-11-01')=>({id:'sale-'+personId,source:'contract',personId,patient:'Paciente '+personId,date,title:'Contratação',quoted:sale,sale});

test('funil contato, consulta, primeira consulta, fechamento e retorno com dados ficticios',async t=>{
 const {metrics,close}=setup();t.after(close);
 const patients=[
  patient('a',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900),procedure('2026-11-02','peeling',300)]}),
  patient('b',{intake:{origin:'Indicação',city:'Viçosa'},appointments:[appointment('2026-11-08','scheduled')]}),
  patient('c',{intake:{origin:'WhatsApp',city:'São Miguel do Anta'}}),
  patient('d',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-20')]}),
  patient('e',{intake:{origin:'',city:'São Miguel do Anta'},appointments:[appointment('2026-09-12'),appointment('2026-10-30')],procedures:[procedure('2026-09-12','botox',500)]}),
  patient('f',{archived:true,intake:{origin:'Google',city:'Viçosa'},appointments:[appointment('2026-10-01')],procedures:[procedure('2026-10-01','botox',1000)]}),
 ];
 const rows=[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25'),commercial('e',500,'2026-09-15')];
 const result=plain(metrics.buildClinicMetrics({patients,commercialRows:rows,procedureCatalog:catalog,today:'2026-11-10'}));
 assert.equal(result.month,null);
 assert.deepEqual(result.months,['2026-11','2026-10','2026-09']);
 assert.deepEqual(result.stages.map(stage=>stage.count),[5,4,3,3,2]);
 assert.equal(result.stages[1].rate,4/5);
 assert.equal(result.stages[3].rate,1);
 assert.equal(result.stages[4].rate,2/3);
 assert.equal(result.totals.contacts,5);
 assert.equal(result.totals.attendedPatients,2);
 assert.deepEqual(result.topProcedures.map(row=>[row.label,row.count]),[['Botox',2],['Peeling',1]]);
 assert.deepEqual(result.topSpenders.map(row=>[row.name,row.total,row.purchases]),[['Paciente a',1200,1],['Paciente d',1200,1],['Paciente e',500,1]]);
 assert.deepEqual(result.origins.map(row=>[row.origin,row.count]),[['Instagram',2],['Indicação',1],['Não informada',1],['WhatsApp',1]]);
 assert.deepEqual(result.cities.map(row=>[row.city,row.count]),[['Viçosa',3],['São Miguel do Anta',2]]);
});

test('sessoes de combo nao contam como consulta e cancelados nao viram consulta',async t=>{
 const {metrics,close}=setup();t.after(close);
 const patients=[
  patient('a',{appointments:[appointment('2026-10-05','scheduled',{source:'combo-session'})]}),
  patient('b',{appointments:[appointment('2026-10-05','cancelled')]}),
  patient('c',{appointments:[appointment('2026-10-05','no_show')]}),
 ];
 const result=plain(metrics.buildClinicMetrics({patients,commercialRows:[],procedureCatalog:catalog}));
 assert.deepEqual(result.stages.map(stage=>stage.count),[3,0,0,0,0]);
});

test('fechamento sem financeiro usa procedimento pago ou contrato',async t=>{
 const {metrics,close}=setup();t.after(close);
 const patients=[
  patient('a',{appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',800)]}),
  patient('b',{appointments:[appointment('2026-10-05')],contracts:[{id:'ct-b',data:{status:'active'}}]}),
  patient('c',{appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','peeling',0)]}),
 ];
 const result=plain(metrics.buildClinicMetrics({patients,commercialRows:null,procedureCatalog:catalog}));
 assert.deepEqual(result.stages.map(stage=>stage.count),[3,3,3,2,0]);
 assert.equal(result.topSpenders.length,0);
});

test('retorno exige segundo atendimento depois do primeiro evento',async t=>{
 const {metrics,close}=setup();t.after(close);
 const sameDay=patient('a',{appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900)]});
 const later=patient('b',{appointments:[appointment('2026-10-05')],procedures:[procedure('2026-11-05','botox',900)]});
 const result=plain(metrics.buildClinicMetrics({patients:[sameDay,later],commercialRows:[commercial('a',900),commercial('b',900)],procedureCatalog:catalog}));
 assert.deepEqual(result.stages.map(stage=>stage.count),[2,2,2,2,1]);
});

test('revisao do mes usa a coorte das primeiras consultas e compara com o mes anterior',async t=>{
 const {metrics,close}=setup();t.after(close);
 const patients=[
  patient('a',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900),procedure('2026-11-02','peeling',300)]}),
  patient('d',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-20')]}),
  patient('e',{intake:{origin:'',city:'São Miguel do Anta'},appointments:[appointment('2026-09-12'),appointment('2026-10-30')],procedures:[procedure('2026-09-12','botox',500)]}),
 ];
 const rows=[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25'),commercial('e',500,'2026-09-15')];
 const result=plain(metrics.buildClinicMetrics({patients,commercialRows:rows,procedureCatalog:catalog,month:'2026-10',today:'2026-11-10'}));
 assert.equal(result.month.key,'2026-10');
 assert.equal(result.month.label,'outubro de 2026');
 assert.equal(result.month.firstConsultations,2);
 assert.equal(result.month.closed,2);
 assert.equal(result.month.returned,1);
 assert.equal(result.month.attendedInMonth,3);
 assert.equal(result.month.proceduresInMonth,1);
 assert.equal(result.month.salesInMonth,1200);
 assert.equal(result.month.previous.key,'2026-09');
 assert.equal(result.month.previous.firstConsultations,1);
 assert.equal(result.month.previous.closed,1);
 assert.equal(result.month.previous.returned,1);
 assert.equal(result.month.previous.attendedInMonth,1);
 assert.equal(result.month.previous.proceduresInMonth,1);
 assert.equal(result.month.previous.salesInMonth,500);
 assert.deepEqual(result.topProcedures.map(row=>[row.label,row.count]),[['Botox',1]]);
 assert.deepEqual(result.topSpenders.map(row=>[row.name,row.total]),[['Paciente d',1200]]);
 // Origens/cidades do mês: pacientes com movimento no mês — a 'e'
 // entra porque voltou em 30/10, mesmo com primeira consulta em setembro.
 assert.deepEqual(result.origins,[{origin:'Instagram',count:2,members:[{personId:'a',name:'Paciente a'},{personId:'d',name:'Paciente d'}]},{origin:'Não informada',count:1,members:[{personId:'e',name:'Paciente e'}]}]);
 assert.deepEqual(result.cities,[{city:'Viçosa',count:2,members:[{personId:'a',name:'Paciente a'},{personId:'d',name:'Paciente d'}]},{city:'São Miguel do Anta',count:1,members:[{personId:'e',name:'Paciente e'}]}]);
});

test('procedimento realizado sem agendamento conta como consulta e primeira consulta',async t=>{
 const {metrics,close}=setup();t.after(close);
 const patients=[patient('a',{appointments:[],procedures:[procedure('2026-10-05','botox',900)]})];
 const result=plain(metrics.buildClinicMetrics({patients,commercialRows:[commercial('a',900,'2026-10-05')],procedureCatalog:catalog}));
 assert.deepEqual(result.stages.map(stage=>stage.count),[1,1,1,1,0]);
});
