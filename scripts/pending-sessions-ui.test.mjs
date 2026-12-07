import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildContractControl} from '../lib/contract-control.js';
import {buildPatientChartOverview} from '../lib/patient-chart-overview.js';

const source=await readFile('public/patient-chart-ui.js','utf8');
const id=number=>'10000000-0000-4000-8000-'+String(number).padStart(12,'0');
const entry=(kind,number,data)=>({id:id(number),kind,data,version:1});
const contract=(number,on,quantity,procedureId)=>entry('contract',number,{
 title:'Preenchimento',amount:1100,contractedOn:on,chartData:{},
 ...(procedureId?{procedureId}:{}),
 terms:{type:'package',items:[{id:'fill',name:'Preenchimento',quantity}],release:'immediate',paymentMethod:'Pix'},
});
const visit=(number,on)=>({id:id(number),performed_on:on,procedure_key:'filler',amount:0,status:'active',version:1});
async function setup(t,input){
 const dom=new JSDOM('<body><main id="chart"></main><div id="editor"></div></body>',{runScripts:'outside-only'});
 const {window}=dom,document=window.document;
 window.structuredClone=structuredClone;
 window.eval(source);
 const writes=[],view=document.querySelector('#chart');
 const esc=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
 const state=()=>{
  const options={entries:input.entries||[],procedures:input.procedures||[],installments:input.installments||[],today:'2026-11-18'};
  const contractControl=buildContractControl(options);
  return {...options,contractControl,patientOverview:buildPatientChartOverview({...options,contractControl})};
 };
 const chart=window.GeanePatientChartUI.install({
  esc,dialog:view,editor:document.querySelector('#editor'),today:()=> '2026-11-18',
  detail:()=>({patient:{id:id(999),profile_version:1},procedures:input.procedures||[],financial:{items:[]}}),
  field:(label,control)=>'<label>'+label+control+'</label>',fmt:value=>value||'',money:value=>'R$ '+value,icon:()=>'',canWrite:()=>true,
  data:()=>({procedure_catalog:[]}),api:async action=>action.startsWith('patient-chart')?state():{installments:[],revenue:[]},
  submit:(...args)=>writes.push(args),toast:()=>{},
 });
 await chart.load(id(999));
 const render=()=>{view.innerHTML=chart.careHistory();};
 render();t.after(()=>window.close());
 return {document,view,chart,writes,render,reload:async()=>{await chart.load(id(999));render();}};
}

test('pending sessions and collapsed history keep separate contracts with the same treatment name',async t=>{
 const input={entries:[contract(1,'2026-08-01',1,id(3)),contract(2,'2026-11-16',3,id(4))],procedures:[visit(3,'2026-08-10'),visit(4,'2026-11-17')]};
 const x=await setup(t,input),history=x.view.querySelector('[data-chart-session-history]');
 assert.equal(history.open,false);
 assert.equal(x.view.querySelectorAll('[data-pending-contract]').length,1);
 const pending=x.view.querySelector('[data-pending-contract="contract:'+id(2)+'"]');
 assert.match(pending.textContent,/Contratação em 2026-11-16/);
 assert.match(pending.textContent,/Contratadas3Realizadas1Pendentes2/);
 assert.equal(pending.querySelector('.chart-procedure'),null);
 assert.equal(pending.querySelector('.chart-session-item-counts'),null);
 const ongoing=history.querySelector('[data-history-contract="contract:'+id(2)+'"]');
 assert.equal(ongoing.querySelector('.chart-session-progress'),null);
 assert.match(ongoing.textContent,/2026-11-17/);
 assert.equal(x.view.querySelector('[data-pending-contract="contract:'+id(1)+'"]'),null);
 assert(history.querySelector('[data-history-contract="contract:'+id(1)+'"]'));
 assert.match(history.querySelector('[data-history-contract="contract:'+id(1)+'"]').textContent,/Concluída/);
 assert.match(history.textContent,/2026-08-01/);
 assert.equal(history.querySelectorAll('.chart-procedure').length,2);
 assert.equal(x.view.querySelectorAll('.chart-procedure').length,2);
 assert.equal(x.writes.length,0);
 history.open=true;x.render();assert.equal(x.view.querySelector('[data-chart-session-history]').open,true);
});

test('scheduled sessions remain pending and a completion moves the contract to history on reload',async t=>{
 const appointment=entry('appointment',2,{title:'Preenchimento',status:'scheduled',scheduledOn:'2026-11-18',contractSession:{targetType:'contract',targetId:id(1),itemId:'fill'}});
 const input={entries:[contract(1,'2026-11-16',1),appointment],procedures:[]},x=await setup(t,input);
 assert.equal(x.view.querySelectorAll('[data-pending-contract]').length,1);
 assert.match(x.view.querySelector('[data-pending-contract]').textContent,/1 sessão agendada/);
 assert.match(x.view.querySelector('.chart-session-progress').textContent,/Realizadas0Pendentes1/);
 appointment.data.status='completed';appointment.data.contractSession.performedOn='2026-11-18';
 await x.reload();
 assert.equal(x.view.querySelectorAll('[data-pending-contract]').length,0);
 assert.match(x.view.textContent,/Nenhuma sessão pendente/);
 assert.match(x.view.querySelector('[data-history-contract]').textContent,/Concluída/);
 assert.equal(x.view.querySelectorAll('[data-chart-appointment-record]').length,1);
 assert.equal(x.writes.length,0);
});

test('legacy combo sessions keep pending actions, completed records and cancelled history',async t=>{
 const groupId=id(10),procedure=visit(3,'2026-08-10');
 const input={procedures:[procedure],entries:[
  entry('procedure-detail',11,{procedureId:procedure.id,name:'Preenchimento',quantity:1,sessionCount:3,groupId,groupName:'Protocolo antigo'}),
  entry('combo-session',12,{groupId,sessionNumber:1,performedOn:'2026-08-10',status:'completed',items:[{procedureId:procedure.id,quantity:1,notes:'Evolução clínica preservada.'}]}),
  entry('combo-session',13,{groupId,sessionNumber:2,performedOn:'2026-09-10',status:'cancelled',items:[{procedureId:procedure.id,quantity:1}]}),
 ]};
 const x=await setup(t,input);
 assert.equal(x.view.querySelectorAll('[data-pending-contract]').length,1);
 const pending=x.view.querySelector('[data-pending-contract]');
 assert.equal(pending.querySelectorAll('.chart-session-record').length,0);
 assert.equal(pending.querySelectorAll('[data-chart-session]').length,2);
 assert.match(pending.textContent,/Contratadas3Realizadas1Pendentes2/);
 const history=x.view.querySelector('[data-chart-session-history]');
 assert.equal(history.querySelectorAll('[data-chart-session-record]').length,2);
 assert.match(history.textContent,/Evolução clínica preservada/);
 assert.equal(x.writes.length,0);
});
