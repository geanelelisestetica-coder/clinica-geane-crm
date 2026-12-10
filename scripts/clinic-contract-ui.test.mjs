import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {botoxClubSummary,validateBotoxClub} from '../lib/botox-club.js';
const scripts=Object.fromEntries(await Promise.all(['settings-ui','payment-simulator-ui','receipt-ui','procedure-pricing-ui','offer-editor-ui','proposal-ui','botox-club-ui','patient-chart-ui','patient-chart-financial'].map(async name=>[name,await readFile('public/'+name+'.js','utf8')]))),personId='30000000-0000-4000-8000-000000000001',contractId='30000000-0000-4000-8000-000000000002',ledgerId='30000000-0000-4000-8000-000000000003',settings={version:1,banks:[],methods:[{id:'pix',name:'Pix da clínica',type:'pix',collection:'once',mode:'immediate',active:true,bankId:null,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]},{id:'credit',name:'Crédito mensal',type:'credit',collection:'installments',mode:'monthly',active:true,bankId:null,maxInstallments:12,feeRules:[{from:1,to:12,percent:4,fixed:0,settlementDays:30}]}]},item={id:'programa',version:1,name:'Programa personalizado',type:'combo',price:450,sessions:8,procedureKey:'hair',clubKind:null,active:true,isCombo:true,description:'',source:'clinic-catalog'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),field=(name,control,help='')=>`<label class="rel-field"><span>${name}</span>${control}<small>${help}</small></label>`,settle=()=>new Promise(resolve=>setTimeout(resolve,0));
function browser(t){const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span><button id="new-record"></button><button id="export"></button><div id="records-section"></div><div id="editor"></div><p id="rel-editor-error"></p></body>',{runScripts:'outside-only'}),w=dom.window;w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};t.after(()=>w.close());return {w,d:w.document};}
test('shared catalogue edits exact IDs and retains the unsaved draft after a stale save',async t=>{
 const {w,d}=browser(t);w.eval(scripts['settings-ui']);w.eval(scripts['payment-simulator-ui']);const writes=[],state={items:[item]};let reject=false;const ui=w.GeaneSettingsUI.install({esc,icon:()=>'',toast:()=>{},api:async(action,body)=>{if(!body){if(action==='clinic-settings')return structuredClone(state);if(action==='payment-settings')return {version:2,settings};}writes.push({action,body});if(reject)throw Error('O item mudou em outra janela.');return {ok:true,state:{items:[{...body.data,id:body.id,version:2}]}};}});ui.render('settings');await ui.refresh();d.querySelector('[data-settings-edit="programa"]').click();const form=d.querySelector('#settings-catalog-form');assert.equal(form.elements.sessions.value,'8');form.elements.price.value='550';form.elements.price.dispatchEvent(new w.Event('input',{bubbles:true}));reject=true;form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));await settle();assert.equal(writes[0].action,'clinic-catalog-save');assert.equal(writes[0].body.id,'programa');assert.equal(writes[0].body.version,1);assert.equal(form.elements.price.value,'550');assert.match(d.querySelector('#settings-catalog-error').textContent,/outra janela/);assert(ui.hasUnsavedChanges());ui.invalidate();await ui.refresh();assert.equal(form.elements.price.value,'550');assert.equal(d.querySelector('#clinic-settings-editor').open,true);ui.clear();
});
test('a new catalogue item retries the same identity and request after an interrupted response',async t=>{
 const {w,d}=browser(t);w.eval(scripts['settings-ui']);const writes=[];let first=true;const ui=w.GeaneSettingsUI.install({esc,icon:()=>'',toast:()=>{},api:async(action,body)=>{if(!body)return {items:[]};writes.push(structuredClone(body));if(first){first=false;throw Error('Conexão interrompida.');}return {ok:true,state:{items:[{...body.data,id:body.id,version:1}]}};}});ui.render('settings');await ui.refresh();d.querySelector('[data-settings-new]').click();const form=d.querySelector('#settings-catalog-form');form.elements.name.value='Novo serviço';form.elements.name.dispatchEvent(new w.Event('input',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();assert.equal(d.querySelector('#clinic-settings-editor').open,true);form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();assert.equal(writes.length,2);assert.deepEqual(writes[1],writes[0]);assert.equal(d.querySelector('#clinic-settings-editor').open,false);ui.clear();
});
test('opening the simulator is read-only and user changes remain intact through invalidation',async t=>{
 const {w,d}=browser(t);w.eval(scripts['settings-ui']);w.eval(scripts['payment-simulator-ui']);let posts=0;const ui=w.GeaneSettingsUI.install({esc,icon:()=>'',toast:()=>{},api:async(action,body)=>{if(body){posts++;throw Error('Unexpected write');}return action==='payment-settings'?{version:1,settings}:{items:[]};}});ui.render('settings');await ui.refresh();d.querySelector('[data-settings-tab="simulator"]').click();await settle();const form=d.querySelector('#settings-simulator-form');assert(form);assert.equal(ui.hasUnsavedChanges(),false);form.elements.simulationAmount.value='450';form.elements.simulationAmount.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(ui.hasUnsavedChanges(),false);ui.invalidate();await ui.refresh();assert.equal(d.querySelector('#settings-simulator-form').elements.simulationAmount.value,'450');assert.equal(posts,0);ui.clear();
});
test('payment configuration saves the shared version and explicit rows while keeping a stale edit intact',async t=>{
 const {w,d}=browser(t);w.eval(scripts['settings-ui']);w.eval(scripts['payment-simulator-ui']);const writes=[];let stale=true;const ui=w.GeaneSettingsUI.install({esc,icon:()=>'',toast:()=>{},api:async(action,body)=>{if(!body)return action==='payment-settings'?{version:7,settings}:{items:[]};writes.push({action,body:structuredClone(body)});if(stale)throw Error('As condições mudaram em outra janela.');return {result:{version:8}};}});ui.render('settings');await ui.refresh();d.querySelector('[data-settings-tab="payments"]').click();await settle();const form=d.querySelector('#settings-payment-form'),method=form.querySelector('[data-payment-method="pix"] [name="name"]');method.value='Pix personalizado';method.dispatchEvent(new w.Event('input',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();assert.equal(writes[0].action,'finance-payment-settings');assert.equal(writes[0].body.version,7);assert.equal(writes[0].body.settings.methods[0].name,'Pix personalizado');assert.equal(method.value,'Pix personalizado');assert.match(d.querySelector('#settings-payment-error').textContent,/outra janela/);assert(ui.hasUnsavedChanges());stale=false;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();assert.equal(writes[0].body.requestId,writes[1].body.requestId);assert.equal(ui.hasUnsavedChanges(),false);ui.clear();
});
async function chartSetup(t,{entries=[],finance={installments:[]},catalog=[item],contexts=[],chartState={}}={}){const x=browser(t),{w,d}=x;for(const name of ['receipt-ui','payment-simulator-ui','procedure-pricing-ui','offer-editor-ui','proposal-ui','botox-club-ui','patient-chart-financial','patient-chart-ui'])w.eval(scripts[name]);const editor=d.querySelector('#editor'),writes=[],detail={patient:{id:personId,name:'Paciente fictícia',profile_version:1},procedures:[],financial:{items:[],receipts:[]}},chart=w.GeanePatientChartUI.install({esc,field,money:value=>String(value),fmt:value=>value||'',today:()=> '2026-11-07',icon:()=>'',editor,dialog:d.body,detail:()=>detail,data:()=>({procedure_catalog:[]}),api:async action=>action.startsWith('patient-chart')?{entries,history:[],...chartState}:action==='payment-settings'?{version:2,settings}:action==='procedure-pricing'?{items:catalog,source:'clinic-catalog'}:action.startsWith('finance-contexts')?{contexts}:finance,modal:(title,html)=>{editor.innerHTML=html;return true;},submit:(form,action,body)=>writes.push({action,body}),toast:()=>{},setTab:()=>{}});await chart.load(personId);return {...x,chart,writes,editor};}
function chooseAgreedPayment(w,form,value='pix'){
 form.elements.agreedPaymentMethod.value=value;
 form.elements.agreedPaymentMethod.dispatchEvent(new w.Event('change',{bubbles:true}));
}
test('a new sale accepts a future appointment without performedOn or any automatic payment',async t=>{
 const {w,d,chart,writes}=await chartSetup(t);d.body.insertAdjacentHTML('beforeend',chart.contracts());d.querySelector('[data-chart-contract]').click();await settle();const form=d.querySelector('#chart-contract-form');assert(form);await form._procedurePricing.ready;assert.equal(form.elements.contractedOn.value,'');form.elements.contractedOn.value='2026-11-07';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.pricingCatalogId.value='programa';form.elements.pricingCatalogId.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();assert.equal(form.elements.itemQuantity.value,'8');assert.equal(form.elements.amount.value,'450');assert.equal(form.elements.contractType.value,'package');chooseAgreedPayment(w,form);form.elements.contractScheduledOn.value='2026-12-07';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes.length,1);const body=writes[0].body;assert.equal(writes[0].action,'patient-chart-contract');assert.equal(body.data.amount,450);assert.equal(body.data.contractedOn,'2026-11-07');assert.equal(body.data.performedOn,undefined);assert.equal(body.receiptData,undefined);assert.equal(body.appointment.scheduledOn,'2026-12-07');assert.equal(body.data.chartData.pricing.source,'clinic-catalog');assert.equal(body.data.terms.items[0].quantity,8);assert.equal(body.data.terms.paymentMethod,'Pix da clínica');
});
test('only explicit confirmation records a partial payment on a sale and keeps the full contracted amount',async t=>{
 const {w,d,chart,writes}=await chartSetup(t);d.body.insertAdjacentHTML('beforeend',chart.contracts());d.querySelector('[data-chart-contract]').click();await settle();const form=d.querySelector('#chart-contract-form');await form._procedurePricing.ready;assert.equal(form.elements.contractedOn.value,'');form.elements.contractedOn.value='2026-11-07';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.pricingCatalogId.value='programa';form.elements.pricingCatalogId.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();chooseAgreedPayment(w,form);form.elements.simulationMethod.value='pix';form.elements.simulationMethod.dispatchEvent(new w.Event('change',{bubbles:true}));form.elements.simulationAmount.value='300';form.elements.simulationAmount.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.contractPaymentConfirmed.checked=true;form.elements.contractPaymentConfirmed.dispatchEvent(new w.Event('change',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes.length,1);assert.equal(writes[0].body.data.amount,450);assert.equal(writes[0].body.receiptData.gross,300);assert.equal(writes[0].body.receiptData.receiptPlan.confirmations['1'],'2026-11-07');
});
test('a contract with free payments omits a fixed schedule and leaves the optional date blank',async t=>{
 const {w,d,chart,writes}=await chartSetup(t);d.body.insertAdjacentHTML('beforeend',chart.contracts());
 d.querySelector('[data-chart-contract]').click();await settle();const form=d.querySelector('#chart-contract-form');await form._procedurePricing.ready;
 form.elements.contractedOn.value='2026-11-07';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));
 form.elements.pricingCatalogId.value='programa';form.elements.pricingCatalogId.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 chooseAgreedPayment(w,form);
 form.elements.debtOpen.checked=true;form.elements.debtOpen.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal(form.elements.debtInstallments.disabled,true);assert.equal(form.elements.debtOpenDueOn.value,'');
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(writes.length,1);assert.equal(writes[0].body.payment.collection,'open');assert.equal(writes[0].body.payment.firstDueOn,null);assert.equal(writes[0].body.payment.installments,undefined);
});
test('an annual club suggests the first Pix installment and switching to card keeps its actual payment terms',async t=>{
 const annual={...item,id:'custom-annual',name:'Programa anual personalizado',type:'annual-club',clubKind:'other',price:1200,sessions:null},{w,d,chart,writes}=await chartSetup(t,{catalog:[annual]});d.body.insertAdjacentHTML('beforeend',chart.contracts());d.querySelector('[data-chart-contract]').click();await settle();const form=d.querySelector('#chart-contract-form');await form._procedurePricing.ready;assert.equal(form.elements.contractedOn.value,'');form.elements.contractedOn.value='2026-11-07';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.pricingCatalogId.value=annual.id;form.elements.pricingCatalogId.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();assert.equal(form.elements.contractType.value,'continuity');form.elements.itemName.value='Procedimento anual';form.elements.contractStartOn.value='2026-11-07';form.elements.contractEndOn.value='2027-11-07';form.elements.contractRelease.value='immediate';form.elements.contractRelease.dispatchEvent(new w.Event('change',{bubbles:true}));chooseAgreedPayment(w,form);assert.equal(form.elements.simulationAmount.value,'100');assert.equal(form.elements.debtInstallments.value,'12');form.elements.simulationMethod.value='pix';form.elements.simulationMethod.dispatchEvent(new w.Event('change',{bubbles:true}));form.elements.contractPaymentConfirmed.checked=true;form.elements.contractPaymentConfirmed.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes[0].body.data.amount,1200);assert.equal(writes[0].body.receiptData.gross,100);assert.equal(writes[0].body.payment.installments,12);assert.equal(writes[0].body.data.terms.type,'continuity');assert.equal(writes[0].body.data.terms.endOn,'2027-11-07');
 form.elements.simulationMethod.value='credit';form.elements.simulationMethod.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();assert.equal(form.elements.agreedPaymentMethod.value,'pix');assert.equal(form.elements.simulationInstallments.value,'12');assert.equal(form.elements.simulationAmount.value,'1200');form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes[1].body.data.terms.paymentMethod,'Pix da clínica');assert.equal(writes[1].body.receiptData.gross,1200);assert.equal(writes[1].body.receiptData.receiptPlan.installments,12);assert.deepEqual(Object.keys(writes[1].body.receiptData.receiptPlan.confirmations),[]);
});
test('contract fulfillment captures a real clinical date and materials without a second sale or payment payload',async t=>{
 const contract={id:contractId,kind:'contract',version:1,data:{title:'Procedimento contratado',procedureKey:'botox',amount:450,contractedOn:'2026-11-06',chartData:{name:'Procedimento contratado'},status:'active'}},{w,d,chart,writes}=await chartSetup(t,{entries:[contract]});d.body.insertAdjacentHTML('beforeend',chart.contracts());assert.match(d.querySelector('[data-chart-contract-record]').textContent,/Aguardando atendimento/);assert.equal(d.querySelector('.chart-session-record'),null);d.querySelector('[data-chart-contract-perform]').click();const form=d.querySelector('#chart-contract-perform-form');assert.equal(form.elements.performedOn.max,'2026-11-07');form.elements.product.value='Material fictício';form.elements.notes.value='Realização fictícia';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes[0].action,'patient-chart-contract-perform');assert.equal(writes[0].body.id,contractId);assert.equal(writes[0].body.version,1);assert.equal(writes[0].body.procedure.performedOn,'2026-11-07');assert.equal(writes[0].body.receiptData,undefined);assert.equal(writes[0].body.procedure.receiptData,undefined);assert.equal(writes[0].body.procedure.chartData.product,'Material fictício');
});
test('a partial collection sends actual amount and optional remaining debt terms without incrementing paidCount',async t=>{
 const finance={installments:[{id:ledgerId,version:4,nextAmount:450,nextNumber:1,nextLabel:'1ª de 1',nextDueOn:'2026-11-07',balance:450,data:{personId,description:'Dívida fictícia',total:450,installments:1,paidCount:0}}]},{w,d,chart,writes}=await chartSetup(t,{finance});d.body.insertAdjacentHTML('beforeend',chart.payments());d.querySelector('[data-chart-pay]').click();const form=d.querySelector('#chart-payment-form');form.elements.paymentMethod.value='Pix';form.elements.paymentMethod.dispatchEvent(new w.Event('change',{bubbles:true}));form.elements.gross.value='300';form.elements.net.value='300';form.elements.receiptReceived.value='received';form.elements.receiptReceived.dispatchEvent(new w.Event('change',{bubbles:true}));form.elements.replanBalance.checked=true;form.elements.remainingInstallments.value='2';form.elements.remainingFirstDueOn.value='2026-12-07';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes[0].action,'finance-payment');assert.equal(writes[0].body.amount,300);assert.equal(writes[0].body.version,4);assert.equal(writes[0].body.data,undefined);assert.equal(writes[0].body.replan.installments,2);assert.equal(writes[0].body.replan.firstDueOn,'2026-12-07');
});
test('each individual draft protocol saves only its own planning details and keeps the exact installment link',async t=>{
 const protocol={id:contractId,kind:'planning',version:3,data:{mode:'custom-protocol',title:'Protocolo personalizado',status:'draft',items:[],installmentId:ledgerId}},finance={installments:[{id:ledgerId,version:2,data:{personId,total:450,context:{type:'protocol',id:contractId}},balance:150}]},{w,d,chart,writes}=await chartSetup(t,{entries:[protocol],finance});d.body.insertAdjacentHTML('beforeend',chart.contracts());const card=d.querySelector('[data-custom-protocol="'+contractId+'"]');assert.match(card.textContent,/Preencher protocolo/);card.querySelector('[data-chart-custom-protocol]').click();const form=d.querySelector('#chart-custom-protocol-form');form.elements.sessionCount.value='3';form.elements.status.value='planned';form.querySelector('[data-custom-add-item]').click();const line=form.querySelector('[data-custom-item]');await settle();line.querySelector('[data-offer-catalog]').value='manual';line.querySelector('[data-offer-catalog]').dispatchEvent(new w.Event('change',{bubbles:true}));line.querySelector('[name="name"]').value='Etapa personalizada';line.querySelector('[name="quantity"]').value='2';line.querySelector('[name="itemSessions"]').value='3';line.querySelector('[name="itemFrequency"]').value='15';line.querySelector('[name="itemProduct"]').value='Material específico da paciente';form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));assert.equal(writes[0].action,'patient-chart-save');assert.equal(writes[0].body.id,contractId);assert.equal(writes[0].body.version,3);assert.equal(writes[0].body.personId,personId);assert.equal(writes[0].body.data.installmentId,ledgerId);assert.equal(writes[0].body.data.items[0].product,'Material específico da paciente');assert.equal(writes[0].body.data.items[0].frequencyDays,15);assert.equal(writes[0].body.receiptData,undefined);assert.equal(writes[0].body.data.performedOn,undefined);
});

