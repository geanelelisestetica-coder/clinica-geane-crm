import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const script=await readFile('public/procedure-pricing-ui.js','utf8');
const source='https://painel-precificacao-geane.vercel.app/';
const items=[{id:'botox-full',name:'Botox full face',procedureKey:'botox',price:1500,sessions:null,isCombo:false,source},{id:'skin-combo',name:'Combo de pele',procedureKey:'peeling',price:1800,sessions:6,isCombo:true,source},{id:'unpriced',name:'Clube da pele',procedureKey:'other',price:null,sessions:null,isCombo:false,source}];
function setup({current,metadata={},api=async()=>({items,source,notice:'Preços da versão publicada do painel.'}),budget=false,lockedCatalog=false}={}){
 const dom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.structuredClone=structuredClone;w.eval(script);
 const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),field=(name,control)=>`<label class="rel-field"><span>${name}</span>${control}</label>`;
 d.body.innerHTML=`<form>${w.GeaneProcedurePricingUI.render({esc,field,current,metadata,budget})}<input name="amount" value="${current?.amount??''}"><select name="procedureKey"><option value="botox">Botox</option><option value="peeling">Peeling</option><option value="other">Outros</option></select><input name="chartName" value="${esc(metadata.name)}"><input name="quantity" value="${metadata.quantity??1}"><input name="sessionCount" value="${metadata.sessionCount??''}"><input name="chartIsCombo" type="checkbox" ${metadata.groupId?'checked':''}><select name="groupId"><option value="">Individual</option><option value="new">Novo combo</option></select><input name="newGroupName"><details class="procedure-clinical-details"><summary>Detalhes</summary></details><textarea name="notes"></textarea></form>`;
 const form=d.querySelector('form'),money=value=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value),binding=w.GeaneProcedurePricingUI.bind(form,{api,current,metadata,budget,lockedCatalog,money});
 const change=(name,value)=>{form.elements[name].value=value;form.elements[name].dispatchEvent(new w.Event('change',{bubbles:true}));},input=(name,value)=>{form.elements[name].value=value;form.elements[name].dispatchEvent(new w.Event('input',{bubbles:true}));};
 return {dom,w,d,form,binding,change,input};
}
test('catalogue fills exact procedure price and discounts without counting sessions as sales',async()=>{
 const t=setup();await t.binding.ready;t.change('pricingCatalogId','botox-full');assert.equal(t.form.elements.amount.value,'1500');assert.equal(t.form.elements.chartName.value,'Botox full face');assert.equal(t.form.elements.procedureKey.value,'botox');assert.equal(t.form.elements.amount.readOnly,false);
 assert.equal(t.form.elements.pricingDiscountType.value,'percent');t.change('pricingDiscountType','amount');t.input('pricingDiscount','100');assert.equal(t.form.elements.amount.value,'1400');t.change('pricingDiscountType','percent');t.input('pricingDiscount','10');assert.equal(t.form.elements.amount.value,'1350');assert.equal(t.binding.read().discountType,'percent');
 t.change('pricingCatalogId','skin-combo');assert.equal(t.form.elements.amount.value,'1800');assert.equal(t.form.elements.sessionCount.value,'6');assert.equal(t.form.elements.groupId.value,'new');assert.equal(t.form.elements.chartIsCombo.checked,true);assert.equal(t.binding.read().sessions,6);assert.equal(t.binding.read().isCombo,true);
 t.input('pricingDiscount','2000');assert.throws(()=>t.binding.read(),/desconto/);t.input('pricingDiscount','0');assert.equal(t.binding.read().finalPrice,1800);t.change('pricingCatalogId','botox-full');assert.equal(t.form.elements.groupId.value,'');assert.equal(t.form.elements.chartIsCombo.checked,false);
});
test('opening an existing snapshot preserves historical prices and sessions even after published prices change',async()=>{
 const saved={catalogId:'botox-full',name:'Botox contratado',listPrice:1200,discountType:'amount',discountValue:200,finalPrice:1000,sessions:4,isCombo:true,source};
 const t=setup({current:{amount:1000},metadata:{name:'Botox contratado',sessionCount:4,groupId:'old-combo',pricing:saved}});await t.binding.ready;assert.equal(t.form.elements.amount.value,'1000');assert.equal(t.form.elements.sessionCount.value,'4');assert.equal(t.form.elements.pricingDiscount.value,'200');assert.equal(t.binding.read().listPrice,1200);assert.equal(t.binding.read().finalPrice,1000);assert.equal(t.form.elements.chartName.value,'Botox contratado');
});
test('fractional percentage discounts round exact decimal cents',async()=>{
 const rows=[{...items[0],price:990},{...items[0],id:'skin',price:870}],t=setup({api:async()=>({items:rows,source})});await t.binding.ready;
 t.change('pricingCatalogId',rows[0].id);t.change('pricingDiscountType','percent');t.input('pricingDiscount','0.35');assert.equal(t.form.elements.amount.value,'986.53');
 t.change('pricingCatalogId','skin');t.change('pricingDiscountType','percent');t.input('pricingDiscount','0.25');assert.equal(t.form.elements.amount.value,'867.82');
});

