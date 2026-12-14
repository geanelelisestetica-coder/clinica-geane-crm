import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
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
function rowCells(host,name){for(const row of host.querySelectorAll('.planning-table tbody tr')){const cells=[...row.querySelectorAll('td')].map(cell=>cell.textContent.trim());if(cells[0]?.includes(name))return cells;}return null;}

test('a tela principal do planejamento mostra planejado, contratado, realizado e os dois saldos por procedimento',async t=>{
 const {host}=await chartSetup(t);
 assert.match(host.textContent,/Rejuvenescimento Global/);
 assert.match(host.textContent,/Planejamento Clínico/);
 assert.match(host.textContent,/Em execução/);
 const mandibular=rowCells(host,'Preenchimento mandibular');
 assert.deepEqual(mandibular.slice(1,6),['4 mL','2 mL','1 mL','1 mL','2 mL']);
 const malar=rowCells(host,'Preenchimento malar');
 assert.deepEqual(malar.slice(1,6),['2 mL','0 mL','0 mL','0 mL','2 mL']);
 const lumina=rowCells(host,'Protocolo Lumina Skin');
 assert.deepEqual(lumina.slice(1,6),['4 sessões','0 sessões','0 sessões','0 sessões','4 sessões']);
 assert.match(host.textContent,/Gerenciar contratação/);
 assert.match(host.textContent,/Créditos disponíveis: 300/);
});

test('as três áreas do planejamento abrem em telas próprias a partir da navegação',async t=>{
 const {d,host,render}=await chartSetup(t);
 host.querySelector('[data-chart-planning-view="proposals"]').click();await settle();render();
 assert.match(host.textContent,/Propostas e Negociações/);
 assert.match(host.textContent,/Rejuvenescimento Global — proposta apresentada/);
 assert.match(host.textContent,/Apresentado/);
 host.querySelector('[data-chart-planning-view="history"]').click();await settle();render();
 assert.match(host.textContent,/Histórico de Planejamentos/);
 assert.match(host.textContent,/Rejuvenescimento Global/);
 host.querySelector('[data-chart-planning-view="landing"]').click();await settle();render();
 assert.match(host.textContent,/Planejamento atual/);
});

test('a negociação de proposta congelada cria uma nova proposta com planItemId e sem os itens já contratados',async t=>{
 const {w,d,host,render,writes}=await chartSetup(t);
 host.querySelector('[data-chart-planning-view="proposals"]').click();await settle();render();
 host.querySelector('[data-chart-planning-view="negotiate"][data-proposal-id]').click();await settle();render();
 const form=d.querySelector('#chart-planning-negotiate-form');assert(form);
 const lines=[...form.querySelectorAll('.planning-neg-line')];assert.equal(lines.length,4);
 const malar=lines.find(line=>line.dataset.planItemId===planItems[1].id);
 assert.equal(malar.querySelector('[name="quantity"]').value,'1');
 assert.equal(malar.querySelector('[name="quantity"]').max,'2');
 malar.querySelector('[name="quantity"]').value='2';malar.querySelector('[name="quantity"]').dispatchEvent(new w.Event('input',{bubbles:true}));await settle();
 assert.equal(malar.querySelector('[data-line-total]').textContent,'3780');
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 assert.equal(writes.length,1);const {action,body}=writes[0];
 assert.equal(action,'patient-chart-save');assert.equal(body.kind,'budget');assert.equal(body.data.mode,'proposal');assert.equal(body.data.planId,planId);assert.equal(body.id,undefined);
 assert.equal(body.data.items.length,2);
 const savedMalar=body.data.items.find(item=>item.planItemId===planItems[1].id);
 assert.equal(savedMalar.quantity,2);assert.equal(savedMalar.unitPrice,1890);
 assert.equal(body.data.items.some(item=>item.contractId),false);
 assert.equal(body.data.discountType,'percent');assert.equal(body.data.discountValue,5);
});

test('a personalização agrupa procedimentos sob nome comercial e salva apresentação e grupos',async t=>{
 const {w,d,host,render,writes}=await chartSetup(t);
 host.querySelector('[data-chart-planning-view="proposals"]').click();await settle();render();
 host.querySelector('[data-chart-planning-view="customize"]').click();await settle();render();
 const form=d.querySelector('#chart-planning-customize-form');assert(form);
 assert.match(d.querySelector('[data-planning-preview]').textContent,/Rejuvenescimento Global — proposta apresentada/);
 form.elements.commercialTitle.value='Rejuvenescimento Global — seu plano';
 form.elements.commercialTitle.dispatchEvent(new w.Event('input',{bubbles:true}));await settle();
 assert.match(d.querySelector('[data-planning-preview]').textContent,/Rejuvenescimento Global — seu plano/);
 form.querySelector('[data-planning-group-add]').click();await settle();
 const group=form.querySelector('.planning-group');
 group.querySelector('[name="groupName"]').value='Reestruturação facial';
 group.querySelector('[name="groupName"]').dispatchEvent(new w.Event('input',{bubbles:true}));
 for(const id of [proposalItems[0].id,proposalItems[2].id]){const check=group.querySelector(`[name="groupItem"][value="${id}"]`);check.checked=true;check.dispatchEvent(new w.Event('change',{bubbles:true}));}
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 assert.equal(writes.length,1);const {action,body}=writes[0];
 assert.equal(action,'patient-chart-save');assert.equal(body.id,proposalId);assert.equal(body.version,2);
 assert.equal(body.data.groups.length,1);assert.equal(body.data.groups[0].name,'Reestruturação facial');
 assert.deepEqual(JSON.parse(JSON.stringify(body.data.groups[0].itemIds)),[proposalItems[0].id,proposalItems[2].id]);
 assert.equal(body.data.presentation.commercialTitle,'Rejuvenescimento Global — seu plano');
 assert.equal(body.data.presentation.hideMl,true);
});