test('a proposal contracts its exact discounted item with an editable negotiated total and no automatic receipt',async t=>{
 const proposalId='30000000-0000-4000-8000-000000000004',lineId='30000000-0000-4000-8000-000000000005',pricing={catalogId:'programa',name:item.name,listPrice:450,unitPrice:420,agreedPrice:420,priceOverride:true,discountType:'percent',discountValue:0,finalPrice:420,sessions:8,isCombo:true,source:'clinic-catalog',catalogType:'combo',procedureKey:'hair'},proposal={id:proposalId,kind:'budget',version:6,data:{mode:'proposal',title:'Proposta registrada',status:'approved',presentedOn:'2026-11-06',discountType:'percent',discountValue:10,installments:3,items:[{id:lineId,name:item.name,procedureKey:'hair',quantity:2,unitPrice:420,status:'pending',pricing}]}},{w,d,chart,writes}=await chartSetup(t,{entries:[proposal]});
 d.body.insertAdjacentHTML('beforeend',chart.proposals());d.querySelector('[data-chart-proposal-contract]').click();await settle();const form=d.querySelector('#chart-contract-form');assert(form);await form._procedurePricing.ready;assert.equal(form.elements.contractedOn.value,'');form.elements.contractedOn.value='2026-11-07';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(form.elements.amount.value,'756');assert.equal(form.elements.chartName.value,item.name);assert.equal(form.elements.sessionCount.value,'16');assert.equal(form.elements.protocolInstallments.value,'3');assert.equal(form.elements.debtInstallments.value,'3');assert.equal(form.elements.procedureKey.value,'hair');assert.equal(form.elements.pricingCatalogId.disabled,true);assert.equal(form.elements.quantity.readOnly,true);assert.equal(form.elements.sessionCount.readOnly,true);assert.equal(form.elements.protocolKind.disabled,true);assert.equal(form.elements.amount.readOnly,false);form.elements.amount.value='730';form.elements.amount.dispatchEvent(new w.Event('input',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));assert.equal(writes.length,1);const {action,body}=writes[0];assert.equal(action,'patient-chart-proposal-contract');assert.equal(body.id,proposalId);assert.equal(body.version,6);assert.equal(body.itemId,lineId);assert.equal(body.data.amount,730);assert.equal(body.data.chartData.pricing.finalPrice,730);assert.equal(body.data.chartData.pricing.listPrice,900);assert.equal(body.data.chartData.sessionCount,16);assert.equal(body.receiptData,undefined);assert.equal(body.procedure,undefined);
});

