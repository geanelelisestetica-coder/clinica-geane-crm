import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {validateFinanceData} from '../lib/finance-engine.js';
import {validateChartData} from '../lib/patient-chart.js';

const receiptScript=await readFile('public/receipt-ui.js','utf8');
const financialScript=await readFile('public/patient-chart-financial.js','utf8');
const chartScript=await readFile('public/patient-chart-ui.js','utf8');

function receiptSetup(){
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.eval(receiptScript);
 const form=d.createElement('form');form.innerHTML=w.GeaneReceiptUI.render({date:'2026-10-01',gross:1000,net:970},{});d.body.append(form);
 w.GeaneReceiptUI.bind(form);
 const set=(name,value,event='change')=>{const el=form.querySelector(`[name="${name}"]`);assert(el,'Missing '+name);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}));};
 return {w,d,form,set,read:()=>w.GeaneReceiptUI.read(form),close:()=>dom.window.close()};
}

test('cartao de credito pergunta bandeira e codigo de autorizacao, e o recebimento guarda os dois',async t=>{
 const x=receiptSetup();t.after(x.close);
 assert.equal(x.form.querySelector('[data-receipt-card]').hidden,true);
 x.set('paymentMethod','Cartão de crédito');
 x.set('receiptMode','monthly');
 x.set('receiptInstallments','3');
 assert.equal(x.form.querySelector('[data-receipt-card]').hidden,false);
 assert(x.form.querySelector('[name="cardBrand"]'));
 x.set('cardBrand','Visa');
 x.set('cardAuthorization','123456');
 const read=x.read();
 assert.equal(read.cardBrand,'Visa');
 assert.equal(read.cardAuthorization,'123456');
 assert.equal(read.receiptPlan.mode,'monthly');
});

test('cartao de debito tambem pergunta bandeira, e Pix nao guarda nada de cartao',async t=>{
 const debit=receiptSetup();t.after(debit.close);
 debit.set('paymentMethod','Cartão de débito');
 assert.equal(debit.form.querySelector('[data-receipt-card]').hidden,false);
 debit.set('cardBrand','Elo');
 assert.equal(debit.read().cardBrand,'Elo');
 assert.equal(debit.read().cardAuthorization,null);
 const pix=receiptSetup();t.after(pix.close);
 pix.set('paymentMethod','Pix');
 assert.equal(pix.form.querySelector('[data-receipt-card]').hidden,true);
 assert.equal(pix.read().cardBrand,null);
 assert.equal(pix.read().cardAuthorization,null);
});

test('bandeira e autorizacao com mais de 40 caracteres sao recusadas no financeiro',()=>{
 const base={date:'2026-10-01',paymentMethod:'Cartão de crédito',gross:100,net:97,receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}};
 assert.equal(validateFinanceData('revenue',{...base,cardBrand:'Visa',cardAuthorization:'123456'}).cardBrand,'Visa');
 assert.throws(()=>validateFinanceData('revenue',{...base,cardBrand:'x'.repeat(41)}),/bandeira|autorização/);
 assert.throws(()=>validateFinanceData('revenue',{...base,cardAuthorization:'x'.repeat(41)}),/bandeira|autorização/);
 assert.throws(()=>validateFinanceData('revenue',{...base,cardBrand:12}),/bandeira|autorização/);
});

test('detalhe do procedimento aceita e guarda o profissional responsavel',()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const saved=validateChartData('procedure-detail',{procedureId:id,professional:'Dra. Geane Lelis',product:'Toxina botulínica',lot:'LOTE-1',guidanceDelivered:'Folha de cuidados entregue.'});
 assert.equal(saved.professional,'Dra. Geane Lelis');assert.equal(saved.product,'Toxina botulínica');assert.equal(saved.lot,'LOTE-1');assert.equal(saved.guidanceDelivered,'Folha de cuidados entregue.');
 assert.equal(validateChartData('procedure-detail',{procedureId:id}).professional,'');
 assert.throws(()=>validateChartData('procedure-detail',{procedureId:id,professional:'x'.repeat(241)}),/Confira/);
});

test('formulario do procedimento pergunta o profissional e o devolve na leitura',async t=>{
 const dom=new JSDOM('<body><div id="chart-dialog"></div></body>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(receiptScript);w.eval(financialScript);w.eval(chartScript);
 const money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
 const controller=w.GeanePatientChartUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:()=>'',money,fmt:value=>typeof value==='string'?value.split('-').reverse().join('/'):'',today:()=>'2026-11-10',
  field:(label,control,help='')=>`<label><span>${label}</span>${control}${help?`<small>${help}</small>`:''}</label>`,detail:()=>({patient:{id:'p1',person_id:'p1',name:'Paciente Teste'}}),state:()=>({workflow:{today:'2026-11-10'}}),
  api:async()=>{throw new Error('not used');},
  canWrite:()=>true,toast:()=>{},modal:()=>d.querySelector('#chart-dialog'),submit:()=>{},dialog:d.querySelector('#chart-dialog'),
 });
 t.after(()=>dom.window.close());
 const html=controller.procedureFields(null);
 assert.match(html,/Executor \/ profissional responsável/);
 assert.match(html,/name="professional"/);assert.match(html,/Produtos e materiais utilizados/);assert.match(html,/name="product"/);assert.match(html,/name="lot"/);assert.match(html,/Orientações entregues/);assert.match(html,/name="guidanceDelivered"/);assert.equal(html.indexOf('Registro clínico')<html.indexOf('<details'),true);
 const form=d.createElement('form');form.innerHTML=html;d.body.append(form);
 form.elements.professional.value='Dra. Geane Lelis';
 form.elements.product.value='Toxina botulínica';form.elements.lot.value='LOTE-1';form.elements.guidanceDelivered.value='Folha de cuidados entregue.';
 form.elements.chartName.value='Botox';
 const read=controller.readProcedure(form,null);
 assert.equal(read.professional,'Dra. Geane Lelis');assert.equal(read.product,'Toxina botulínica');assert.equal(read.lot,'LOTE-1');assert.equal(read.guidanceDelivered,'Folha de cuidados entregue.');
});


test('realização por agendamento e sessão de combo guardam produto, lote, executor e orientações',()=>{
 const targetId='00000000-0000-4000-8000-000000000002',procedureId='00000000-0000-4000-8000-000000000003',groupId='00000000-0000-4000-8000-000000000004';
 const appointment=validateChartData('appointment',{title:'Sessão contratada',scheduledOn:'2026-11-10',scheduledTime:'10:00',status:'completed',contractSession:{targetType:'contract',targetId,itemId:'item-1',performedOn:'2026-11-10',product:'Produto',lot:'LOTE-1',executor:'Dra. Geane Lelis',guidanceDelivered:'Cuidados entregues.'}},{today:'2026-11-10'});
 assert.deepEqual(appointment.contractSession,{targetType:'contract',targetId,itemId:'item-1',performedOn:'2026-11-10',product:'Produto',lot:'LOTE-1',executor:'Dra. Geane Lelis',guidanceDelivered:'Cuidados entregues.'});
 const combo=validateChartData('combo-session',{groupId,sessionNumber:1,performedOn:'2026-11-10',status:'completed',items:[{procedureId,quantity:1,product:'Produto',lot:'LOTE-1',executor:'Dra. Geane Lelis',guidanceDelivered:'Cuidados entregues.'}]},{today:'2026-11-10'});
 assert.equal(combo.items[0].executor,'Dra. Geane Lelis');assert.equal(combo.items[0].guidanceDelivered,'Cuidados entregues.');
});
