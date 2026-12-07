import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectImportedCatalogue} from '../lib/relationship-repository.js';
import {validateChartData,validateChartClinicalMetadata} from '../lib/patient-chart.js';
import {offerFulfilled} from '../lib/relationship-offers.js';

const procedureId='00000000-0000-4000-8000-000000000001';
const catalogue=[
 {id:'botox-a',name:'Botox A',type:'procedure',procedureKey:'botox',price:100},
 {id:'botox-b',name:'Botox B',type:'procedure',procedureKey:'botox',price:200},
 {id:'club-skin',name:'Clube da Pele em Dia',type:'annual-club',clubKind:'skin',procedureKey:'other'},
];
const proc={id:procedureId,procedure_key:'botox',status:'active',performed_on:'2026-10-11',amount:null};
const offer=(catalogId,status,date=undefined,procedureKey='botox')=>({
 catalogId,name:'Nome da planilha',status,date,procedureKey,sourceRecordIds:['source-record'],
});
const meta=data=>({kind:'procedure-detail',data:{procedureId,...data}});

test('a dated import can link exactly one existing completed procedure without applying price',()=>{
 const {importedOffers,procedureCatalog}=projectImportedCatalogue([
  offer('botox-a','performed',proc.performed_on),offer('botox-b','interest'),offer('botox-b','scheduled','2026-10-11'),
 ],catalogue,{procedures:[proc]});
 assert.deepEqual(procedureCatalog.get(proc.id),{id:'botox-a',name:'Botox A',imported:true});
 assert.equal(importedOffers[0].procedureId,proc.id);
 assert.equal(importedOffers[1].procedureId,undefined);
 assert.equal(importedOffers[2].procedureId,undefined);
 assert.equal(proc.amount,null);
});

test('conflicting imports, multiple attendances and a saved selection cannot be overridden',()=>{
 const a=offer('botox-a','performed',proc.performed_on),b=offer('botox-b','performed',proc.performed_on);
 for(const options of [
  {offers:[a,b],procedures:[proc]},
  {offers:[a],procedures:[proc,{...proc,id:'other-procedure'}]},
  {offers:[a],procedures:[{...proc,status:'cancelled'}]},
 ]){
  const {importedOffers,procedureCatalog}=projectImportedCatalogue(options.offers,catalogue,options);
  assert.equal(procedureCatalog.size,0);
  assert.ok(importedOffers.every(row=>row.procedureId===undefined));
 }
 const current=projectImportedCatalogue([a],catalogue,{procedures:[proc],entries:[meta({catalogId:'botox-b'})]});
 assert.deepEqual(current.procedureCatalog.get(proc.id),{id:'botox-b',name:'Botox B',imported:false});
 assert.equal(current.importedOffers[0].procedureId,undefined);
});

test('an existing skin membership suppresses a duplicate alias; a standalone seal does not',()=>{
 const club=offer('procedure-027','membership',undefined,'other');
 const manual=projectImportedCatalogue([club],catalogue,{memberships:[{kind:'skin',automatic:false}]});
 assert.equal(manual.importedOffers[0].catalogId,'club-skin');
 assert.equal(manual.importedOffers[0].name,'Clube da Pele em Dia');
 const linked=projectImportedCatalogue([club],catalogue,{
  installments:[{data:{context:{type:'catalog',id:'club-skin'}}}],
 });
 assert.equal(linked.importedOffers.length,0);
});

test('catalogue identity survives without a pricing snapshot and completes only the matching offer',()=>{
 const selected=validateChartData('procedure-detail',{procedureId,name:'Botox A',catalogId:'botox-a'});
 assert.equal(selected.catalogId,'botox-a');
 assert.equal(selected.pricing,undefined);
 assert.equal(validateChartClinicalMetadata(selected,proc),true);
 const cadence={kind:'interested',started_on:'2026-10-10',payload:{offer_key:'catalog:botox-a'}};
 assert.equal(offerFulfilled(cadence,[{...proc,catalog_id:'botox-a'}],'2026-10-20'),true);
 assert.equal(offerFulfilled(cadence,[{...proc,catalog_id:'botox-b'}],'2026-10-20'),false);
});