test('an individual protocol uses the shared catalogue without taking ownership of its linked financial price',async t=>{
 const protocol={id:contractId,kind:'planning',version:2,data:{mode:'custom-protocol',title:'Protocolo personalizado',status:'draft',items:[],installmentId:ledgerId}},{w,d,chart,writes}=await chartSetup(t,{entries:[protocol]});d.body.insertAdjacentHTML('beforeend',chart.contracts());d.querySelector('[data-chart-custom-protocol="'+contractId+'"]').click();const form=d.querySelector('#chart-custom-protocol-form');form.querySelector('[data-custom-add-item]').click();await settle();await settle();const line=form.querySelector('[data-offer-line]');assert.equal(line.querySelector('[name="unitPrice"]'),null);const select=line.querySelector('[data-offer-catalog]');select.value='programa';select.dispatchEvent(new w.Event('change',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));const body=writes[0].body;assert.equal(body.data.items[0].catalogId,'programa');assert.equal(body.data.items[0].procedureKey,'hair');assert.equal(body.data.items[0].pricing.listPrice,450);assert.equal(body.data.items[0].unitPrice,undefined);assert.equal(body.data.amount,undefined);assert.equal(body.data.installmentId,ledgerId);assert.equal(body.receiptData,undefined);
});

test('a club proposed with a discount preserves its annual type and twelve debt installments before any attendance',async t=>{
 const proposalId='30000000-0000-4000-8000-000000000004',lineId='30000000-0000-4000-8000-000000000005',annual={...item,id:'annual-skin',name:'Clube da Pele em Dia',type:'annual-club',clubKind:'skin',price:1200,sessions:null},pricing={catalogId:annual.id,name:annual.name,listPrice:1200,unitPrice:1200,agreedPrice:1200,priceOverride:false,discountType:'percent',discountValue:0,finalPrice:1200,sessions:null,isCombo:true,source:'clinic-catalog',catalogType:'annual-club',clubKind:'skin',procedureKey:'cleansing'},proposal={id:proposalId,kind:'budget',version:2,data:{mode:'proposal',title:'Proposta do clube',status:'approved',presentedOn:'2026-11-06',discountType:'percent',discountValue:10,items:[{id:lineId,name:annual.name,procedureKey:'cleansing',quantity:1,unitPrice:1200,status:'pending',catalogType:'annual-club',clubKind:'skin',pricing}]}},{d,chart,w,writes}=await chartSetup(t,{entries:[proposal],catalog:[annual]});
 d.body.insertAdjacentHTML('beforeend',chart.proposals());d.querySelector('[data-chart-proposal-contract]').click();await settle();const form=d.querySelector('#chart-contract-form');await form._procedurePricing.ready;assert.equal(form.elements.contractedOn.value,'');form.elements.contractedOn.value='2026-11-07';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(form.elements.amount.value,'1080');assert.equal(form.elements.protocolKind.value,'annual-skin');assert.equal(form.elements.protocolKind.disabled,true);assert.equal(form.elements.sessionCount.value,'');assert.equal(form.elements.protocolInstallments.value,'12');form.elements.contractedOn.value='2026-11-06';form.elements.contractedOn.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.protocolStartOn.value='2026-11-07';form.elements.protocolStartOn.dispatchEvent(new w.Event('input',{bubbles:true}));form.elements.protocolEndOn.value='2027-10-02';form.elements.protocolEndOn.dispatchEvent(new w.Event('input',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));const body=writes[0].body;assert.equal(body.data.contractedOn,'2026-11-06');assert.equal(body.data.chartData.protocol.type,'annual-club');assert.equal(body.data.chartData.protocol.clubKind,'skin');assert.equal(body.data.chartData.protocol.startOn,'2026-11-07');assert.equal(body.data.chartData.protocol.endOn,'2027-10-02');assert.equal(body.payment.installments,12);assert.equal(body.receiptData,undefined);assert.equal(body.procedure,undefined);
});

