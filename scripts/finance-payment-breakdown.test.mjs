import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFinanceState,classifyPaymentMethod} from '../lib/finance-engine.js';
const row=(kind,data,id=kind)=>({id,kind,version:1,data});
const settings={year:2026,selectedMonth:11,reportMonth:11,months:{},catalogs:{procedures:['Botox'],categories:['Materiais']}};
const fixed={today:'2026-11-30'};

test('classifyPaymentMethod separa crédito de débito e usa o tipo salvo quando existe',()=>{
 assert.equal(classifyPaymentMethod('Cartão de Crédito'),'Cartão de crédito');
 assert.equal(classifyPaymentMethod('Cartão de Débito'),'Cartão de débito');
 assert.equal(classifyPaymentMethod('Cartão'),'Cartão de crédito');
 assert.equal(classifyPaymentMethod('PIX'),'Pix');
 assert.equal(classifyPaymentMethod('Dinheiro'),'Dinheiro');
 assert.equal(classifyPaymentMethod('Boleto'),'Boleto');
 assert.equal(classifyPaymentMethod('Transferência'),'Transferência');
 assert.equal(classifyPaymentMethod(''),'Outro');
 assert.equal(classifyPaymentMethod('Cartão de Crédito',{paymentSnapshot:{type:'debit'}}),'Cartão de débito');
 assert.equal(classifyPaymentMethod('Forma antiga',{paymentSnapshot:{type:'pix'}}),'Pix');
});

test('report traz o resumo por forma de pagamento com bruto, taxa, líquido e quantidade',()=>{
 const items=[
  row('revenue',{date:'2026-11-05',gross:200,net:190,status:'Recebido',paymentMethod:'PIX'},'pix'),
  row('revenue',{date:'2026-11-06',gross:100,net:100,status:'Recebido',paymentMethod:'Dinheiro'},'cash'),
  row('revenue',{date:'2026-11-07',gross:300,net:285,status:'Recebido',paymentMethod:'Cartão de Crédito',receiptPlan:{version:1,mode:'advance',installments:1,confirmations:{}}},'credit'),
  row('revenue',{date:'2026-11-08',gross:150,net:147,status:'Recebido',paymentMethod:'Cartão de Débito',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}},'debit'),
 ];
 const s=buildFinanceState(items,settings,fixed);
 const byName=new Map(s.breakdowns.paymentMethods.map(entry=>[entry.name,entry]));
 assert.equal(byName.get('Pix').gross,200);assert.equal(byName.get('Pix').fee,10);assert.equal(byName.get('Pix').net,190);assert.equal(byName.get('Pix').count,1);
 assert.equal(byName.get('Dinheiro').gross,100);assert.equal(byName.get('Dinheiro').fee,0);assert.equal(byName.get('Dinheiro').net,100);assert.equal(byName.get('Dinheiro').count,1);
 assert.equal(byName.get('Cartão de crédito').gross,300);assert.equal(byName.get('Cartão de crédito').fee,15);assert.equal(byName.get('Cartão de crédito').net,285);assert.equal(byName.get('Cartão de crédito').count,1);
 assert.equal(byName.get('Cartão de débito').gross,150);assert.equal(byName.get('Cartão de débito').fee,3);assert.equal(byName.get('Cartão de débito').net,147);assert.equal(byName.get('Cartão de débito').count,1);
 assert.equal(s.report.from,'2026-11-01');assert.equal(s.report.to,'2026-11-30');
});

test('filtro por data limita o relatório e o resumo por forma de pagamento ao período',()=>{
 const items=[
  row('revenue',{date:'2026-11-05',gross:200,net:190,status:'Recebido',paymentMethod:'PIX'},'nov'),
  row('revenue',{date:'2026-12-05',gross:400,net:380,status:'Recebido',paymentMethod:'PIX'},'dez'),
  row('expense',{date:'2026-11-10',amount:50,status:'Pago'},'exp-nov'),
  row('expense',{date:'2026-12-10',amount:70,status:'Pago'},'exp-dez'),
 ];
 const s=buildFinanceState(items,settings,{...fixed,reportFrom:'2026-11-01',reportTo:'2026-11-15'});
 assert.equal(s.report.revenue.length,1);
 assert.equal(s.report.expenses.length,1);
 assert.equal(s.report.received,190);
 assert.equal(s.report.expensesTotal,50);
 assert.equal(s.breakdowns.paymentMethods.length,1);
 assert.equal(s.breakdowns.paymentMethods[0].name,'Pix');
 assert.equal(s.breakdowns.paymentMethods[0].gross,200);
 assert.equal(s.report.from,'2026-11-01');assert.equal(s.report.to,'2026-11-15');
});

test('período inválido volta ao mês e datas invertidas são ordenadas',()=>{
 const items=[row('revenue',{date:'2026-11-05',gross:200,net:190,status:'Recebido',paymentMethod:'PIX'},'nov')];
 const fallback=buildFinanceState(items,settings,{...fixed,reportFrom:'não é data',reportTo:'2026-11-15'});
 assert.equal(fallback.report.from,'2026-11-01');assert.equal(fallback.report.to,'2026-11-30');
 assert.equal(fallback.report.revenue.length,1);
 const swapped=buildFinanceState(items,settings,{...fixed,reportFrom:'2026-11-15',reportTo:'2026-11-01'});
 assert.equal(swapped.report.from,'2026-11-01');assert.equal(swapped.report.to,'2026-11-15');
 assert.equal(swapped.report.revenue.length,1);
});
