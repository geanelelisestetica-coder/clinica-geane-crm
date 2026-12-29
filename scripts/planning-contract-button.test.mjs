import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {validateProposal} from '../lib/proposals.js';
const scripts=Object.fromEntries(await Promise.all(['settings-ui','payment-simulator-ui','receipt-ui','procedure-pricing-ui','offer-editor-ui','proposal-ui','botox-club-ui','patient-chart-ui','patient-chart-financial'].map(async name=>[name,await readFile('public/'+name+'.js','utf8')])));
const personId='30000000-0000-4000-8000-000000000001',contractId='30000000-0000-4000-8000-000000000002',ledgerId='30000000-0000-4000-8000-000000000003',creditId='30000000-0000-4000-8000-000000000004';
const settings={version:1,banks:[],methods:[{id:'pix',name:'Pix da clínica',type:'pix',collection:'once',mode:'immediate',active:true,bankId:null,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]},{id:'credit',name:'Crédito mensal',type:'credit',collection:'installments',mode:'monthly',active:true,bankId:null,maxInstallments:12,feeRules:[{from:1,to:12,percent:4,fixed:0,settlementDays:30}]}]};
const item={id:'programa',version:1,name:'Programa personalizado',type:'combo',price:450,sessions:8,procedureKey:'hair',clubKind:null,active:true,isCombo:true,description:'',source:'clinic-catalog'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),field=(name,control,help='')=>`<label class="rel-field"><span>${name}</span>${control}<small>${help}</small></label>`,settle=()=>new Promise(resolve=>setTimeout(resolve,0));
function browser(t){const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span><button id="new-record"></button><button id="export"></button><div id="records-section"></div><div id="editor"></div><p id="rel-editor-error"></p></body>',{runScripts:'outside-only'}),w=dom.window;w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};t.after(()=>w.close());return {w,d:w.document};}
const planId='30000000-0000-4000-8000-000000000021',proposalId='30000000-0000-4000-8000-000000000022';
const planItems=[
 {id:'30000000-0000-4000-8000-000000000031',name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Lábios',priority:'alta'},
 {id:'30000000-0000-4000-8000-000000000032',name:'Preenchimento malar',procedureKey:'filler',quantity:2,unitPrice:1890,unit:'mL',region:'Malar',priority:'alta'},
 {id:'30000000-0000-4000-8000-000000000033',name:'Preenchimento mandibular',procedureKey:'filler',quantity:4,unitPrice:1790,unit:'mL',region:'Mandíbula',priority:'alta'},
 {id:'30000000-0000-4000-8000-000000000034',name:'Preenchimento de mento',procedureKey:'filler',quantity:2,unitPrice:1790,unit:'mL',region:'Mento',priority:'média'},
 {id:'30000000-0000-4000-8000-000000000035',name:'Protocolo Lumina Skin',procedureKey:'other',quantity:4,unitPrice:890,unit:'sessões',region:'Face',priority:'média'},
];
const plan={id:planId,kind:'planning',version:1,created_at:'2026-10-26T12:00:00Z',data:{mode:'procedure-plan',title:'Rejuvenescimento Global',scheduledOn:'2026-10-26',status:'in_progress',complaint:'Harmonização do rosto como um todo.',objectives:['Suavizar o terço inferior'],classification:'Full face',items:planItems,notes:'',subtotal:19970,discount:0,total:19970,discountType:'percent',discountValue:0,discountPercent:0,paymentMethod:'Pix',installments:1,downPayment:0,installmentAmount:19970,installmentAmounts:[19970]}};
const proposalItems=[
 {id:'30000000-0000-4000-8000-000000000041',planItemId:planItems[0].id,name:'Preenchimento labial',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Lábios',status:'pending',contractId},
 {id:'30000000-0000-4000-8000-000000000042',planItemId:planItems[1].id,name:'Preenchimento malar',procedureKey:'filler',quantity:1,unitPrice:1890,unit:'mL',region:'Malar',status:'pending'},
 {id:'30000000-0000-4000-8000-000000000043',planItemId:planItems[2].id,name:'Preenchimento mandibular',procedureKey:'filler',quantity:2,unitPrice:1790,unit:'mL',region:'Mandíbula',status:'pending',contractId},
 {id:'30000000-0000-4000-8000-000000000044',planItemId:planItems[4].id,name:'Protocolo Lumina Skin',procedureKey:'other',quantity:4,unitPrice:890,unit:'sessões',region:'Face',status:'pending'},
];
const proposal={id:proposalId,kind:'budget',version:2,created_at:'2026-10-26T12:00:00Z',data:{mode:'proposal',title:'Rejuvenescimento Global — proposta apresentada',status:'presented',presentedOn:'2026-10-26',planId,items:proposalItems,discountType:'percent',discountValue:5,paymentMethod:'Pix',installments:2,downPayment:1196.5,notes:'',subtotal:10920,discount:546,total:10374,discountPercent:5,installmentAmount:4588.75,installmentAmounts:[4588.75,4588.75]}};
const contract={id:contractId,kind:'contract',version:1,created_at:'2026-10-26T12:00:00Z',data:{title:'Rejuvenescimento Global — mandíbula e lábios',procedureKey:'other',contractedOn:'2026-10-26',amount:5196.5,chartData:{name:'Rejuvenescimento Global — mandíbula e lábios'},notes:'',status:'active',terms:{type:'package',items:[{id:proposalItems[0].id,name:'Preenchimento labial',quantity:1},{id:proposalItems[2].id,name:'Preenchimento mandibular',quantity:2}],release:'immediate',paymentMethod:'Pix'},proposalSource:{entryId:proposalId,itemId:proposalItems[0].id,quotedAmount:1795.5},proposalItems:[{id:proposalItems[0].id,name:'Preenchimento labial',quantity:1,quotedAmount:1795.5,procedureKey:'filler'},{id:proposalItems[2].id,name:'Preenchimento mandibular',quantity:2,quotedAmount:3401,procedureKey:'filler'}]}};
const control={targetType:'contract',targetId:contractId,targetVersion:1,controlVersion:0,controlId:null,title:'Rejuvenescimento Global — mandíbula e lábios',club:null,contractType:'package',total:5196.5,paid:1196.5,balance:4000,cash:1196.5,paidInstallments:0,release:'immediate',every:null,count:3,used:1,unlocked:3,available:2,next:null,paidInFullByCard:false,ledgerBalance:4000,ledgerId,ledgerVersion:1,receipts:[],items:[{id:proposalItems[0].id,name:'Preenchimento labial',quantity:1,used:0,unlocked:1,available:1},{id:proposalItems[2].id,name:'Preenchimento mandibular',quantity:2,used:1,unlocked:2,available:1}],uses:[],procedureIds:[],historyReviewed:true,checks:[],startOn:'2026-10-26',endOn:null,purchaseOn:'2026-10-26',plannedPaymentMethod:'Pix',serviceCredits:[{id:creditId,label:'Crédito — sessão de microagulhamento (permuta)',amount:300,used:0,available:300,recordedOn:'2026-11-05'}]};
const fixtureEntries=[plan,proposal,contract];
async function chartSetup(t,{entries=fixtureEntries,finance={installments:[]},catalog=[item],contexts=[],chartState={contractControl:{contracts:[control],unlinkedVisits:[]}}}={}){const x=browser(t),{w,d}=x;for(const name of ['receipt-ui','payment-simulator-ui','procedure-pricing-ui','offer-editor-ui','proposal-ui','botox-club-ui','patient-chart-financial','patient-chart-ui'])w.eval(scripts[name]);const editor=d.querySelector('#editor'),writes=[],apiCalls=[],detail={patient:{id:personId,name:'Paciente fictícia',profile_version:1},procedures:[],financial:{items:[],receipts:[]}},chart=w.GeanePatientChartUI.install({esc,field,money:value=>String(value),fmt:value=>value||'',today:()=>'2026-11-07',icon:()=>'',editor,dialog:d.body,detail:()=>detail,data:()=>({procedure_catalog:[]}),api:async(action,body)=>{apiCalls.push({action,body:body?structuredClone(body):undefined});if(!body){if(action.startsWith('patient-chart'))return {entries,history:[],...chartState};if(action==='payment-settings')return {version:2,settings};if(action==='procedure-pricing')return {items:catalog,source:'clinic-catalog'};if(action.startsWith('finance-contexts'))return {contexts};if(action==='relationship-state')return {patients:[{id:'30000000-0000-4000-8000-000000000060',name:'Outra Paciente Fictícia'}]};}return finance;},modal:(title,html)=>{editor.innerHTML=html;return true;},submit:(form,action,body)=>writes.push({action,body}),saved:async(action,body)=>{writes.push({action,body});return {result:{id:'30000000-0000-4000-8000-000000000099',version:1}};},toast:()=>{},setTab:()=>{}});await chart.load(personId);const host=d.createElement('div');host.innerHTML=chart.planning();d.body.append(host);const render=()=>{host.innerHTML=chart.planning();chart.bindPlanning();};chart.bindPlanning();return {...x,chart,writes,apiCalls,editor,host,render};}
async function openProposals(t){const ctx=await chartSetup(t);ctx.host.querySelector('[data-chart-planning-view="proposals"]').click();await settle();ctx.render();return ctx;}

test('o cartão da proposta traz "Contratar" como primeiro botão e não traz mais "Revisar contratação"',async t=>{
 const {host}=await openProposals(t);
 assert.match(host.textContent,/Contratar/);
 assert.doesNotMatch(host.textContent,/Revisar contratação/);
 const card=host.querySelector('[data-chart-proposal-record]');
 const firstButton=card.querySelector('.chart-row-actions button');
 assert.equal(firstButton.textContent.trim(),'Contratar');
 assert.match(firstButton.className,/primary/);
 assert.equal(firstButton.dataset.chartPlanningView,'review');
});

test('o status "Contratada" é aceito na validação da proposta',()=>{
 const value=validateProposal({mode:'proposal',title:'Rejuvenescimento Global — proposta apresentada',status:'contracted',presentedOn:'2026-10-26',planId,items:proposalItems.map(item=>({...item}))},{today:'2026-11-07'});
 assert.equal(value.status,'contracted');
});

test('a revisão leva ao editor de grupo com "Pagar depois" visível e o envio gera termos com liberação imediata',async t=>{
 const {w,d,host,render,writes}=await openProposals(t);
 host.querySelector('[data-chart-planning-view="review"]').click();await settle();render();
 assert.match(host.textContent,/Contratada/);
 assert.match(host.textContent,/Prontuário/);
 const form=d.querySelector('#chart-planning-review-form');assert(form);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 assert.equal(writes.length,0,'revisão não grava cláusula parcial antiga');
 const contractForm=d.querySelector('#chart-contract-form');assert(contractForm);
 const select=contractForm.elements.agreedPaymentMethod;assert(select);
 const payLaterOption=[...select.options].find(option=>option.value==='Pagar depois');
 assert(payLaterOption);assert.match(payLaterOption.textContent,/fica a receber/);
 select.value='Pagar depois';select.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 assert.equal(contractForm.querySelector('[data-pay-later-note]').hidden,false);
 assert.equal(contractForm.elements.contractPaymentConfirmed.checked,false);
 assert.equal(contractForm.elements.contractPaymentConfirmed.disabled,true);
 contractForm.elements.contractedOn.value='2026-11-07';
 contractForm.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 assert.equal(writes.length,1);
 const sent=writes[0];
 assert.equal(sent.action,'patient-chart-proposal-group');
 assert.equal(sent.body.id,proposalId);
 assert.equal(sent.body.data.terms.type,'package');
 assert.equal(sent.body.data.terms.release,'immediate');
 assert.match(sent.body.data.terms.paymentMethod,/Pagar depois/);
 assert.equal(sent.body.data.terms.items.find(item=>item.id===proposalItems[3].id)?.quantity,4);
 assert.equal(sent.body.receiptData,undefined);
});

test('o editor de item único traz a forma de pagamento no topo e envia os termos com "Pagar depois"',async t=>{
 const {w,d,host,writes}=await openProposals(t);
 const malarId=proposalItems[1].id;
 host.querySelector(`[data-chart-proposal-contract][data-item-id="${malarId}"]`).click();await settle();await settle();await settle();
 const contractForm=d.querySelector('#chart-contract-form');assert(contractForm);
 const top=contractForm.querySelector('.chart-contract-top');assert(top);
 assert(top.contains(contractForm.elements.agreedPaymentMethod));
 const select=contractForm.elements.agreedPaymentMethod;
 assert([...select.options].some(option=>option.value==='Pagar depois'));
 select.value='Pagar depois';select.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 assert.equal(contractForm.querySelector('[data-pay-later-note]').hidden,false);
 assert.equal(contractForm.elements.contractPaymentConfirmed.checked,false);
 assert.equal(contractForm.elements.contractPaymentConfirmed.disabled,true);
 contractForm.elements.contractedOn.value='2026-11-07';
 contractForm.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 const sent=writes.find(write=>write.action==='patient-chart-proposal-contract');assert(sent);
 assert.equal(sent.body.id,proposalId);
 assert.equal(sent.body.itemId,malarId);
 assert.equal(sent.body.data.terms.type,'single');
 assert.equal(sent.body.data.terms.release,'immediate');
 assert.equal(sent.body.data.terms.paymentMethod,'Pagar depois');
 assert.equal(sent.body.data.terms.items[0].quantity,1);
 assert.equal(sent.body.payment.plannedPaymentMethod,'Pagar depois');
 assert.equal(sent.body.receiptData,undefined);
});
