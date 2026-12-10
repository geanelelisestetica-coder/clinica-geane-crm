import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {CRM_STAGES} from '../lib/crm-stages.js';

const receiptScript=await readFile('public/receipt-ui.js','utf8');
const relationshipScript=await readFile('public/relationship-ui.js','utf8');

function receiptSetup({patientInstallments=false}={}){
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.eval(receiptScript);
 const form=d.createElement('form');form.innerHTML=w.GeaneReceiptUI.render({date:'2026-10-01',gross:1000,net:1000},{patientInstallments});d.body.append(form);
 w.GeaneReceiptUI.bind(form);
 const set=(name,value,event='change')=>{const el=form.querySelector(`[name="${name}"]`);assert(el,'Missing '+name);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}));};
 return {w,d,form,set,read:()=>w.GeaneReceiptUI.read(form)};
}

test('receipt form asks installments and first due date for Pix, boleto or cash, and nothing extra for card',async()=>{
 const pix=receiptSetup({patientInstallments:true});
 assert(pix.form.querySelector('[name="patientInstallments"]'));
 assert(pix.form.querySelector('[name="patientFirstDueOn"]'));
 pix.set('paymentMethod','Pix');
 assert.equal(pix.form.querySelector('[data-receipt-installments]').hidden,false);
 pix.set('patientInstallments','3');
 pix.set('patientFirstDueOn','2026-10-10');
 const read=pix.read();
 assert.equal(read.installmentCount,3);
 assert.equal(read.installmentFirstDueOn,'2026-10-10');
 assert.equal(read.receiptPlan.mode,'immediate');
 assert.equal(read.status,'A receber');
 assert.match(pix.form.querySelector('[data-receipt-preview]').textContent,/3ª parcela · 10\/12\/2026/);
 const noOption=receiptSetup();
 assert.equal(noOption.form.querySelector('[name="patientInstallments"]'),null);
 noOption.set('paymentMethod','Pix');
 assert.equal(noOption.read().installmentCount,1);
 assert.equal(noOption.read().installmentFirstDueOn,null);
 const card=receiptSetup({patientInstallments:true});
 card.set('paymentMethod','Cartão de crédito');
 card.set('receiptMode','monthly');
 card.set('receiptInstallments','3');
 assert.equal(card.form.querySelector('[data-receipt-installments]').hidden,true);
 assert.equal(card.read().installmentCount,1);
 assert.equal(card.read().receiptPlan.installments,3);
});

test('receipt form refuses installments without a valid first due date',async()=>{
 const t=receiptSetup({patientInstallments:true});
 t.set('paymentMethod','Boleto');
 t.set('patientInstallments','3');
 t.set('patientFirstDueOn','');
 assert.throws(()=>t.read(),/primeiro vencimento/);
 t.set('patientFirstDueOn','2026-09-30');
 assert.throws(()=>t.read(),/primeiro vencimento/);
 t.set('patientFirstDueOn','2026-10-01');
 assert.equal(t.read().installmentCount,3);
});