test('documents omit an empty second planning workflow and retain existing loose notes and readable proposal history',async t=>{
 const x=await chartSetup(t);assert.equal(x.chart.planningDocuments(),'');assert.equal(x.chart.historyTitle({kind:'chart:proposal-contract'}),'Item do orçamento contratado');const old={id:contractId,kind:'planning',version:2,data:{title:'Orientação anterior',scheduledOn:'2026-12-10',status:'planned',notes:'Anotação clínica preservada'}},y=await chartSetup(t,{entries:[old]});assert.match(y.chart.planningDocuments(),/Orientação anterior/);assert.match(y.chart.planningDocuments(),/data-chart-planning/);assert.doesNotMatch(y.chart.planningDocuments(),/Novo orçamento/);
});

test('grouped proposal opens multiple receipt, calculates the card balance and submits one sale',async t=>{
 const proposalId='30000000-0000-4000-8000-000000000004';
 const items=[['30000000-0000-4000-8000-000000000005',400],['30000000-0000-4000-8000-000000000006',600],['30000000-0000-4000-8000-000000000007',200]].map(([id,unitPrice],i)=>({id,name:'Procedimento teste '+i,procedureKey:'other',quantity:1,unitPrice,status:'pending'}));
 const proposal={id:proposalId,kind:'budget',version:6,data:{mode:'proposal',title:'Orçamento de teste',status:'approved',presentedOn:'2026-11-06',items}};
 const {w,d,chart,writes}=await chartSetup(t,{entries:[proposal]});
 const trigger=d.createElement('div');trigger.innerHTML=chart.proposals();d.querySelector('#editor').append(trigger);trigger.querySelector('[data-chart-proposal-group]').click();
 const choose=d.querySelector('#chart-proposal-group-form');assert(choose);
 [...choose.querySelectorAll('[name="approvedItem"]')].slice(0,2).forEach(e=>e.checked=true);
 choose.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 const form=d.querySelector('#chart-contract-form');assert(form);form.elements.contractedOn.value='2026-11-07';chooseAgreedPayment(w,form,'multiple');
 assert.equal(form.querySelector('[data-contract-split]').hidden,false);
 const [left,right]=form.querySelectorAll('[data-contract-split-part]'),part=(scope,name)=>scope.querySelector('[name="'+name+'"]');
 part(left,'gross').value='300';part(left,'gross').dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(part(right,'gross').value,'700');part(right,'receiptInstallments').value='4';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes.length,0);
 part(left,'receiptReceived').value='received';part(left,'receiptReceived').dispatchEvent(new w.Event('change',{bubbles:true}));
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(writes.length,1,d.querySelector('#rel-editor-error').textContent);
 const {action,body}=writes[0];assert.equal(action,'patient-chart-proposal-group');assert.equal(body.id,proposalId);
 assert.deepEqual(Array.from(body.itemIds),items.slice(0,2).map(e=>e.id));assert.equal(body.data.amount,1000);
 assert.equal(body.receiptData.gross,300);assert.equal(body.receiptData.paymentMethod,'Pix');assert.equal(body.receiptData.receiptPlan.confirmations[1],'2026-11-07');
 assert.equal(body.additionalReceipts[0].gross,700);assert.equal(body.additionalReceipts[0].receiptPlan.installments,4);assert.deepEqual(Object.keys(body.additionalReceipts[0].receiptPlan.confirmations),[]);
});

