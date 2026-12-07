import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mutateFinance,readFinance} from '../lib/finance-repository.js';
import {projectFinancialItems,patientFinancialState,installmentPatientLinks} from '../lib/integration.js';
import {buildFinanceState} from '../lib/finance-engine.js';
const originalFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('No external requests in isolated tests.');};test.after(()=>{globalThis.fetch=originalFetch;});
const context={type:'catalog',id:'test-combo'};

function fixture({merged=false}={}){
 const patientA=randomUUID(),patientB=randomUUID(),ledgerId=randomUUID(),childId=randomUUID(),people=[{id:patientA,identity_name:'Mesmo nome',identity_phone:'31911111111'},{id:patientB,identity_name:'Mesmo nome',identity_phone:'31922222222'}],records=people.map(person=>({id:randomUUID(),person_id:person.id,cells:['Em andamento',person.identity_name,person.identity_phone],archived:false}));
 let items=[{id:ledgerId,kind:'installment',version:4,archived:false,data:{patient:'Mesmo nome',description:'Combo antigo',saleDate:'2026-10-01',total:1000,downPayment:100,installments:3,firstDueOn:'2026-10-01',paidCount:2}},{id:childId,kind:'revenue',version:2,archived:false,data:{date:'2026-10-01',patient:'Mesmo nome',personId:patientB,installmentId:ledgerId,installmentReceipt:'installment:2',sale:0,quoted:0,gross:300,net:300,paymentMethod:'Pix',status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':'2026-10-01'}}}}];
 const requests=[],writes=[];
 if(merged)people[0].merged_into=patientB;
 const run=({sql,values})=>{
  if(sql.includes('apply_finance')){const payload=JSON.parse(values[1]),prior=requests.find(row=>row.id===payload.requestId);if(prior){assert.equal(prior.fingerprint,payload.fingerprint);return [{result:{...prior.result,replayed:true}}];}const row=items.find(row=>row.id===payload.id);if(row&&row.version!==payload.version){const error=Error('Versão alterada');error.status=409;throw error;}if(row){row.data=structuredClone(payload.data);row.version++;}else items.push({id:payload.id,kind:payload.kind,version:1,data:structuredClone(payload.data),archived:false});const result={id:payload.id,version:row?.version||1};requests.push({id:payload.requestId,fingerprint:payload.fingerprint,result});writes.push(structuredClone(payload));return [{result}];}
  if(sql.includes('finance_requests'))return requests.filter(row=>row.id===values[0]);
  if(sql.includes('finance_items'))return structuredClone(sql.includes('WHERE id=')?items.filter(row=>row.id===values[0]):items);
  if(sql.includes('geane_sheet.people'))return structuredClone(sql.includes('WHERE p.id=')?people.filter(person=>person.id===values[0]):people);
  if(sql.includes('geane_sheet.records'))return structuredClone(sql.includes('WHERE person_id=')?records.filter(record=>record.person_id===values[0]):records);
  if(sql.includes('geane_sheet.clinic_catalog'))return [{id:context.id,version:1,data:{name:'Combo antigo',type:'combo',procedureKey:'other',price:1000,sessions:3,clubKind:null,active:true,description:''}}];
  if(/finance_settings|finance_sources|relationship_procedures|relationship_quotes|patient_chart_entries|patient_chart_requests/.test(sql))return [];
  throw Error('Unexpected fixture query '+sql);
 };
 const db=(parts,...values)=>{const q={sql:parts.join('?'),values};return {q,then:(resolve,reject)=>Promise.resolve().then(()=>run(q)).then(resolve,reject)};};db.transaction=async queries=>{const before=structuredClone(items);try{return queries.map(query=>run(query.q));}catch(error){items=before;throw error;}};
 return {db,patientA,patientB,ledgerId,childId,writes,items:()=>structuredClone(items)};
}

test('same text names never establish a patient identity and link counts expose unresolved ledgers',async()=>{
 const f=fixture(),state=await readFinance(f.db,{year:2026,month:10,today:'2026-10-31'});
 assert.deepEqual(state.installmentPatientLinks,{total:1,linked:0,unlinked:1});assert.equal(state.installments[0].integration.personId,null);assert.equal(state.installments[0].data.personId,undefined);
 const patient=patientFinancialState(state,f.patientA);assert.equal(patient.items.length,0);assert.equal(f.writes.length,0);
});

test('linking a previously paid ledger changes one explicit UUID and preserves every payment and receipt',async()=>{
 const f=fixture(),before=f.items(),ledger=before.find(row=>row.id===f.ledgerId),body={id:ledger.id,version:ledger.version,kind:'installment',requestId:randomUUID(),data:{...ledger.data,context},patientLinkId:f.patientA};
 await mutateFinance(f.db,'finance-save',body);const after=f.items(),saved=after.find(row=>row.id===ledger.id);
 assert.equal(saved.data.personId,f.patientA);assert.equal(saved.data.paidCount,2);assert.equal(saved.data.downPayment,100);assert.equal(saved.data.total,1000);assert.equal(saved.data.installments,3);assert.equal(after.length,before.length);assert.deepEqual(after.find(row=>row.id===f.childId),before.find(row=>row.id===f.childId));assert.equal(f.writes.length,1);
 const state=await readFinance(f.db,{year:2026,month:10,today:'2026-10-31'});assert.deepEqual(state.installmentPatientLinks,{total:1,linked:1,unlinked:0});assert.equal(state.installments[0].data.personId,f.patientA);assert.equal(state.revenue[0].data.personId,f.patientA);assert.equal(patientFinancialState(state,f.patientA).summary.netReceived,300);assert.equal(patientFinancialState(state,f.patientB).items.length,0);
 await mutateFinance(f.db,'finance-save',body);assert.deepEqual(f.items(),after);assert.equal(f.writes.length,1);
});

test('new installments use the explicitly selected patient even when supplied display text belongs to somebody else',async()=>{
 const f=fixture(),template=f.items()[0].data;
 await mutateFinance(f.db,'finance-save',{version:0,kind:'installment',requestId:randomUUID(),patientLinkId:f.patientB,data:{...template,context,patient:'Texto antigo',paidCount:0,downPayment:0}});
 const saved=f.writes[0].data;assert.equal(saved.personId,f.patientB);assert.equal(saved.patient,'Mesmo nome');assert.equal(saved.paidCount,0);assert.equal(f.items().filter(row=>row.kind==='revenue').length,1);
});

test('an old merged patient UUID is rejected with a refresh conflict and excluded from the picker',async()=>{
 const f=fixture({merged:true}),before=f.items(),ledger=before[0];
 await assert.rejects(mutateFinance(f.db,'finance-save',{id:ledger.id,version:ledger.version,kind:'installment',requestId:randomUUID(),patientLinkId:f.patientA,data:ledger.data}),error=>error.status===409&&/unificada/.test(error.message));
 assert.deepEqual(f.items(),before);assert.equal(f.writes.length,0);const state=await readFinance(f.db,{today:'2026-11-07'});assert(!state.patients.some(person=>person.id===f.patientA));assert(state.patients.some(person=>person.id===f.patientB));
});

test('invalid and stale patient assignments leave paid history unchanged',async()=>{
 const f=fixture(),before=f.items(),ledger=before[0];
 await assert.rejects(mutateFinance(f.db,'finance-save',{id:ledger.id,version:ledger.version,kind:'installment',requestId:randomUUID(),patientLinkId:randomUUID(),data:ledger.data}),error=>error.status===400);
 await assert.rejects(mutateFinance(f.db,'finance-save',{id:ledger.id,version:ledger.version-1,kind:'installment',requestId:randomUUID(),patientLinkId:f.patientA,data:ledger.data}),error=>error.status===409);
 assert.deepEqual(f.items(),before);assert.equal(f.writes.length,0);
});

test('archived ledgers and dangling patient IDs remain outside active linked counts',()=>{
 const rows=projectFinancialItems([{id:randomUUID(),kind:'installment',archived:true,data:{personId:randomUUID()}},{id:randomUUID(),kind:'installment',archived:false,data:{personId:randomUUID()}}],{patients:[]});
 assert.deepEqual(installmentPatientLinks(rows),{total:1,linked:0,unlinked:1});
});