const ids={ana:'20000000-0000-4000-8000-000000000001',proc:'20000000-0000-4000-8000-000000000002',record:'20000000-0000-4000-8000-000000000005'};
async function procedureSetup(t){
 const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav><div class="nav-utilities"></div></nav></aside><div id="records-section"></div><button id="new-record"></button><button id="export"></button><h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p><div id="toast" class="hidden"></div></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false});w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.confirm=()=>true;
 w.eval(receiptScript);w.eval(relationshipScript);
 const people=[{id:ids.ana,name:'Ana sintética',category_id:'active',category:{label:'Ativa',reason:'Acompanhamento em andamento'},phone:'31987654321',notes:'',contact_preference:'allowed',owner_id:'owner-1',record_id:ids.record,profile_version:2}],record={id:ids.record,person_id:ids.ana,version:4,person_version:6,archived:false,cells:['Ativa','Ana sintética','31987654321','','','Botox']},writes=[];
 const previous={id:ids.proc,status:'active',procedure_key:'botox',performed_on:'2026-10-20',amount:1200,financeReceipt:{id:ids.proc,version:1,data:{paymentMethod:'Pix',gross:1200,net:1200,status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:'2026-10-20'}}}}};
 people[0].crm_stage={...CRM_STAGES.find(s=>s.id==='active'),reason:'Atendimento registrado'};people[0].stage_version=6;
 const state=()=>({stages:CRM_STAGES,today:'2026-11-06',patients:people,tasks:[],groups:{today:[],overdue:[],week:[],upcoming:[],undated:[]},counts:{today:0,categories:{active:1}},categories:[{id:'active',label:'Ativas'}],procedure_catalog:[{id:'botox',label:'Botox'}]}),detail=()=>({patient:people[0],records:[record],importedOffers:[],procedures:[previous],quotes:[],tasks:[],history:[],financial:{items:[],receipts:[],summary:{sales:1200,gross:1200,netReceived:1200,netPending:0,feesReceived:0,receiptsReceived:1,receiptsPending:0}}});
 const ui=w.GeaneRelationshipUI.install({esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),icon:()=>'',toast:()=>{},state:()=>({users:[{id:'owner-1',name:'Willian'}]}),load:async()=>{},api:async(action,body)=>{if(!body){if(action==='relationship-state')return structuredClone(state());if(action.startsWith('relationship-patient'))return structuredClone(detail());throw Error(action);}writes.push({action,body:structuredClone(body)});return {ok:true};}});
 ui.render('relationship-patients');await ui.refresh();
 t.after(()=>{ui.clear();dom.window.close();});
 const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
 const click=selector=>{const el=d.querySelector(selector);assert(el,'Missing '+selector);el.click();};
 return {w,d,ui,writes,click,settle};
}

test('new procedure shows the payment questions at once, reuses the last method, and sends installments with the first due date',async t=>{
 const x=await procedureSetup(t);
 x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();
 x.click('[data-rel-detail-tab="execucao"]');
 x.click('[data-rel-procedure]');
 const form=x.d.querySelector('#rel-procedure-form');assert(form);
 assert.equal(x.d.querySelector('#rel-procedure-receipt').hidden,false);
 assert.equal(x.d.querySelector('#rel-procedure-receipt-fields').hidden,false);
 assert.equal(form.querySelector('[name="paymentMethod"]').value,'Pix');
 assert.equal(form.querySelector('[name="paymentMethod"]').disabled,true);
 form.elements.amount.value='900';form.elements.amount.dispatchEvent(new x.w.Event('input',{bubbles:true}));
 assert.equal(form.querySelector('[name="paymentMethod"]').disabled,false);
 assert.equal(form.querySelector('[name="gross"]').value,'900');
 form.querySelector('[name="patientInstallments"]').value='3';form.querySelector('[name="patientInstallments"]').dispatchEvent(new x.w.Event('input',{bubbles:true}));
 form.querySelector('[name="patientFirstDueOn"]').value='2026-11-10';form.querySelector('[name="patientFirstDueOn"]').dispatchEvent(new x.w.Event('input',{bubbles:true}));
 form.elements.performedOn.value='2026-11-06';
 assert.match(form.querySelector('[data-receipt-preview]').textContent,/3ª parcela · 10\/01\/2027/);
 form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
 assert.equal(x.writes.length,1);
 assert.equal(x.writes[0].action,'relationship-procedure');
 assert.equal(x.writes[0].body.amount,900);
 assert.equal(x.writes[0].body.receiptData.paymentMethod,'Pix');
 assert.equal(x.writes[0].body.receiptData.installmentCount,3);
 assert.equal(x.writes[0].body.receiptData.installmentFirstDueOn,'2026-11-10');
 assert.equal(x.d.querySelector('#rel-editor-error').textContent,'');
});
