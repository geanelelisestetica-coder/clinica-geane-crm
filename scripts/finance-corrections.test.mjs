import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {adjustFinanceInstallment,recordFinancePayment,replanFinanceInstallment,reverseFinancePayment,calculateFinanceInstallment,financeReversiblePayments,buildFinanceState} from '../lib/finance-engine.js';
import {mutateFinance} from '../lib/finance-repository.js';
const today='2026-11-07',base=()=>({saleDate:'2026-11-01',total:1350,downPayment:0,installments:3,paidCount:0,firstDueOn:'2026-11-07'}),pay=(data,amount)=>recordFinancePayment(data,{amount,paidOn:today,paymentId:randomUUID(),receiptId:randomUUID()},today),reverse=(data,input)=>reverseFinancePayment(data,{...input,reason:'Pagamento informado por engano',reversalId:randomUUID()},today);
test('editing legacy installments to zero keeps the recorded historical amount until the paid count is corrected',()=>{
 const legacy={...base(),total:1740,installments:12,paidCount:11};
 const free=adjustFinanceInstallment(legacy,{...legacy,total:0},today);
 const progress=calculateFinanceInstallment(free,today);
 assert.equal(progress.balance,0);
 assert.equal(progress.totalReceived,1595);
 assert.equal(progress.paidCount,11);
 assert.equal(buildFinanceState([{id:randomUUID(),kind:'installment',data:free}],{}, {today}).totals.received,0);
 const revised=adjustFinanceInstallment(free,{...free,installments:3,paidCount:0},today);
 assert.equal(calculateFinanceInstallment(revised,today).paidCount,0);
 assert.equal(calculateFinanceInstallment(revised,today).totalReceived,0);
});
test('reducing the contract below a booked payment preserves that payment and its later reversal',()=>{
 const booked=pay(base(),450);
 const edited=adjustFinanceInstallment(booked,{...booked,total:100,installments:2,paidCount:1},today);
 assert.deepEqual(edited.collectionPlan.payments,booked.collectionPlan.payments);
 assert.equal(calculateFinanceInstallment(edited,today).balance,0);
 assert.equal(calculateFinanceInstallment(edited,today).totalReceived,450);
 const corrected=reverse(edited,{paymentId:booked.collectionPlan.payments[0].id});
 assert.equal(calculateFinanceInstallment(corrected.data,today).balance,100);
});
test('amended dates and manual installments reconcile to the cent and accept subsequent payments',()=>{
 const booked=pay(base(),450);
 const edited=adjustFinanceInstallment(booked,{...booked,total:800,firstDueOn:'2026-12-01',installmentValueOverride:120},today);
 assert.deepEqual(calculateFinanceInstallment(edited,today).remainingSchedule.map(row=>[row.dueOn,row.amount]),[
  ['2026-12-01',120],['2026-12-31',230]
 ]);
 assert.equal(calculateFinanceInstallment(pay(edited,120),today).balance,230);
});
test('reversing the first payment preserves the second paid installment and reopens its actual original slice',()=>{const first=pay(base(),450),second=pay(first,450),result=reverse(second,{paymentId:second.collectionPlan.payments[0].id}),progress=calculateFinanceInstallment(result.data,today);assert.equal(progress.totalReceived,450);assert.equal(progress.balance,900);assert.equal(progress.paidCount,1);assert.equal(progress.nextNumber,1);assert.equal(progress.nextAmount,450);assert.equal(progress.entitlementPaidCount,1);assert.equal(result.data.collectionPlan.payments.length,2);assert.equal(result.data.collectionPlan.payments[1].reversedOn,undefined);assert(result.data.collectionPlan.payments[0].reversedOn);});
test('a reversed partial payment does not relocate later payments to hide the reopened amount',()=>{let data=pay(base(),300);data=pay(data,150);data=pay(data,450);const result=reverse(data,{paymentId:data.collectionPlan.payments[0].id}),progress=calculateFinanceInstallment(result.data,today);assert.equal(progress.totalReceived,600);assert.equal(progress.balance,750);assert.equal(progress.nextAmount,300);assert.equal(progress.partialAmount,150);assert.equal(progress.paidCount,1);});
test('reversing a payment made before a renegotiation reopens debt and retains the newer paid receipt',()=>{let data=pay(base(),300);data=replanFinanceInstallment(data,{installments:3,firstDueOn:'2026-12-07',schedule:'monthly'},today);data=pay(data,350);const result=reverse(data,{paymentId:data.collectionPlan.payments[0].id}),progress=calculateFinanceInstallment(result.data,today);assert.equal(progress.totalReceived,350);assert.equal(progress.balance,1000);assert.equal(progress.nextAmount,300);assert.equal(progress.paymentHistory.length,2);assert.equal(progress.paymentHistory[1].amount,350);});
test('an informed historical paid installment can be unmarked without manufacturing or deleting cash',()=>{const data={...base(),paidCount:2},before=financeReversiblePayments(data,today);assert.equal(before.length,2);assert.equal(before[0].paidOn,null);assert.equal(before[0].receiptId,null);const result=reverse(data,{legacyNumber:1}),progress=calculateFinanceInstallment(result.data,today);assert.equal(progress.totalReceived,450);assert.equal(progress.balance,900);assert.equal(progress.paidCount,1);assert.equal(progress.nextNumber,1);assert.equal(progress.nextAmount,450);assert.equal(result.payment.historical,true);assert.equal(buildFinanceState([{id:randomUUID(),kind:'installment',data:result.data}],{}, {today}).totals.received,0);});
test('a historical down payment can be corrected while completed monthly installments stay covered',()=>{const result=reverse({...base(),total:1500,downPayment:150,paidCount:1},{legacyDownPayment:true}),progress=calculateFinanceInstallment(result.data,today);assert.equal(progress.totalReceived,450);assert.equal(progress.balance,1050);assert.equal(result.data.downPayment,0);assert.equal(progress.entitlementPaidCount,1);assert.equal(progress.nextAmount,150);});
test('reversals preserve sale amounts and exclude bank receipts without changing their original confirmations',()=>{const id=randomUUID(),data={date:today,patient:'Pessoa fictícia',sale:450,gross:450,net:435,paymentMethod:'Crédito',status:'Recebido',receiptPlan:{version:1,mode:'advance',installments:3,confirmations:{1:today}},paymentReversal:{id:randomUUID(),on:today,reason:'Erro no registro'}};const state=buildFinanceState([{id,kind:'revenue',data}],{year:2026,selectedMonth:11},{today});assert.equal(state.totals.sales,450);assert.equal(state.totals.received,0);assert.equal(state.receipts.length,0);assert.equal(state.revenue[0].data.gross,450);assert.equal(state.revenue[0].data.receiptPlan.confirmations[1],today);});
test('an already corrected payment cannot be corrected a second time under another request',()=>{const data=pay(base(),300),input={paymentId:data.collectionPlan.payments[0].id},result=reverse(data,input);assert.throws(()=>reverse(result.data,input),/disponível/);assert.throws(()=>reverseFinancePayment(data,{...input,reason:'',reversalId:randomUUID()},today),/motivo/);});
test('a receipt changed between the first read and linked lookup still fails the original receipt CAS',async()=>{
 const receiptId=randomUUID(),ledgerId=randomUUID(),personId=randomUUID(),paymentId=randomUUID(),data=recordFinancePayment({...base(),personId},{amount:300,paidOn:today,paymentId,receiptId},today),receipt={id:receiptId,kind:'revenue',version:6,archived:false,data:{installmentId:ledgerId,installmentPaymentId:paymentId,gross:300,net:300,date:today,paymentMethod:'Pix',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:today}}}},ledger={id:ledgerId,kind:'installment',version:3,archived:false,data};let writes=0;
 const db=async(parts,...values)=>{const sql=parts.join('?');if(sql.includes('apply_finance_correction')){writes++;throw Error('Correction must fail before writing.');}if(sql.includes('finance_requests'))return [];if(sql.includes("kind='revenue'"))return [{...structuredClone(receipt),version:7}];if(sql.includes('WHERE id='))return [structuredClone(values[0]===receiptId?receipt:ledger)];throw Error('Unexpected fixture query '+sql);};
 await assert.rejects(mutateFinance(db,'finance-receipt-reverse',{id:receiptId,version:6,requestId:randomUUID(),reason:'Correção concorrente'}),error=>error.status===409);assert.equal(writes,0);assert.equal(data.collectionPlan.payments[0].reversedOn,undefined);
});
