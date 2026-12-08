import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {calculateFinanceInstallment,financeToday,openFinanceInstallment,recordFinancePayment,reverseFinancePayment,validateFinanceData} from '../lib/finance-engine.js';
import {addContractServiceCredit,cancelContractServiceCredit,contractSettlementBreakdown,normalizeContractSettlement} from '../lib/contract-settlements.js';
import {mutateFinance} from '../lib/finance-repository.js';
import {buildContractControl} from '../lib/contract-control.js';
import {prepareContractPayment} from '../lib/patient-chart-contract-payment.js';

const today=financeToday(),purchase='2026-02-03';
const ledger=()=>({total:1000,downPayment:0,installments:10,paidCount:0,saleDate:purchase,firstDueOn:'2026-03-03'});
const credit=(amount=300)=>({id:randomUUID(),label:'Serviço contratado',amount,recordedOn:today});
const consume=(data,creditId,amount)=>recordFinancePayment(data,{kind:'barter',paymentId:randomUUID(),creditId,receiptId:null,amount,paidOn:today},today);

test('credit is available until consumed, then reduces the same debt once and reverses separately',()=>{
 const available=credit();let data=addContractServiceCredit(ledger(),available,today);
 assert.equal(calculateFinanceInstallment(data,today).balance,1000);
 assert.equal(contractSettlementBreakdown(data).availableServiceCredit,300);
 data=consume(data,available.id,125);
 assert.equal(calculateFinanceInstallment(data,today).balance,875);
 assert.equal(calculateFinanceInstallment(data,today).entitlementPaidCount,1);
 assert.equal(contractSettlementBreakdown(data).barterPaid,125);
 assert.equal(contractSettlementBreakdown(data).availableServiceCredit,175);
 assert.throws(()=>consume(data,available.id,180),/crédito/i);
 assert.throws(()=>cancelContractServiceCredit(data,{id:available.id,reason:'Crédito duplicado'},today),/consumida/);
 const reversed=reverseFinancePayment(data,{paymentId:data.collectionPlan.payments[0].id,reversalId:randomUUID(),reason:'Compensação indevida'},today).data;
 assert.equal(calculateFinanceInstallment(reversed,today).balance,1000);
 assert.equal(contractSettlementBreakdown(reversed).availableServiceCredit,300);
 assert.equal(contractSettlementBreakdown(cancelContractServiceCredit(reversed,{id:available.id,reason:'Crédito indevido'},today)).availableServiceCredit,0);
});

test('an open balance preserves old partial payments and stays current without an agreed date',()=>{
 const original=recordFinancePayment(ledger(),{paymentId:randomUUID(),receiptId:randomUUID(),amount:55,paidOn:today},today);
 let open=openFinanceInstallment(original,{},today);
 assert.equal(open.installments,null);
 assert.deepEqual(open.collectionPlan.payments,original.collectionPlan.payments);
 assert.equal(open.collectionPlan.closedSchedules[0].entries.length,10);
 assert.equal(calculateFinanceInstallment(open,today).balance,945);
 assert.equal(calculateFinanceInstallment(open,today).status,'current');
 assert.equal(calculateFinanceInstallment(open,today).nextDueOn,null);
 open=recordFinancePayment(open,{paymentId:randomUUID(),receiptId:randomUUID(),amount:120.83,paidOn:today},today);
 assert.equal(calculateFinanceInstallment(open,today).balance,824.17);
 assert.equal(calculateFinanceInstallment(open,today).paidCount,0);
 assert.equal(calculateFinanceInstallment(openFinanceInstallment(open,{dueOn:'2026-03-01'},today),today).status,'overdue');
});

test('a new sale can start with a free balance without manufacturing installments or a due date',async()=>{
 const contractId=randomUUID(),body={requestId:randomUUID(),data:{title:'Tratamento fictício',amount:1200,contractedOn:purchase},payment:{collection:'open',firstDueOn:null}};
 const {receipt,installment}=await prepareContractPayment({body,contractId,personId:randomUUID()});
 assert.equal(receipt.data.sale,1200);
 assert.equal(receipt.data.gross,0);
 assert.equal(installment.data.chartContractId,contractId);
 assert.equal(installment.data.installments,null);
 assert.deepEqual(installment.data.collectionPlan.entries,[]);
 const progress=calculateFinanceInstallment(installment.data,today);
 assert.equal(progress.balance,1200);
 assert.equal(progress.nextDueOn,null);
});

