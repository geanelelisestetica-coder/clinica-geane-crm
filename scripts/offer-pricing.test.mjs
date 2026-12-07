import test from 'node:test';
import assert from 'node:assert/strict';
import {offerTotals,validateOfferItems,normalizeOfferPricing,pricingForQuantity,chartMoneyCents} from '../lib/offer-pricing.js';
import {validateProcedurePlanning} from '../lib/patient-chart-planning.js';
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
const price={catalogId:'combo-hair',name:'Combo capilar',listPrice:1500,unitPrice:1200,agreedPrice:1200,priceOverride:true,discountType:'percent',discountValue:0,finalPrice:1200,sessions:8,isCombo:true,source:'clinic-catalog',catalogType:'combo',procedureKey:'hair'};
const item=(index=0,extra={})=>({id:ids[index],name:'Combo capilar',procedureKey:'hair',quantity:1,unitPrice:1200,pricing:structuredClone(price),catalogId:price.catalogId,...extra});

test('new proposal percentages, legacy currency discounts and planned installments preserve their separate meanings',()=>{
 const items=[item(0,{quantity:2}),item(1,{pricing:undefined,unitPrice:100})],percent=offerTotals({items,discountType:'percent',discountValue:10}),legacy=offerTotals({items,discount:100});
 assert.equal(percent.subtotal,2500);assert.equal(percent.discount,250);assert.equal(percent.total,2250);assert.equal(legacy.discountType,'amount');assert.equal(legacy.total,2400);assert.equal(offerTotals({items}).discountType,'percent');
 const plan=validateProcedurePlanning({mode:'procedure-plan',title:'Plano',items,discountType:'percent',discountValue:10,downPayment:250,installments:3});assert.equal(plan.total,2250);assert.deepEqual(plan.installmentAmounts,[666.67,666.67,666.66]);
});
test('largest remainders allocate the exact percentage discount by stable ID regardless of visual order',()=>{
 const items=ids.map(id=>({id,quantity:1,unitPrice:0.01})),a=offerTotals({items,discountType:'percent',discountValue:33.33}),b=offerTotals({items:[...items].reverse(),discountType:'percent',discountValue:33.33});
 assert.equal(a.subtotal,.03);assert.equal(a.discount,.01);assert.equal(a.total,.02);assert.deepEqual(Object.fromEntries(a.lines.map(row=>[row.id,row.discount])),Object.fromEntries(b.lines.map(row=>[row.id,row.discount])));assert.equal(a.lines[0].discount,.01);assert.equal(a.lines.reduce((n,row)=>n+chartMoneyCents(row.total),0),2);
});
test('negotiated prices keep the original list-price snapshot and require a consistent explicit override',()=>{
 const saved=normalizeOfferPricing(price);assert.equal(saved.listPrice,1500);assert.equal(saved.unitPrice,1200);assert.equal(saved.finalPrice,1200);assert.equal(saved.priceOverride,true);
 const discounted=normalizeOfferPricing({...price,discountValue:10,finalPrice:1080,agreedPrice:1080});assert.equal(discounted.listPrice,1500);assert.equal(discounted.unitPrice,1200);
 for(const bad of [{...price,priceOverride:false},{...price,finalPrice:1000},{...price,agreedPrice:1100},{...price,unitPrice:undefined},{...price,discountValue:101},{...price,catalogType:'cash'},{...price,clubKind:'invalid'}])assert.throws(()=>normalizeOfferPricing(bad));
 const legacy={catalogId:'old',name:'Histórico',listPrice:1500,discountType:'amount',discountValue:300,finalPrice:1200,sessions:null,isCombo:false,source:'clinic-catalog'};assert.deepEqual(normalizeOfferPricing(legacy),legacy);
});
test('a contract quantity aggregates its negotiated and original prices, allocated discount and sessions without mutating the quote',()=>{
 const source=item(0,{quantity:2}),before=structuredClone(source),snapshot=pricingForQuantity(source,2160);assert.equal(snapshot.listPrice,3000);assert.equal(snapshot.unitPrice,2400);assert.equal(snapshot.finalPrice,2160);assert.equal(snapshot.discountValue,240);assert.equal(snapshot.sessions,16);assert.equal(snapshot.catalogType,'combo');assert.deepEqual(source,before);
 assert.throws(()=>pricingForQuantity(item(0,{quantity:.2}),240),/inteiro/);assert.throws(()=>validateOfferItems([item(0,{quantity:.2})]),/inteiro/);assert.equal(validateOfferItems([item(0,{quantity:1.5})])[0].quantity,1.5);assert.throws(()=>pricingForQuantity(item(),1201),/superar/);
 const annual={...price,catalogType:'annual-club',clubKind:'botox',procedureKey:'botox',sessions:null};assert.throws(()=>validateOfferItems([item(0,{quantity:2,procedureKey:'botox',pricing:annual})]),/quantidade 1/);assert.throws(()=>pricingForQuantity(item(0,{quantity:2,procedureKey:'botox',pricing:annual}),2400),/quantidade 1/);assert.equal(pricingForQuantity(item(0,{procedureKey:'botox',pricing:annual}),1100).clubKind,'botox');
});
test('offer items reject contradictory snapshots, duplicate identity and invalid money, while custom protocols may omit prices',()=>{
 assert.equal(validateOfferItems([item()])[0].pricing.listPrice,1500);const unlinked=validateOfferItems([item(0,{contractId:null,procedureId:null})])[0];assert.equal(Object.hasOwn(unlinked,'contractId'),false);assert.equal(Object.hasOwn(unlinked,'procedureId'),false);
 for(const bad of [item(0,{unitPrice:1300}),item(0,{catalogId:'different'}),item(0,{catalogType:'procedure'}),item(0,{procedureKey:'botox'}),item(0,{quantity:0}),item(0,{unitPrice:-1,pricing:null}),item(0,{clubKind:'bad'})])assert.throws(()=>validateOfferItems([bad]));
 assert.throws(()=>validateOfferItems([item(),item()]));assert.throws(()=>offerTotals({items:[item()],discountType:'percent',discountValue:101}));assert.throws(()=>offerTotals({items:[item()],discountType:'amount',discountValue:1201}));
 const custom={id:ids[0],name:'Personalizado',procedureKey:'other',quantity:1,product:'Material informado'};assert.deepEqual(validateOfferItems([custom],{prices:false}),[custom]);assert.equal(validateOfferItems([{...custom,quantity:1000000}],{prices:false})[0].quantity,1000000);assert.deepEqual(validateOfferItems([],{prices:false,requireItems:false}),[]);
});
test('decimal quantities and fractional percentages round only payable cents',()=>{
 const result=offerTotals({items:[{id:ids[0],quantity:3,unitPrice:1.005},{id:ids[1],quantity:.5,unitPrice:2.01}],discountType:'percent',discountValue:.35});assert.equal(result.subtotal,4.03);assert.equal(result.discount,.01);assert.equal(result.total,4.02);
});
