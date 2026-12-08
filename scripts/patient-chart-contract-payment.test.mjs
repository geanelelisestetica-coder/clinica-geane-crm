import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {prepareContractPayment} from '../lib/patient-chart-contract-payment.js';
import {calculateFinanceInstallment} from '../lib/finance-engine.js';
import {paymentReceiptData} from '../lib/payment-settings.js';
const date='2026-11-07',receipt=(gross,extra={})=>({date,paymentMethod:'Pix',gross,net:gross,feeOverride:null,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:date}},status:'Recebido',...extra}),params=(patch={})=>({contractId:randomUUID(),personId:randomUUID(),patient:{name:'Pessoa fictícia'},body:{requestId:randomUUID(),data:{amount:1350,title:'Combo fictício',contractedOn:date,chartData:{}},payment:{installments:3},...patch}});
test('an unpaid sale creates one commercial total and its entire debt without actual or planned cash',async()=>{const result=await prepareContractPayment(params());assert.equal(result.receipt.data.sale,1350);assert.equal(result.receipt.data.gross,0);assert.deepEqual(result.receipt.data.receiptPlan.confirmations,{});assert.equal(result.balance,1350);assert.equal(calculateFinanceInstallment(result.installment.data,date).balance,1350);assert.equal(result.additionalReceipts.length,0);assert(!Object.hasOwn(result.receipt.data,'crmProcedureId'));});
test('an initial actual 300 of a 450 installment is represented once and leaves the same 150 pending',async()=>{const input=params({receiptData:receipt(300)}),result=await prepareContractPayment(input),ledger=calculateFinanceInstallment(result.installment.data,date);assert.equal(ledger.totalReceived,300);assert.equal(ledger.nextAmount,150);assert.equal(ledger.balance,1050);assert.equal(result.installment.data.paidCount,0);assert.equal(result.receipt.data.sale,1350);assert.equal(result.receipt.data.gross,300);assert.equal(result.receipt.data.chartContractId,input.contractId);assert(!result.receipt.data.installmentId);assert.equal(result.installment.data.collectionPlan.payments[0].receiptId,result.receipt.id);});
test('a complete card authorization settles patient debt while its bank credit remains unconfirmed',async()=>{const result=await prepareContractPayment(params({receiptData:receipt(1350,{paymentMethod:'Cartão de crédito',net:1300,receiptPlan:{version:1,mode:'advance',installments:3,confirmations:{}}})}));assert.equal(result.customerPaid,1350);assert.equal(result.balance,0);assert.equal(result.installment,null);assert.equal(result.receipt.data.net,1300);assert.deepEqual(result.receipt.data.receiptPlan.confirmations,{});});
test('split payment parts share a contract but only the primary receipt carries the sale',async()=>{const result=await prepareContractPayment(params({receiptData:receipt(200),additionalReceipts:[receipt(100,{paymentMethod:'Dinheiro'})]}));assert.equal(result.customerPaid,300);assert.equal(result.receipt.data.sale,1350);assert.equal(result.additionalReceipts[0].data.sale,0);assert.equal(result.installment.data.collectionPlan.payments.length,2);assert.equal(calculateFinanceInstallment(result.installment.data,date).balance,1050);});
test('M4: pagamento em 2 partes sem multiple=true também exige métodos diferentes',async()=>{
 await assert.rejects(prepareContractPayment(params({receiptData:receipt(200),additionalReceipts:[receipt(100)]})),/diferentes/);
 // Com métodos diferentes, duas entradas parciais são aceitas e o restante
 // continua como saldo (a soma exata só vale para o multiple=true integral).
 const partial=await prepareContractPayment(params({receiptData:receipt(200),additionalReceipts:[receipt(200,{paymentMethod:'Dinheiro'})]}));
 assert.equal(partial.customerPaid,400);
 assert.equal(partial.balance,950);
});
test('a pending cash-method transfer never clears the patient debt or becomes fake confirmed income',async()=>{const result=await prepareContractPayment(params({receiptData:receipt(300,{receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}},status:'A receber'})}));assert.equal(result.customerPaid,0);assert.equal(result.balance,1350);assert.equal(result.receipt.data.gross,0);});
test('the configured Pix type is authoritative even when its editable name contains crédito or cartão',async()=>{for(const name of['Pix da conta crédito','Cartão — transferência Pix']){const settings={version:1,banks:[],methods:[{id:'pix',name,type:'pix',collection:'once',mode:'immediate',bankId:null,active:true,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]}]},source=paymentReceiptData(settings,{methodId:'pix',amount:300,installments:1,paidOn:date}),result=await prepareContractPayment(params({receiptData:source}));assert.equal(result.customerPaid,0);assert.equal(result.balance,1350);assert.equal(result.receipt.data.gross,0);assert(result.installment);source.receiptPlan.confirmations={1:date};const confirmed=await prepareContractPayment(params({receiptData:source}));assert.equal(confirmed.customerPaid,300);assert.equal(confirmed.balance,1050);}});
test('overpayment is rejected without altering inputs',async()=>{const input=params({receiptData:receipt(1351)}),original=structuredClone(input);await assert.rejects(prepareContractPayment(input),/superar/);assert.deepEqual(input,original);});
test('a contract rejects a due date before contracting and a future card authorization even when paid in full',async()=>{const input=params({payment:{installments:3,firstDueOn:'2026-11-06'}});await assert.rejects(prepareContractPayment(input),/vencimento/);await assert.rejects(prepareContractPayment(params({receiptData:receipt(1350,{date:'2030-01-01',paymentMethod:'Crédito',receiptPlan:{version:1,mode:'advance',installments:1,confirmations:{}}})})),/futura/);});

test('mixed contract registers Pix plus monthly card as one sale, with only Pix confirmed in bank',async()=>{
 const value=params({payment:{installments:1,multiple:true},receiptData:receipt(300),additionalReceipts:[receipt(1050,{paymentMethod:'Cartão de crédito',net:1020,receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}})]});
 const result=await prepareContractPayment(value);const card=result.additionalReceipts[0].data;
 assert.equal(result.receipt.data.sale,1350);assert.equal(result.receipt.data.gross,300);assert.equal(result.receipt.data.receiptPlan.confirmations[1],date);
 assert.equal(card.sale,0);assert.equal(card.gross,1050);assert.equal(card.net,1020);assert.equal(card.receiptPlan.installments,3);assert.deepEqual(card.receiptPlan.confirmations,{});
 assert.equal(card.chartContractId,value.contractId);assert.equal(result.balance,0);assert.equal(result.installment,null);
});
test('multiple rejects a repeated method, a missing part, unconfirmed Pix or unmatched total',async()=>{
 const base={payment:{installments:1,multiple:true},receiptData:receipt(300)};
 const credit=receipt(1049,{paymentMethod:'Cartão de crédito',receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}});
 await assert.rejects(prepareContractPayment(params({...base,additionalReceipts:[receipt(1050)]})),/diferentes/);
 await assert.rejects(prepareContractPayment(params(base)),/duas formas/);
 await assert.rejects(prepareContractPayment(params({...base,additionalReceipts:[credit]})),/somar/);
 await assert.rejects(prepareContractPayment(params({...base,receiptData:receipt(300,{receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}}),additionalReceipts:[{...credit,gross:1050}]})),/Confirme/);
});
