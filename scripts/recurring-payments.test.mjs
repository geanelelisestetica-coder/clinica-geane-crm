import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {calculateFinanceReceipts} from '../lib/finance-engine.js';
import {mutateFinance} from '../lib/finance-repository.js';
import {paymentReceiptData} from '../lib/payment-settings.js';
import {prepareContractPayment} from '../lib/patient-chart-contract-payment.js';
import {buildContractControl} from '../lib/contract-control.js';
import {nextBusinessDay,recurringCalendar,updateRecurringCharge} from '../lib/recurring-payments.js';

const date='2025-01-31',today='2025-08-15';
const method={id:'test-credit',name:'Cartão fictício',type:'credit',collection:'recurring',mode:'monthly',active:true,maxInstallments:12,
 feeRules:[{from:1,to:12,percent:5,fixed:0,settlementDays:30}]};
const settings={version:1,banks:[],methods:[method]};
const card=(amount=870,installments=6)=>paymentReceiptData(settings,{methodId:method.id,amount,installments,paidOn:date});
function approve(data,number,approvedOn=data.receiptPlan.calendar[number-1].chargeOn){
 return updateRecurringCharge(data,{operation:'charge',number,chargeStatus:'approved',chargeOn:data.receiptPlan.calendar[number-1].chargeOn,approvedOn},today);
}

test('recurring uses its charge dates until approval and skips no calendar month',()=>{
 const data=card();
 assert.deepEqual(data.receiptPlan.calendar.map(row=>row.chargeOn),['2025-01-31','2025-02-28','2025-03-31','2025-04-30','2025-05-31','2025-06-30']);
 assert(calculateFinanceReceipts(data,today).every(row=>row.chargeStatus==='scheduled'&&row.dueOn===null&&row.net===null));
 assert.throws(()=>updateRecurringCharge(data,{operation:'deposit',number:1,receivedOn:date,receivedNet:135},today),/aprovação/);
 const declined=updateRecurringCharge(data,{operation:'charge',number:1,chargeStatus:'declined',chargeOn:date},today);
 assert.equal(calculateFinanceReceipts(declined,today)[0].chargeStatus,'declined');
 assert.equal(calculateFinanceReceipts(declined,today)[0].dueOn,null);
 const pending=updateRecurringCharge(declined,{operation:'charge',number:1,chargeStatus:'pending',chargeOn:date},today);
 assert.equal(calculateFinanceReceipts(pending,today)[0].chargeStatus,'pending');
});

test('one recurring approval, forecast and real deposit remain independent of each other and of other charges',()=>{
 const approved=approve(card(),1);
 assert.equal(calculateFinanceReceipts(approved,today)[0].dueOn,'2025-03-02');
 const forecast=updateRecurringCharge(approved,{operation:'forecast',number:1,dueOn:null,expectedNet:138,advance:true},today);
 const data=updateRecurringCharge(forecast,{operation:'deposit',number:1,receivedOn:'2025-02-04',receivedNet:136.75},today);
 const [first,second]=calculateFinanceReceipts(data,today);
 assert.equal(first.approvedOn,date);
 assert.equal(first.dueOn,'2025-02-03');
 assert.equal(first.expectedFee,7);
 assert.equal(first.expectedNet,138);
 assert.equal(first.receivedOn,'2025-02-04');
 assert.equal(first.receivedNet,136.75);
 assert.equal(first.actualFee,8.25);
 assert.equal(second.chargeStatus,'scheduled');
 assert.equal(second.dueOn,null);
 assert.throws(()=>updateRecurringCharge(data,{operation:'charge',number:1,chargeStatus:'declined',chargeOn:date},today),/Desmarque/);
});

test('conventional advance predicts the next weekday for a new purchase',()=>{
 const advance={...method,collection:'installments',mode:'advance',feeRules:[{from:1,to:12,percent:4,fixed:0,settlementDays:1}]};
 const data=paymentReceiptData({...settings,methods:[advance]},{methodId:method.id,amount:300,installments:3,paidOn:date});
 assert.equal(nextBusinessDay(date),'2025-02-03');
 assert.equal(data.receiptPlan.firstDueOn,'2025-02-03');
 assert.equal(calculateFinanceReceipts(data,today).length,1);
 assert.equal(calculateFinanceReceipts(data,today)[0].dueOn,'2025-02-03');
});

