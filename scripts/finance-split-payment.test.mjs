import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildFinanceState,validateSplitPayment} from '../lib/finance-engine.js';

const row=(kind,data,id=kind)=>({id,kind,version:1,data});
const settings={year:2026,selectedMonth:11,reportMonth:11,months:{},catalogs:{procedures:['Botox'],categories:['Materiais']}};
const fixed={today:'2026-11-30'};
const pix={date:'2026-11-05',paymentMethod:'Pix',gross:400,net:400,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:'2026-11-05'}}};
const card={date:'2026-11-05',paymentMethod:'Cartão de crédito',gross:400,net:380,receiptPlan:{version:1,mode:'advance',installments:1,confirmations:{}}};

test('validateSplitPayment aceita duas formas diferentes que somam o total',()=>{
 const parts=validateSplitPayment([pix,card],800);
 assert.equal(parts.length,2);
 assert.equal(parts[0].gross,400);
 assert.equal(parts[1].gross,400);
});

test('validateSplitPayment recusa soma que não bate, formas iguais e valor zerado',()=>{
 assert.throws(()=>validateSplitPayment([pix,{...card,gross:300,net:285}],800),/somar o valor total/);
 assert.throws(()=>validateSplitPayment([pix,{...pix,gross:400}],800),/diferentes/);
 assert.throws(()=>validateSplitPayment([{...pix,gross:0},card],400),/maior que zero/);
 assert.throws(()=>validateSplitPayment([pix],400),/duas formas/);
 assert.throws(()=>validateSplitPayment([pix,card,{...pix,gross:100}],900),/duas formas/);
});

test('resumo por forma soma cada parte na sua forma, com a taxa só na parte do cartão',()=>{
 const items=[row('revenue',pix,'pix'),row('revenue',card,'card')];
 const s=buildFinanceState(items,settings,fixed);
 const byName=new Map(s.breakdowns.paymentMethods.map(entry=>[entry.name,entry]));
 assert.equal(byName.get('Pix').gross,400);assert.equal(byName.get('Pix').fee,0);assert.equal(byName.get('Pix').net,400);assert.equal(byName.get('Pix').count,1);
 assert.equal(byName.get('Cartão de crédito').gross,400);assert.equal(byName.get('Cartão de crédito').fee,20);assert.equal(byName.get('Cartão de crédito').net,380);assert.equal(byName.get('Cartão de crédito').count,1);
 assert.equal(s.report.received,780);
});

test('rótulo combinado antigo conta inteiro no cartão, e é o comportamento que a divisão substitui',()=>{
 const items=[row('revenue',{date:'2026-11-05',gross:800,net:760,status:'Recebido',paymentMethod:'Dinheiro + Cartão de Crédito',receiptPlan:{version:1,mode:'advance',installments:1,confirmations:{}}},'combined')];
 const s=buildFinanceState(items,settings,fixed);
 const byName=new Map(s.breakdowns.paymentMethods.map(entry=>[entry.name,entry]));
 assert.equal(byName.size,1);
 assert.equal(byName.get('Cartão de crédito').gross,800);
 assert.equal(byName.get('Dinheiro'),undefined);
});

const receiptScript=await readFile('public/receipt-ui.js','utf8');

function splitSetup(){
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.eval(receiptScript);
 const form=d.createElement('form');form.innerHTML=w.GeaneReceiptUI.render({date:'2026-10-01',gross:800,net:800},{allowSplit:true});d.body.append(form);
 w.GeaneReceiptUI.bind(form);
 const set=(root,name,value,event='change')=>{const el=root.querySelector(`[name="${name}"]`);assert(el,'Missing '+name);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}));};
 const parts=[...form.querySelectorAll('[data-receipt-split-part]')];
 return {w,d,form,parts,set,read:()=>w.GeaneReceiptUI.read(form),close:()=>dom.window.close()};
}

test('formulário sem a opção não mostra o pagamento combinado',()=>{
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.eval(receiptScript);
 const form=d.createElement('form');form.innerHTML=w.GeaneReceiptUI.render({date:'2026-10-01',gross:800,net:800},{});d.body.append(form);
 assert.equal(form.querySelector('[name="splitPayment"]'),null);
 assert.equal(form.querySelector('[data-receipt-split]'),null);
 dom.window.close();
});

test('pagamento combinado divide o valor entre as formas e devolve as duas partes',async t=>{
 const x=splitSetup();t.after(x.close);
 assert.equal(x.form.querySelector('[data-receipt-split]').hidden,true);
 const checkbox=x.form.querySelector('[name="splitPayment"]');
 checkbox.checked=true;checkbox.dispatchEvent(new x.w.Event('change',{bubbles:true}));
 assert.equal(x.form.querySelector('[data-receipt-split]').hidden,false);
 assert.equal(x.form.querySelector('[data-receipt-split-total]').textContent.includes('total'),true);
 x.set(x.parts[0],'gross','400','input');
 assert.equal(x.parts[1].querySelector('[name="gross"]').value,'400');
 x.set(x.parts[1],'paymentMethod','Cartão de crédito');
 x.set(x.parts[1],'receiptMode','advance');
 x.set(x.parts[1],'receiptInstallments','1');
 const read=x.read();
 assert.equal(read.gross,400);
 assert.equal(read.paymentMethod,'Pix');
 assert.equal(read.additionalReceipts.length,1);
 assert.equal(read.additionalReceipts[0].gross,400);
 assert.equal(read.additionalReceipts[0].paymentMethod,'Cartão de crédito');
 assert.equal(read.additionalReceipts[0].receiptPlan.mode,'advance');
});

test('pagamento combinado recusa primeira parte maior que o total e formas iguais',async t=>{
 const over=splitSetup();t.after(over.close);
 const checkbox=over.form.querySelector('[name="splitPayment"]');
 checkbox.checked=true;checkbox.dispatchEvent(new over.w.Event('change',{bubbles:true}));
 over.set(over.parts[0],'gross','900','input');
 over.set(over.parts[1],'paymentMethod','Cartão de crédito');
 over.set(over.parts[1],'receiptMode','advance');
 over.set(over.parts[1],'receiptInstallments','1');
 assert.equal(over.parts[1].querySelector('[name="gross"]').value,'0');
 assert.throws(()=>over.read(),/maior que zero|somar o valor total/);
 const same=splitSetup();t.after(same.close);
 const checkbox2=same.form.querySelector('[name="splitPayment"]');
 checkbox2.checked=true;checkbox2.dispatchEvent(new same.w.Event('change',{bubbles:true}));
 same.set(same.parts[0],'gross','400','input');
 same.set(same.parts[1],'paymentMethod','Pix');
 same.set(same.parts[1],'receiptReceived','received');
 assert.throws(()=>same.read(),/diferentes/);
});