test('imported service compensations retain their own amounts and unknown dates without cash',()=>{
 const amounts=[300,180,180],settlementCredits=amounts.map(amount=>({...credit(amount),recordedOn:null,historical:true})),payments=settlementCredits.map(row=>({id:randomUUID(),creditId:row.id,receiptId:null,kind:'barter',paidOn:null,historical:true,amount:row.amount}));
 const data=validateFinanceData('installment',{...ledger(),total:3300,installments:null,firstDueOn:null,settlementCredits,collectionPlan:{version:1,mode:'open',baselineReceived:0,paidCountAtPlanStart:0,allocationStart:0,entries:[],entitlementAmounts:[3300],entitlementPaidBaseline:0,entitlementPaidCount:0,payments}});
 const [row]=buildContractControl({installments:[{id:randomUUID(),kind:'installment',version:3,data}],today}).contracts;
 assert.deepEqual([row.total,row.balance,row.paidMoney,row.barterPaid,row.cash,row.availableServiceCredit],[3300,2640,0,660,0,0]);
 assert.equal(row.paymentComponents.every(part=>part.paidOn===null&&part.receiptId===null),true);
});

test('mixed settlement writes one ledger and only actual monetary receipt rows together',async()=>{
 const id=randomUUID(),personId=randomUUID(),contractId=randomUUID(),context={type:'contract',id:contractId};
 const root={id,kind:'installment',version:2,archived:false,data:{...ledger(),personId,patient:'Pessoa fictícia',description:'Tratamento teste',chartContractId:contractId,context}};
 const contract={id:contractId,kind:'contract',person_id:personId,archived:false,data:{title:'Tratamento teste',status:'active',amount:1000}};
 const writes=[];let transactions=0;
 const db=(parts,...args)=>{
  const sql=parts.join('?');
  if(sql.includes('finance_requests'))return Promise.resolve([]);
  if(sql.includes('FROM geane_sheet.finance_items'))return Promise.resolve([root]);
  if(sql.includes('FROM geane_sheet.patient_chart_entries'))return Promise.resolve([contract]);
  if(sql.includes('apply_finance'))return {payload:JSON.parse(args.at(-1))};
  throw Error('Consulta inesperada');
 };
 db.transaction=async queries=>{transactions++;return queries.map(({payload})=>{writes.push(payload);return [{result:{id:payload.id,version:payload.version+1}}];});};
 const body={id,version:2,requestId:randomUUID(),components:[{kind:'barter',amount:300,paidOn:today,label:'Serviço utilizado'},{kind:'cash',method:'Pix',amount:100,paidOn:today},{kind:'card',mode:'monthly',installments:2,amount:200,net:195,paidOn:today}]};
 const out=await mutateFinance(db,'finance-contract-settlement',body);
 assert.equal(out.result.balance,400);
 assert.equal(transactions,1);
 assert.deepEqual(writes.map(row=>row.kind),['installment','revenue','revenue']);
 assert.equal(writes[0].data.collectionPlan.payments[0].receiptId,null);
 assert.equal(writes[1].data.receiptPlan.confirmations[1],today);
 assert.deepEqual(writes[2].data.receiptPlan.confirmations,{});
 assert.deepEqual(writes.slice(1).map(row=>row.data.sale),[0,0]);
 assert.equal(writes.every(row=>row.data.personId===personId),true);
 await assert.rejects(mutateFinance(db,'finance-contract-settlement',{...body,requestId:randomUUID(),components:[...body.components,{kind:'cash',method:'Pix',amount:500,paidOn:today}]}),/saldo/);
 assert.equal(transactions,1);
});

test('I5: liquidação com líquido zero exige justificativa registrada',async()=>{
 const card={kind:'card',mode:'monthly',installments:2,amount:200,net:0,paidOn:today};
 assert.throws(()=>normalizeContractSettlement([card],today),/líquido zero/);
 const justified=normalizeContractSettlement([{...card,zeroNetReason:'Taxa da operadora consumiu todo o valor.'}],today);
 assert.equal(justified[0].net,0);
 assert.equal(justified[0].zeroNetReason,'Taxa da operadora consumiu todo o valor.');
 const cash={kind:'cash',method:'Pix',amount:100,net:0,paidOn:today};
 assert.throws(()=>normalizeContractSettlement([cash],today),/líquido zero/);
 assert.equal(normalizeContractSettlement([{...cash,zeroNetReason:'Entrada bonificada.'}],today)[0].net,0);
 assert.equal(normalizeContractSettlement([{kind:'cash',method:'Pix',amount:100,paidOn:today}],today)[0].net,100);
});