test('a revisão compara recomendado e contratado, sugere a cláusula parcial e abre o contrato em grupo com as condições da proposta',async t=>{
 const {w,d,host,render,writes}=await chartSetup(t);
 host.querySelector('[data-chart-planning-view="proposals"]').click();await settle();render();
 host.querySelector('[data-chart-planning-view="review"]').click();await settle();render();
 assert.match(host.textContent,/parcial/);
 assert.match(host.textContent,/optou por contratar apenas parte/);
 const form=d.querySelector('#chart-planning-review-form');assert(form);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();await settle();
 assert.equal(writes.length,1);assert.equal(writes[0].action,'patient-chart-save');
 assert.match(writes[0].body.data.partialClause,/optou por contratar apenas parte/);
 const contractForm=d.querySelector('#chart-contract-form');assert(contractForm);
 assert.equal(contractForm.elements.amount.value,'5177.5');
 assert.equal(contractForm.elements.debtInstallments.value,'2');
 assert.equal(contractForm.elements.agreedPaymentMethod.value,'pix');
 assert.equal(contractForm.elements.debtFirstDueOn.value,'2026-11-07');
});

test('gerenciar contratação converte saldo em crédito com revisão e confirmação explícita',async t=>{
 const {w,d,host,render,writes,apiCalls}=await chartSetup(t);
 host.querySelector('[data-chart-planning-view="manage"]').click();await settle();render();
 assert.match(host.textContent,/Gerenciar contratação/);
 assert.match(host.textContent,/Rejuvenescimento Global — mandíbula e lábios/);
 host.querySelector('[data-chart-planning-view="movement"][data-movement-type="convert-credit"]').click();await settle();render();
 const form=d.querySelector('#chart-planning-movement-form');assert(form);
 form.elements.itemId.value=proposalItems[2].id;form.elements.itemId.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 assert.equal(form.querySelector('[data-movement-unit-value]').textContent,'1700.5');
 assert.equal(form.querySelector('[data-movement-amount]').textContent,'1700.5');
 form.elements.reason.value='Paciente desistiu do restante';form.elements.reason.dispatchEvent(new w.Event('input',{bubbles:true}));
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();render();
 assert.match(host.textContent,/Confirmação da movimentação/);
 assert.match(host.textContent,/Conversão em crédito/);
 assert.match(host.textContent,/1700.5/);
 host.querySelector('[data-planning-confirm-movement]').click();await settle();await settle();
 const creditCall=apiCalls.find(call=>call.action==='finance-contract-credit');
 assert(creditCall);assert.equal(creditCall.body.credit.amount,1700.5);assert.equal(creditCall.body.id,ledgerId);
 const movement=writes.find(write=>write.body?.data?.mode==='contract-movement');
 assert(movement);assert.equal(movement.action,'patient-chart-save');
 assert.equal(movement.body.data.movementType,'convert-credit');
 assert.equal(movement.body.data.itemId,proposalItems[2].id);
 assert.equal(movement.body.data.quantity,1);assert.equal(movement.body.data.amount,1700.5);
 assert.equal(movement.body.data.targetId,contractId);
});

test('botão Adicionar procedimento do novo planejamento adiciona e remove linhas (Geane, 14/12/2026)',async t=>{
 const {d,host,render}=await chartSetup(t,{entries:[],chartState:{contractControl:{contracts:[],unlinkedVisits:[]}}});
 host.querySelector('[data-chart-planning-view="new"]').click();await settle();render();
 const form=d.querySelector('#chart-planning-new-form');assert(form);
 assert.equal(form.querySelectorAll('.planning-new-line').length,1);
 form.querySelector('[data-planning-new-add]').click();await settle();
 assert.equal(form.querySelectorAll('.planning-new-line').length,2);
 form.querySelector('[data-planning-new-add]').click();await settle();
 assert.equal(form.querySelectorAll('.planning-new-line').length,3);
 form.querySelector('[data-planning-new-remove]').click();await settle();
 assert.equal(form.querySelectorAll('.planning-new-line').length,2);
});
