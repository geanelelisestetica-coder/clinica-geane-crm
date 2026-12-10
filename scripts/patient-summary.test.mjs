import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildContractControl} from '../lib/contract-control.js';
import {buildPatientChartOverview} from '../lib/patient-chart-overview.js';

const receiptScript=await readFile('public/receipt-ui.js','utf8');
const financialScript=await readFile('public/patient-chart-financial.js','utf8');
const chartScript=await readFile('public/patient-chart-ui.js','utf8');
const today='2026-11-10';
const agreementId='agreement-1';
const agreement={id:agreementId,kind:'contract',version:1,person_id:'p1',data:{title:'Plano sintético',amount:1000,contractedOn:'2026-10-01',chartData:{sessionCount:3},terms:{type:'package',items:[{id:'primary',name:'Plano sintético',quantity:3}],release:'full-payment',paymentMethod:'Pix'}}};
const pixRoot={id:'receipt-pix-pending',kind:'revenue',version:1,data:{chartContractId:agreementId,date:'2026-10-01',paymentMethod:'Pix',gross:1000,net:1000,status:'A receber',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}}};
const botoxReceipt={id:'receipt-botox',kind:'revenue',version:1,data:{crmProcedureId:'proc-botox',date:'2026-11-05',paymentMethod:'Pix',gross:900,net:900,status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:'2026-11-05'}}}};
const botoxProc={id:'proc-botox',person_id:'p1',status:'performed',procedure_key:'botox',procedure_name:'Botox',performed_on:'2026-11-05',amount:900,financeReceipt:botoxReceipt};
const appointmentEntry={id:'appt-entry-1',kind:'appointment',version:1,person_id:'p1',data:{title:'Retorno',scheduledOn:'2026-11-12',scheduledTime:'14:00',status:'scheduled'}};
const identityEntry={id:'identity-1',kind:'identity',version:1,person_id:'p1',data:{cpf:'',status:'active',intake:{origin:'Instagram',city:'Viçosa',contactChannel:'WhatsApp'}}}; 

async function setup(t){
 const dom=new JSDOM('<body><div id="chart-dialog"></div></body>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(receiptScript);w.eval(financialScript);w.eval(chartScript);
 const contractControl=buildContractControl({entries:[agreement],revenue:[pixRoot,botoxReceipt],procedures:[botoxProc],today});
 const patientOverview=buildPatientChartOverview({entries:[agreement,appointmentEntry],procedures:[botoxProc],installments:[],revenue:[pixRoot,botoxReceipt],contractControl,legacyAppointments:[],today});
 const detail={patient:{id:'p1',person_id:'p1',name:'Paciente Teste',phone:'31999999999'},procedures:[botoxProc],financial:{items:[botoxReceipt,pixRoot],receipts:[],installments:[]},appointments:[{id:'appt-1',person_id:'p1',scheduled_on:'2026-11-12',status:'scheduled',title:'Retorno'}]};
 const chartState={entries:[agreement,appointmentEntry,identityEntry],patientOverview,history:[]};
 const financeState={revenue:[botoxReceipt,pixRoot],receipts:[],installments:[],archivedItems:[],settings:{},totals:{}};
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

test('contratos e execução mostram o progresso no formato "x/y sessões realizadas"',async t=>{
 const x=await setup(t);
 const summary=x.controller.summary();
 assert.match(summary,/Plano sintético/);
 assert.doesNotMatch(summary,/0\/3 sessões realizadas/);
 const contracts=x.controller.contracts();
 assert.match(contracts,/Plano sintético/);
 assert.match(contracts,/0\/3 sessões realizadas/);
 const execution=x.controller.execution();
 assert.match(execution,/Plano sintético/);
 assert.match(execution,/0\/3 sessões realizadas/);
});

test('resumo rapido mostra compras, pago e forma, feito, falta fazer e falta receber',async t=>{
 const x=await setup(t);
 const [card]=x.patientOverview.contracts;
 assert.equal(card.sessionProgress.pending,3);
 assert.equal(card.balance,1000);
 assert.equal(card.releaseHold,'awaiting-payment');
 assert.deepEqual(card.paymentMethods,['Pix']);
 const html=x.controller.summary();
 assert.match(html,/Resumo da paciente/);
 assert.match(html,/Compras/);
 assert.match(html,/1\.900,00/);
 assert.match(html,/2 lançamentos/);
 assert.match(html,/Pago/);
 assert.match(html,/900,00/);
 assert.match(html,/Como pagou: Pix/);
 assert.match(html,/1 procedimento realizado/);
 assert.match(html,/0 sessões utilizadas em contratos/);
 assert.match(html,/3 sessões restantes/);
 assert.match(html,/Falta receber/);
 assert.match(html,/1\.000,00/);
 assert.match(html,/Pendências/);
 assert.match(html,/Plano sintético/);
 assert.match(html,/saldo R\$\s1\.000,00/);
 assert.match(html,/aguardando confirmação do pagamento/);
 assert.match(html,/Origem: Instagram · Viçosa/);
 assert.match(html,/Próxima ação/);
 assert.match(html,/Retorno/);
 assert.match(html,/12\/11\/2026/);
});