test('Contratos e pagamentos: botão visível ao lado da contratação cancelada, confirmação única e exclusão sem exigir motivo ou versão',async t=>{
 const cancelled={id:contractId,kind:'contract',version:3,data:{title:'Contratação cadastrada errado',status:'cancelled',amount:145,contractedOn:'2026-11-06'}};
 const {w,d,chart,writes}=await chartSetup(t,{entries:[cancelled]});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 const row=d.querySelector('[data-chart-contract-record="'+contractId+'"]');
 assert.match(row.textContent,/Editar contratação/);
 const button=row.querySelector('[data-chart-delete-contract]');
 assert.equal(button.textContent,'Excluir');
 button.click();
 assert.equal(writes.length,0);
 const form=d.querySelector('#chart-delete-contract-form');
 assert.match(form.textContent,/Tem certeza/);
 assert.equal(form.querySelectorAll('input,select,textarea').length,0);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-remove-contract');
 assert.deepEqual(Object.keys(writes[0].body).sort(),['id','personId','requestId']);
 assert.equal(writes[0].body.id,contractId);
});

test('Clube do Botox: três sessões no orçamento mantêm uma unidade e o preço original',async t=>{
 const annual={...item,id:'annual-botox',name:'Clube do Botox',type:'annual-club',clubKind:'botox',price:2640,sessions:null,procedureKey:'botox'};
 const {w,d,chart,writes}=await chartSetup(t,{catalog:[annual]});
 d.body.insertAdjacentHTML('beforeend',chart.proposals());d.querySelector('[data-chart-budget]').click();await settle();
 const form=d.querySelector('#chart-proposal-form'),line=form.querySelector('[data-offer-line]'),catalog=line.querySelector('[data-offer-catalog]');
 catalog.value=annual.id;catalog.dispatchEvent(new w.Event('change',{bubbles:true}));
 const count=line.querySelector('[name="offerSessions"]');assert.equal(count.disabled,false);
 count.value='3';count.dispatchEvent(new w.Event('input',{bubbles:true}));
 form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
 assert.equal(writes.length,1);const offer=writes[0].body.data.items[0];assert.equal(offer.quantity,1);assert.equal(offer.unitPrice,2640);assert.equal(offer.pricing.sessions,3);
});
test('editar parcelamento permite corrigir a forma combinada sem registrar entrada',async t=>{
 const finance={installments:[{id:ledgerId,version:4,balance:2640,data:{personId,description:'Clube do Botox',saleDate:'2026-11-07',firstDueOn:'2026-12-07',downPayment:0,total:2640,installments:12,paidCount:0,context:{type:'contract',id:contractId}}}]};
 const {w,d,chart,writes}=await chartSetup(t,{finance,contexts:[{type:'contract',id:contractId,personId,label:'Clube do Botox'}]});d.body.insertAdjacentHTML('beforeend',chart.payments());d.querySelector('[data-chart-installment="'+ledgerId+'"]').click();
 await settle();const form=d.querySelector('#chart-installment-form');assert(form.elements.plannedPaymentMethod); assert.equal(form.elements.contextId.value,'contract:'+contractId,form.elements.contextId.outerHTML+' '+d.querySelector('#rel-editor-error').textContent);
 form.elements.plannedPaymentMethod.value='Pix';form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
 assert.equal(writes.length,1,d.querySelector('#rel-editor-error').textContent);assert.equal(writes[0].action,'finance-save');assert.equal(writes[0].body.data.plannedPaymentMethod,'Pix');assert.equal(writes[0].body.data.installments,12);assert.equal(writes[0].body.receiptData,undefined);
});


