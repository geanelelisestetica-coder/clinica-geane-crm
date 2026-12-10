import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildContractControl} from '../lib/contract-control.js';
import {buildPatientChartOverview} from '../lib/patient-chart-overview.js';

const receiptScript=await readFile('public/receipt-ui.js','utf8');
const financialScript=await readFile('public/patient-chart-financial.js','utf8');
const chartScript=await readFile('public/patient-chart-ui.js','utf8');
const today='2026-12-10';
const agreementId='agreement-bio';
const agreement=({procedureId}={})=>({id:agreementId,kind:'contract',version:1,person_id:'p1',data:{title:'Bioestimulador',amount:2400,contractedOn:'2026-12-09',status:'active',chartData:{sessionCount:1},...(procedureId?{procedureId}:{}),terms:{type:'package',items:[{id:'primary',name:'Bioestimulador',quantity:1}],release:'full-payment',paymentMethod:'Pix'}}});
const receipt=(paid)=>({id:'receipt-pix',kind:'revenue',version:1,data:{chartContractId:agreementId,date:'2026-12-09',paymentMethod:'Pix',gross:2400,net:2400,status:paid?'Recebido':'A receber',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:paid?{1:'2026-12-09'}:{}}}});
const appointmentEntry={id:'appt-bio',kind:'appointment',version:1,person_id:'p1',data:{title:'Bioestimulador',scheduledOn:'2027-04-15',scheduledTime:'10:00',status:'scheduled',contractId:agreementId}};
const identityEntry={id:'identity-1',kind:'identity',version:1,person_id:'p1',data:{cpf:'',status:'active',intake:{origin:'Instagram',city:'Viçosa',contactChannel:'WhatsApp'}}};
const visit={id:'visit-bio',performed_on:'2026-12-09',procedure_key:'filler',procedure_name:'Bioestimulador',amount:2400,status:'active',version:1};

async function setup(t,{paid,appointment=true,procedures=[]}={}){
 const dom=new JSDOM('<body><div id="chart-dialog"></div></body>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(receiptScript);w.eval(financialScript);w.eval(chartScript);
 const entries=[agreement({procedureId:procedures.length?visit.id:undefined}),...(appointment?[appointmentEntry]:[]),identityEntry];
 const contractControl=buildContractControl({entries,procedures,installments:[],revenue:[receipt(paid)],today});
 const patientOverview=buildPatientChartOverview({entries,procedures,installments:[],revenue:[receipt(paid)],contractControl,legacyAppointments:[],today});
 const detail={patient:{id:'p1',person_id:'p1',name:'Paciente Teste',phone:'31999999999'},procedures,financial:{items:[receipt(paid)],receipts:[],installments:[]},appointments:[]};
 const chartState={entries,patientOverview,history:[]};
 const financeState={revenue:[receipt(paid)],receipts:[],installments:[],archivedItems:[],settings:{},totals:{}};
 const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
 const controller=w.GeanePatientChartUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:()=>'',money,fmt:value=>typeof value==='string'?value.split('-').reverse().join('/'):'',today:()=>today,
  field:()=>'',detail:()=>detail,state:()=>({workflow:{today}}),
  api:async action=>{if(action==='patient-chart&personId=p1')return structuredClone(chartState);if(action==='finance-state')return structuredClone(financeState);throw new Error('unknown '+action);},
  canWrite:()=>true,toast:()=>{},modal:()=>d.querySelector('#chart-dialog'),submit:()=>{},dialog:d.querySelector('#chart-dialog'),
 });
 await controller.load('p1');
 t.after(()=>dom.window.close());
 return {w,d,controller,contractControl,patientOverview};
}

test('execução destaca item pago e não executado com previsão e botão de registrar',async t=>{
 const x=await setup(t,{paid:true});
 const [card]=x.patientOverview.contracts;
 assert.equal(card.balance,0);
 assert.equal(card.sessionProgress.pending,1);
 assert.equal(card.sessionProgress.scheduled,1);
 const execution=x.controller.execution();
 assert.match(execution,/Pago — a executar/);
 assert.match(execution,/Previsto para 15\/04\/2027/);
 assert.match(execution,/0\/1 sessão realizada/);
 assert.match(execution,/Bioestimulador/);
 assert.match(execution,/A executar/);
 assert.match(execution,/Registrar atendimento/);
 const summary=x.controller.summary();
 assert.match(summary,/Bioestimulador/);
 assert.match(summary,/1 sessão restante/);
 assert.match(summary,/Pago — a executar/);
 assert.match(summary,/previsto para 15\/04\/2027/);
 const contracts=x.controller.contracts();
 assert.match(contracts,/Contratado/);
});

test('execução sem pagamento mostra a executar e pede confirmação do pagamento no resumo',async t=>{
 const x=await setup(t,{paid:false});
 const [card]=x.patientOverview.contracts;
 assert.equal(card.balance,2400);
 assert.equal(card.releaseHold,'awaiting-payment');
 const execution=x.controller.execution();
 assert.doesNotMatch(execution,/Pago — a executar/);
 assert.match(execution,/Sessões pendentes/);
 assert.match(execution,/A executar/);
 assert.match(execution,/Registrar sessão/);
 const summary=x.controller.summary();
 assert.doesNotMatch(summary,/Pago — a executar/);
 assert.match(summary,/aguardando confirmação do pagamento/);
});

test('execução lista o contrato concluído com o progresso final',async t=>{
 const x=await setup(t,{paid:true,appointment:false,procedures:[visit]});
 const [card]=x.patientOverview.contracts;
 assert.equal(card.sessionProgress.completed,true);
 assert.equal(card.sessionProgress.performed,1);
 const execution=x.controller.execution();
 assert.match(execution,/Concluídos/);
 assert.match(execution,/1\/1 sessão realizada/);
 assert.match(execution,/Concluído/);
 assert.doesNotMatch(execution,/Pago — a executar/);
});