test('negotiated base and final total remain editable while original list price and exact percentage stay preserved',async()=>{
 const t=setup();await t.binding.ready;t.change('pricingCatalogId','botox-full');assert.equal(t.form.elements.pricingDiscountType.value,'percent');assert.equal(t.form.elements.pricingUnitPrice.disabled,false);assert.equal(t.form.elements.pricingUnitPrice.readOnly,false);
 t.input('pricingUnitPrice','1400');t.input('pricingDiscount','10');assert.equal(t.form.elements.amount.value,'1260');assert.equal(t.binding.read().listPrice,1500);assert.equal(t.binding.read().unitPrice,1400);assert.equal(t.binding.read().priceOverride,true);
 t.input('amount','1234.56');assert.equal(t.form.elements.amount.value,'1234.56');assert.equal(t.binding.read().agreedPrice,1234.56);assert.equal(t.binding.read().finalPrice,1234.56);assert.equal(t.binding.read().discountValue,10);assert.equal(t.binding.read().unitPrice,1371.73);assert.equal(t.binding.read().listPrice,1500);
 t.input('pricingDiscount','100');assert.equal(t.form.elements.amount.value,'0');t.input('amount','1');assert.throws(()=>t.binding.read(),/100%/);t.input('pricingDiscount','0');assert.equal(t.form.elements.amount.validationMessage,'');assert.equal(t.binding.read().finalPrice,1371.73);
});

test('a quoted contract locks the source catalogue without repricing its aggregate negotiated amount or sessions',async()=>{
 const saved={catalogId:'skin-combo',name:'Combo contratado',listPrice:3600,unitPrice:3200,agreedPrice:2880,priceOverride:true,discountType:'amount',discountValue:320,finalPrice:2880,sessions:12,isCombo:true,source,catalogType:'combo'};let calls=0;
 const t=setup({current:{amount:2880},metadata:{name:'Combo contratado',quantity:2,sessionCount:12,groupId:'existing',pricing:saved},lockedCatalog:true,api:async()=>{calls++;return {items,source};}});await t.binding.ready;assert.equal(calls,0);assert.equal(t.form.elements.pricingCatalogId.disabled,true);assert.equal(t.form.elements.quantity.value,'2');assert.equal(t.form.elements.sessionCount.value,'12');
 t.input('amount','2800');assert.equal(t.binding.read().listPrice,3600);assert.equal(t.binding.read().unitPrice,3120);assert.equal(t.binding.read().finalPrice,2800);assert.equal(t.binding.read().sessions,12);assert.equal(t.form.elements.pricingCatalogId.value,'skin-combo');
});

test('manual new services default to assessment and explicit repricing keeps contracted sessions',async()=>{
 const manual=setup();await manual.binding.ready;manual.change('pricingCatalogId','manual');assert.equal(manual.form.elements.procedureKey.value,'other');assert.equal(manual.form.elements.chartName.required,true);
 const saved={catalogId:'botox-full',name:'Botox contratado',listPrice:1200,discountType:'amount',discountValue:200,finalPrice:1000,sessions:4,isCombo:true,source};
 const old=setup({current:{amount:1000},metadata:{name:'Botox contratado',sessionCount:4,groupId:'old-combo',pricing:saved}});await old.binding.ready;old.form.querySelector('button').click();assert.equal(old.form.elements.amount.value,'1500');assert.equal(old.form.elements.sessionCount.value,'4');
});