test('editar parcelamento com mudança de valor pede confirmação e envia o novo cronograma',async t=>{
 const finance={installments:[{id:ledgerId,version:4,balance:135,totalReceived:1605,data:{personId,description:'Plano fictício',saleDate:'2026-01-16',firstDueOn:'2026-01-16',downPayment:0,total:1740,installments:12,paidCount:11,installmentValueOverride:155,context:{type:'contract',id:contractId}}}]};
 const {w,d,chart,writes}=await chartSetup(t,{finance,contexts:[{type:'contract',id:contractId,personId,label:'Plano fictício'}]});
 d.body.insertAdjacentHTML('beforeend',chart.payments());
 d.querySelector('[data-chart-installment="'+ledgerId+'"]').click();
 await settle();
 const form=d.querySelector('#chart-installment-form');
 assert(form);
 form.elements.newInstallmentValue.value='155';
 form.elements.newInstallmentValue.dispatchEvent(new w.Event('input',{bubbles:true}));
 form.elements.newInstallmentFrom.value='7';
 form.elements.newInstallmentFrom.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(form.elements.total.value,'1800');
 assert.match(form.querySelector('[data-value-change-preview]').textContent,/Novo total 1800 · pago 1645 · saldo 155 \(antes: total 1740 · saldo 135\)/);
 form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
 await settle();
 assert.equal(writes.length,0);
 const dialog=d.querySelector('.confirm-dialog');
 assert(dialog);
 assert.match(dialog.textContent,/Mensalidade a partir da 7ª parcela/);
 assert.match(dialog.textContent,/145 → 155/);
 assert.match(dialog.textContent,/Valor total/);
 dialog.querySelector('[data-confirm-ok]').click();
 await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'finance-save');
 assert.equal(writes[0].body.adjustTerms,true);
 assert.equal(writes[0].body.data.total,1800);
 assert.deepEqual(structuredClone(writes[0].body.data.installmentValueChanges),[{fromNumber:7,value:155,on:'2026-11-07'}]);
 assert.equal(writes[0].body.data.installmentValueOverride,null);
});
test('editar parcelamento exibe antecipacao e taxa, calcula e envia somente a condicao prevista',async t=>{
 const finance={installments:[{id:ledgerId,version:4,balance:2640,data:{personId,description:'Clube ficticio',saleDate:'2026-11-07',firstDueOn:'2026-12-07',downPayment:0,total:2640,installments:12,paidCount:0,context:{type:'contract',id:contractId}}}]};
 const {w,d,chart,writes}=await chartSetup(t,{finance,contexts:[{type:'contract',id:contractId,personId,label:'Clube ficticio'}]});
 d.body.insertAdjacentHTML('beforeend',chart.payments());d.querySelector('[data-chart-installment="'+ledgerId+'"]').click();await settle();
 const f=d.querySelector('#chart-installment-form'),change=(k,v)=>{f.elements[k].value=v;f.elements[k].dispatchEvent(new w.Event('change',{bubbles:true}));};
 assert(f.querySelector('[data-planned-card]').hidden);change('plannedPaymentMethod','Cartão de crédito');assert(!f.querySelector('[data-planned-card]').hidden);
 change('plannedCardMode','monthly');change('plannedCardOption','credit');assert.equal(f.elements.plannedCardPercent.value,'4');assert.match(f.querySelector('[data-planned-card-preview]').textContent,/105,60/);
 change('plannedCardMode','advance');change('plannedCardPercent','5');change('plannedCardFixed','2');
 f.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));assert.equal(writes.length,1);const body=structuredClone(writes[0].body);assert.deepEqual(body.data.plannedCard,{mode:'advance',percent:5,fixed:2});assert.equal(body.receiptData,undefined);assert.equal(body.data.paidCount,0);assert.equal(body.data.total,2640);
 finance.installments[0].data={...finance.installments[0].data,...body.data};await chart.load(personId);d.querySelector('[data-chart-installment="'+ledgerId+'"]').click();await settle();
 const reopened=d.querySelector('#chart-installment-form');assert.equal(reopened.elements.plannedCardMode.value,'advance');assert.equal(reopened.elements.plannedCardPercent.value,'5');assert.equal(reopened.elements.plannedCardFixed.value,'2');
});

