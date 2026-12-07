import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parsePublishedDataLiteral,extractPublishedPricing,normalizePublishedPricing,pricingProcedureKey,validateProcedurePricing,validatePricingClinicalMetadata,readProcedurePricing,PRICING_SOURCE} from '../lib/procedure-pricing.js';
import {validateChartData,validateChartClinicalMetadata} from '../lib/patient-chart.js';
const catalog={procedureCatalog:[{sourceRow:5,name:'Botox terço superior e nefertite'}],pricing:[{sourceRow:9,name:'Botox terço superior e nefertite',currentPrice:990,minutes:45}]};
const pricing={catalogId:'pricing-009',name:'Botox terço superior e nefertite',listPrice:990,discountType:'amount',discountValue:90,finalPrice:900,sessions:null,isCombo:false,source:PRICING_SOURCE,quotedAt:'2026-10-31T12:00:00Z'};

test('published data is parsed as literals while executable expressions and prototype keys are refused',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(parsePublishedDataLiteral('{a:[1,null,true,"Olá",`duas\nlinhas`],b:-1.2e2}').value)),{a:[1,null,true,'Olá','duas\nlinhas'],b:-120});
 for(const value of ['{a:fetch("https://example.com")}','{a:`${process.env.SECRET}`}','{__proto__:1}','{a:1,a:2}','{a:undefined}'])assert.throws(()=>parsePublishedDataLiteral(value));
});
test('published prices expose only commercial catalog fields and preserve zero without inventing sessions',()=>{
 const bundle='var D={procedureCatalog:[{sourceRow:5,name:"Botox"}],procedureCosts:[],pricing:[{sourceRow:9,name:"Botox",currentPrice:0,minutes:45,excelExpected:{cost:10}}]};';
 const result=normalizePublishedPricing(extractPublishedPricing(bundle));assert.equal(result.items[0].price,0);assert.equal(result.items[0].sessions,null);assert.equal(result.items[0].isCombo,false);assert.equal(result.items[0].procedureKey,'botox');assert(!JSON.stringify(result).includes('excelExpected'));assert.equal(result.sourceMode,'published-catalog');
 assert.throws(()=>normalizePublishedPricing({...catalog,pricing:[{...catalog.pricing[0],currentPrice:null}]}));
 assert.throws(()=>normalizePublishedPricing({...catalog,pricing:[catalog.pricing[0],catalog.pricing[0]]}));
});
test('only unambiguous follow-up categories are assigned to catalog entries',()=>{
 for(const [name,key]of [['Preenchimento','filler'],['Botox area pequena','botox'],['Bioestimulador radiesse','biostimulator'],['Microagulhamento','microneedling'],['Peeling comum','peeling'],['Capilar','hair'],['Peim','other'],['Lipo enzimática','other'],['Fotobiomodulação','other'],['Protocolo perioral','other']])assert.equal(pricingProcedureKey(name),key);
});
test('currency and percentage discounts match the final saved total',()=>{
 assert.deepEqual(validateProcedurePricing(pricing),pricing);
 assert.equal(validateProcedurePricing({...pricing,listPrice:1100,discountType:'percent',discountValue:10,finalPrice:990}).finalPrice,990);
 assert.equal(validateProcedurePricing({...pricing,listPrice:210,discountType:'percent',discountValue:33.33,finalPrice:140.01}).finalPrice,140.01);
 assert.equal(validateProcedurePricing({...pricing,listPrice:990,discountType:'percent',discountValue:0.35,finalPrice:986.53}).finalPrice,986.53);
 assert.equal(validateProcedurePricing({...pricing,listPrice:870,discountType:'percent',discountValue:0.25,finalPrice:867.82}).finalPrice,867.82);
 for(const patch of [{discountValue:991},{discountType:'percent',discountValue:101},{discountValue:-1},{finalPrice:901},{source:'https://example.com'},{sessions:0},{sessions:1.1},{quotedAt:'yesterday'}])assert.throws(()=>validateProcedurePricing({...pricing,...patch}),error=>error.status===400);
});
test('clinical records retain their price snapshot and validate amount, combo identity and contracted sessions',()=>{
 const data=validateChartData('procedure-detail',{procedureId:randomUUID(),name:pricing.name,pricing});assert.deepEqual(data.pricing,pricing);assert(validateChartClinicalMetadata(data,{amount:900,performed_on:'2026-10-01'}));assert.throws(()=>validateChartClinicalMetadata(data,{amount:990,performed_on:'2026-10-01'}));
 const groupId=randomUUID(),combo={...data,groupId,sessionCount:4,pricing:{...pricing,isCombo:true,sessions:4}};assert(validatePricingClinicalMetadata(combo,{amount:900}));assert.throws(()=>validatePricingClinicalMetadata({...combo,sessionCount:3},{amount:900}));assert.throws(()=>validatePricingClinicalMetadata({...combo,groupId:null},{amount:900}));
 const legacy=validateChartData('procedure-detail',{procedureId:randomUUID(),name:'Registro histórico'});assert(!Object.hasOwn(legacy,'pricing'));
});
test('source fetch uses fixed origin and fails explicitly without returning stale prices',async()=>{
 const urls=[],fetchImpl=async url=>{urls.push(url);return new Response(url===PRICING_SOURCE?'<script src="https://evil.example/leak.js"></script>':'bad');};
 await assert.rejects(readProcedurePricing({fetchImpl,force:true}),error=>error.status===503);assert.deepEqual(urls,[PRICING_SOURCE]);
 const goodFetch=async url=>new Response(url===PRICING_SOURCE?'<script type="module" src="/assets/index-fixture.js"></script>':'var D='+JSON.stringify(catalog).replace('"procedureCatalog":','procedureCatalog:').replace('"pricing":','pricing:')+';');
 const result=await readProcedurePricing({fetchImpl:goodFetch,force:true});assert.equal(result.items.length,1);assert.equal(result.items[0].price,990);
 await assert.rejects(readProcedurePricing({fetchImpl:async()=>new Response('unavailable',{status:503}),force:true}),error=>error.status===503);
});