test('legacy procedures are not guessed by name or overwritten while the catalogue loads',async()=>{
 let resolve;const pending=new Promise(done=>resolve=done),t=setup({current:{amount:2500},metadata:{name:'Peeling',sessionCount:3},api:()=>pending});
 t.input('amount','2400');t.form.elements.notes.value='Anotação digitada durante carregamento';resolve({items,source});await t.binding.ready;assert.equal(t.form.elements.amount.value,'2400');assert.equal(t.form.elements.sessionCount.value,'3');assert.equal(t.form.elements.chartName.value,'Peeling');assert.equal(t.form.elements.notes.value,'Anotação digitada durante carregamento');assert.equal(t.binding.read(),null);
});
test('manual prices, sessions and unavailable catalogue remain usable without invented values',async()=>{
 const t=setup();await t.binding.ready;t.change('pricingCatalogId','botox-full');assert.equal(t.form.elements.sessionCount.value,'');assert.equal(t.binding.read().sessions,null);
 t.form.elements.chartIsCombo.checked=true;t.form.elements.sessionCount.value='8';assert.equal(t.binding.read().sessions,8);assert.equal(t.binding.read().isCombo,true);
 t.change('pricingCatalogId','unpriced');assert.equal(t.form.elements.amount.value,'');assert.equal(t.form.elements.amount.readOnly,false);assert.equal(t.form.elements.chartName.value,'Clube da pele');assert.equal(t.binding.read(),null);
 t.change('pricingCatalogId','manual');t.input('amount','321');assert.equal(t.form.elements.amount.value,'321');assert.equal(t.binding.read(),null);
 const failed=setup({current:{amount:123},api:async()=>{throw Error('offline');}});await failed.binding.ready;assert.equal(failed.form.elements.amount.value,'123');assert.match(failed.d.querySelector('#procedure-pricing-status').textContent,/indisponível/);
});
test('performing a budget keeps the agreed amount and skips current catalogue',async()=>{
 let calls=0;const t=setup({current:{amount:99},budget:true,api:()=>{calls++;throw Error('unexpected');}});await t.binding.ready;assert.equal(calls,0);assert.equal(t.form.elements.amount.readOnly,true);assert.equal(t.form.elements.pricingCatalogId.disabled,true);assert.equal(t.form.elements.amount.value,'99');assert.equal(t.binding.read(),null);
});
test('real chart fields keep sessions, combo identity and pricing together in the saved metadata',async()=>{
 const t=setup(),{w,d}=t,esc=value=>String(value??'').replaceAll('"','&quot;').replaceAll('<','&lt;'),field=(title,control)=>`<label class="rel-field"><span>${title}</span>${control}</label>`;
 w.eval(await readFile('public/patient-chart-ui.js','utf8'));const chart=w.GeanePatientChartUI.install({esc,field,dialog:d.body,detail:()=>({patient:{id:'patient-test'},financial:{items:[],receipts:[]}}),api:async action=>action.startsWith('patient-chart')?{entries:[],history:[]}:null,money:value=>String(value),fmt:String,today:()=> '2026-10-31'});await chart.load('patient-test');
 t.form.insertAdjacentHTML('beforeend',chart.procedureFields());for(const name of ['chartName','quantity','sessionCount','chartIsCombo','groupId','newGroupName']){const controls=t.form.querySelectorAll(`[name="${name}"]`);if(controls.length>1)controls[0].remove();}chart.bindProcedure(t.form);
 await t.binding.ready;t.change('pricingCatalogId','botox-full');t.form.elements.chartIsCombo.checked=true;t.form.elements.chartIsCombo.dispatchEvent(new w.Event('change',{bubbles:true}));t.form.elements.sessionCount.value='5';t.form.elements.newGroupName.value='Combo combinado';t.change('pricingDiscountType','amount');t.input('pricingDiscount','200');
 const data=chart.readProcedure(t.form);assert.equal(data.name,'Botox full face');assert.equal(data.sessionCount,5);assert.equal(data.pricing.sessions,5);assert.equal(data.pricing.isCombo,true);assert.equal(data.pricing.finalPrice,1300);assert.equal(data.groupName,'Combo combinado');assert.match(data.groupId,/^[a-f\d-]{36}$/i);
 t.form.elements.chartIsCombo.checked=false;t.form.elements.chartIsCombo.dispatchEvent(new w.Event('change',{bubbles:true}));const individual=chart.readProcedure(t.form);assert.equal(individual.groupId,null);assert.equal(individual.sessionCount,null);assert.equal(individual.pricing.isCombo,false);assert.equal(individual.pricing.sessions,null);
});