test('ciclo travado do clube mostra o aviso e registra com confirmação sem confirmar pagamento',async t=>{
 const clubId='30000000-0000-4000-8000-000000000010';
 const plan=validateBotoxClub({mode:'botox-club',plan:'4-month',startOn:'2026-01-10',paidBaseline:4,linkedPaidBaseline:0});
 const entries=[{id:clubId,kind:'planning',version:1,data:plan}];
 const {w,d,chart,writes}=await chartSetup(t,{entries,chartState:{botoxClub:botoxClubSummary(entries)}});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 const locked=d.querySelector('[data-chart-botox-register="2"]');
 assert(locked);
 assert.match(locked.textContent,/Registrar atendimento/);
 assert.match(d.body.textContent,/Faltam 4 parcelas/);
 locked.click();await settle();
 const form=d.querySelector('#chart-appointment-form');
 assert(form);
 form.elements.scheduledOn.value='2026-12-09';
 form.elements.scheduledTime.value='10:00';
 form.elements.status.value='completed';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-save');
 assert.equal(writes[0].body.data.botoxClubId,clubId);
 assert.equal(writes[0].body.data.botoxClubCycle,2);
 assert.equal(writes[0].body.data.status,'completed');
 assert.equal(writes[0].body.data.confirmOpenInstallment,true);
});

test('fim da vigência do clube pode ser informado no formulário e é salvo no plano',async t=>{
 const clubId='30000000-0000-4000-8000-000000000012';
 const plan=validateBotoxClub({mode:'botox-club',plan:'4-month',startOn:'2026-08-03',paidBaseline:12,linkedPaidBaseline:0});
 const entries=[{id:clubId,kind:'planning',version:1,data:plan}];
 const {w,d,chart,writes}=await chartSetup(t,{entries,chartState:{botoxClub:botoxClubSummary(entries)}});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 d.querySelector('[data-chart-botox-club]').click();await settle();
 const form=d.querySelector('#chart-botox-club-form');
 assert(form);
 assert.equal(form.elements.clubEndOn.value,'');
 assert.match(d.querySelector('[data-club-end-preview]').textContent,/2027-08-03/);
 form.elements.clubEndOn.value='2026-12-31';
 form.elements.clubEndOn.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.match(d.querySelector('[data-club-end-preview]').textContent,/2026-12-31/);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-save');
 assert.equal(writes[0].body.data.endOn,'2026-12-31');
});

test('plano com fim de vigência explícito abre o formulário com a data preenchida',async t=>{
 const clubId='30000000-0000-4000-8000-000000000013';
 const plan=validateBotoxClub({mode:'botox-club',plan:'4-month',startOn:'2026-08-03',endOn:'2026-12-31',paidBaseline:12,linkedPaidBaseline:0});
 const entries=[{id:clubId,kind:'planning',version:1,data:plan}];
 const {w,d,chart,writes}=await chartSetup(t,{entries,chartState:{botoxClub:botoxClubSummary(entries)}});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 assert.match(d.body.textContent,/03\/08\/2026 a 31\/12\/2026|2026-08-03 a 2026-12-31/);
 d.querySelector('[data-chart-botox-club]').click();await settle();
 const form=d.querySelector('#chart-botox-club-form');
 assert(form);
 assert.equal(form.elements.clubEndOn.value,'2026-12-31');
 assert.match(d.querySelector('[data-club-end-preview]').textContent,/2026-12-31/);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes[0].body.data.endOn,'2026-12-31');
});