test('recurring planned coverage has no duplicate customer ledger or fictional cash, including mixed payments',async()=>{
 const contractId=randomUUID(),personId=randomUUID(),title='Tratamento fictício';
 const params={contractId,personId,patient:{name:'Paciente fictícia'},body:{requestId:randomUUID(),data:{amount:870,contractedOn:date,title},receiptData:card()}};
 const covered=await prepareContractPayment(params);
 assert.equal(covered.installment,null);
 assert.equal(covered.balance,870);
 assert.equal(covered.customerPaid,0);
 assert.equal(covered.receipt.data.sale,870);
 const mixed=await prepareContractPayment({...params,body:{...params.body,data:{...params.body.data,amount:1170},payment:{installments:2}}});
 assert.equal(mixed.installment.data.total,300);
 assert.equal(mixed.installment.data.recurringCommittedAmount,870);
 assert.equal(mixed.receipt.data.chartContractInstallmentId,undefined);
});

test('the Botox rights use gross approved charges, even when acquirer deposits are still pending',()=>{
 const contractId=randomUUID();
 for(const [monthly,every] of [[145,6],[210,4]]){
  let data={...card(monthly*12,12),chartContractId:contractId};
  const chart=[{id:contractId,kind:'contract',data:{amount:monthly*12,title:'Clube fictício',chartData:{protocol:{clubKind:'botox'}}}}];
  for(let number=1;number<=every;number++)data=approve(data,number);
  const get=day=>buildContractControl({entries:chart,revenue:[{id:contractId,kind:'revenue',data}],today:day}).contracts[0];
  const acquirerDelayed=get(monthly===145?'2025-07-15':'2025-05-15');
  assert.equal(acquirerDelayed.every,every);
  assert.equal(acquirerDelayed.paid,monthly*every);
  assert.equal(acquirerDelayed.unlocked,1);
  assert.equal(acquirerDelayed.cash,0);
  assert.equal(acquirerDelayed.overdue,false);
  const customerDelayed=get(today);
  assert.equal(customerDelayed.overdue,true);
  assert.equal(customerDelayed.unlocked,1);
 }
});

test('unconfirming a recurring deposit preserves the approval, forecasts and historical received net',async()=>{
 const id=randomUUID(),approved=approve(card(),1);
 const data=updateRecurringCharge(approved,{operation:'deposit',number:1,receivedOn:'2025-03-05',receivedNet:137},today);
 let captured;
 const db=async(parts,...values)=>{
  const query=parts.join('?');
  if(query.includes('finance_requests'))return [];
  if(query.includes('finance_items'))return [{id,kind:'revenue',version:5,data,archived:false}];
  assert.match(query,/apply_finance_correction/);
  captured=JSON.parse(values[0]).main.data;
  return [{result:{id,version:6}}];
 };
 await mutateFinance(db,'finance-receipt-unconfirm',{id,version:5,requestId:randomUUID(),number:1,reason:'Depósito fictício incorreto'});
 const row=calculateFinanceReceipts(captured,today)[0];
 assert.equal(row.chargeStatus,'approved');
 assert.equal(row.approvedOn,date);
 assert.equal(row.receivedOn,null);
 assert.equal(row.dueOn,'2025-03-02');
 assert.equal(row.expectedNet,137.75);
 assert.equal(captured.receiptConfirmationCorrections[0].receivedNet,137);
});

test('a recurring calendar can be entered manually without configured fee rules',()=>{
 const calendar=recurringCalendar({gross:290,net:279.59,installments:2,firstChargeOn:'2025-02-15'});
 const data={date,gross:290,net:279.59,paymentMethod:'Cartão de crédito',receiptPlan:{version:1,mode:'recurring',installments:2,confirmations:{},calendar}};
 const [first,second]=calculateFinanceReceipts(data,today);
 assert.equal(first.expectedNet,139.79);
 assert.equal(second.expectedNet,139.8);
 assert.equal(first.chargeOn,'2025-02-15');
});