test('contrato com mensalidade em aberto mostra Registrar mesmo assim e pede confirmação sem criar pagamento',async t=>{
 const ledgerId='30000000-0000-4000-8000-000000000011';
 const row={targetType:'ledger',targetId:ledgerId,targetVersion:1,controlVersion:0,controlId:null,title:'Clube do Botox',club:'botox',contractType:'continuity',total:1740,paid:0,balance:1740,cash:0,paidInstallments:0,release:'installments',every:6,count:2,used:0,unlocked:0,available:0,next:6,paidInFullByCard:false,receipts:[],items:[{id:'botox',name:'Botox',quantity:2,used:0,unlocked:0,available:0}],uses:[],procedureIds:[],historyReviewed:true,checks:[],startOn:'2026-01-15',endOn:'2027-01-15',purchaseOn:'2026-01-15',ledgerId:null};
 const {w,d,chart,writes}=await chartSetup(t,{chartState:{contractControl:{contracts:[row],unlinkedVisits:[]}}});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 const open=d.querySelector('[data-chart-control-use-open="0"]');
 assert(open);
 assert.match(open.textContent,/Registrar mesmo assim/);
 assert.equal(d.querySelector('[data-chart-control-use="0"]'),null);
 open.click();await settle();
 const form=d.querySelector('#chart-contract-session-form');
 assert(form);
 // Limpeza das observações (dez/2026): o aviso explicativo saiu do
 // formulário; a confirmação ("Tem certeza que deseja registrar?")
 // continua no modal.
 assert.doesNotMatch(form.textContent,/O registro vai pedir confirmação/);
 form.elements.performedOn.value='2026-11-07';
 form.elements.notes.value='Sessão fictícia com mensalidade em aberto';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-contract-session');
 assert.equal(writes[0].body.mode,'record');
 assert.equal(writes[0].body.itemId,'botox');
 assert.equal(writes[0].body.confirmOpenInstallment,true);
 assert.equal(writes[0].body.amount,undefined);
 assert.equal(writes[0].body.receiptData,undefined);
 assert.equal(writes[0].body.payment,undefined);
});

test('contrato com liberação não confirmada e saldo em aberto mostra Registrar mesmo assim e confirma no envio (caso Gisele)',async t=>{
 // Gisele em 10/12/2026: liberação "não confirmada" (available nulo) e
 // 12ª parcela de R$ 155 em aberto. O aviso não pode depender de
 // available===0, senão nunca dispara neste caso.
 const ledgerId='30000000-0000-4000-8000-000000000011';
 const row={targetType:'contract',targetId:contractId,targetVersion:1,controlVersion:0,controlId:null,title:'Glow 365 · Clube do Botox',club:'botox',contractType:'continuity',total:1800,paid:1645,balance:155,cash:1645,paidInstallments:11,release:'unconfirmed',every:null,count:2,used:1,unlocked:null,available:null,next:null,paidInFullByCard:false,ledgerBalance:155,ledgerId,receipts:[],items:[{id:'botox',name:'Botox',quantity:2,used:1,unlocked:null,available:null}],uses:[],procedureIds:[],historyReviewed:true,checks:[],startOn:'2026-01-16',endOn:'2027-01-16',purchaseOn:'2026-01-16'};
 const {w,d,chart,writes}=await chartSetup(t,{chartState:{contractControl:{contracts:[row],unlinkedVisits:[]}}});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 const open=d.querySelector('[data-chart-control-use-open="0"]');
 assert(open);
 assert.match(open.textContent,/Registrar mesmo assim/);
 assert.equal(d.querySelector('[data-chart-control-use="0"]'),null);
 open.click();await settle();
 const form=d.querySelector('#chart-contract-session-form');
 assert(form);
 form.elements.performedOn.value='2026-11-07';
 form.elements.notes.value='Sessão fictícia com liberação não confirmada e mensalidade em aberto';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-contract-session');
 assert.equal(writes[0].body.mode,'record');
 assert.equal(writes[0].body.itemId,'botox');
 assert.equal(writes[0].body.confirmOpenInstallment,true);
 assert.equal(writes[0].body.amount,undefined);
});

test('registrar atendimento realizado com saldo em aberto pede confirmação sem criar pagamento',async t=>{
 const contract={id:contractId,kind:'contract',version:1,data:{title:'Procedimento contratado',procedureKey:'botox',amount:1800,contractedOn:'2026-01-16',chartData:{name:'Procedimento contratado'},status:'active'}};
 const finance={installments:[{id:ledgerId,version:4,balance:155,data:{personId,chartContractId:contractId,description:'Parcelamento fictício',total:1800,installments:12,paidCount:11,firstDueOn:'2026-01-16'}}]};
 const {w,d,chart,writes}=await chartSetup(t,{entries:[contract],finance});
 d.body.insertAdjacentHTML('beforeend',chart.contracts());
 d.querySelector('[data-chart-contract-perform]').click();
 const form=d.querySelector('#chart-contract-perform-form');
 assert(form);
 form.elements.notes.value='Realização fictícia com mensalidade em aberto';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 assert.equal(writes.length,1);
 assert.equal(writes[0].action,'patient-chart-contract-perform');
 assert.equal(writes[0].body.id,contractId);
 assert.equal(writes[0].body.confirmOpenInstallment,true);
 assert.equal(writes[0].body.receiptData,undefined);
 assert.equal(writes[0].body.procedure.receiptData,undefined);
});
