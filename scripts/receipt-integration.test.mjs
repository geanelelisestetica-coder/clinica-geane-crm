import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mutateFinance,validateRevenueWrite,financeReceiptIdentity,financeCsv,readFinance} from '../lib/finance-repository.js';
import {mutateRelationship,getRelationshipPatient} from '../lib/relationship-repository.js';
import {buildFinanceState} from '../lib/finance-engine.js';
import {parseCsv} from '../lib/core.js';

const clone=value=>structuredClone(value);
const fixturePersonId='10000000-0000-4000-8000-000000000099',catalogId='fixture-botox',catalog={id:catalogId,version:1,data:{name:'Botox',type:'procedure',procedureKey:'botox',price:300,sessions:null,clubKind:null,description:'',active:true}};
const originalFetch=globalThis.fetch;globalThis.fetch=async()=>{throw Error('External pricing is unavailable in this isolated fixture.');};test.after(()=>{globalThis.fetch=originalFetch;});
const receipt=(patch={})=>({date:'2026-10-01',patient:'Paciente de exemplo',procedure:'Botox',quoted:null,sale:300,gross:300,net:300,feeOverride:null,status:'A receber',paymentMethod:'Pix',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}},...patch});
const installment=(patch={})=>({id:randomUUID(),kind:'installment',version:1,archived:false,data:{saleDate:'2026-10-01',personId:fixturePersonId,context:{type:'catalog',id:catalogId},patient:'Paciente de exemplo',description:'Botox',total:900,downPayment:0,installments:3,firstDueOn:'2026-10-01',paidCount:0,...patch}});
function store({finance=[],procedures=[]}={}){
 const personId=procedures[0]?.person_id||finance.find(row=>row.data?.personId)?.data.personId||randomUUID(),recordId=randomUUID();
 let state={finance:clone(finance),procedures:clone(procedures),requests:[],relationshipRequests:[],profiles:[{id:personId,person_id:personId,version:1,lost:false,contact_preference:'allowed',total_spent:null}],records:[{id:recordId,person_id:personId,version:1,cells:['Em andamento','Paciente de exemplo','31987654321','','01/10/2026','Botox'],archived:false,source_id:null,updated_at:'2026-10-01T12:00:00Z'}]};
 const calls=[],transactions=[];let rejectReceipt=false;
 const conflict=()=>{const error=new Error('Versão alterada');error.status=409;throw error;};
 const run=query=>{
  const {sql,values}=query;calls.push(query);
  if(sql.includes('apply_finance')){
   const [op,raw]=values,p=JSON.parse(raw),prior=state.requests.find(row=>row.id===p.requestId);
   if(prior){assert.equal(prior.fingerprint,p.fingerprint);return [{result:{...prior.result,replayed:true}}];}
   if(rejectReceipt&&p.kind==='revenue')throw Error('Falha simulada ao salvar o recebimento');
   let row=state.finance.find(row=>row.id===p.id);
   if(row&&row.version!==p.version||!row&&p.version!==0)conflict();
   if(row){if(op==='archive')row.archived=p.archived;else row.data=p.data;row.version++;}else {row={id:p.id,kind:p.kind,data:p.data,version:1,archived:false};state.finance.push(row);}
   const result={id:row.id,version:row.version,replayed:false};state.requests.push({id:p.requestId,fingerprint:p.fingerprint,result});return [{result}];
  }
  if(sql.includes('apply_relationship')){
   const p=JSON.parse(values[1]),profile=state.profiles[0],prior=state.relationshipRequests.find(row=>row.id===p.requestId);
   if(prior)return [{result:{...prior.result,replayed:true}}];
   if(profile.version!==p.personVersion)conflict();
   let row=state.procedures.find(row=>row.id===p.entityId);
   if(row&&row.version!==p.version)conflict();
   if(!row){row={id:p.entityId,person_id:personId,version:0};state.procedures.push(row);}
   Object.assign(row,{procedure_key:p.procedureKey,performed_on:p.performedOn,maintenance_on:p.maintenanceOn,amount:p.amount,status:p.status||'active',notes:p.notes||'',version:row.version+1});profile.version++;
   const result={id:row.id,personId,version:row.version,replayed:false};state.relationshipRequests.push({id:p.requestId,operation:'procedure',fingerprint:p.fingerprint,result,person_id:personId});return [{result}];
  }
  if(sql.includes('FROM geane_sheet.clinic_catalog'))return [clone(catalog)];
  if(sql.includes('FROM geane_sheet.campaign_recipients'))return [];
  if(sql.includes('FROM geane_sheet.finance_settings')||sql.includes('FROM geane_sheet.finance_sources'))return [];
  if(sql.includes('FROM geane_sheet.finance_requests'))return clone(state.requests.filter(row=>row.id===values[0]));
  if(sql.includes('FROM geane_sheet.relationship_requests'))return clone(state.relationshipRequests.filter(row=>row.id===values[0]));
  if(sql.includes('FROM geane_sheet.finance_items'))return clone(state.finance.filter(row=>!sql.includes('WHERE')?true:Array.isArray(values[0])?values[0].includes(row.id)||row.data?.personId===values[2]||sql.includes("OR kind='installment'")&&row.kind==='installment'||row.data?.installmentId&&state.finance.some(parent=>parent.id===row.data.installmentId&&parent.data?.personId===values[2]):row.id===values[0]));
  if(sql.includes('FROM geane_sheet.relationship_profiles'))return clone(state.profiles);
  if(sql.includes('FROM geane_sheet.patient_chart_entries')||sql.includes('FROM geane_sheet.patient_chart_requests'))return [];
  if(sql.includes('FROM geane_sheet.relationship_procedures'))return clone(state.procedures.filter(row=>!sql.includes('WHERE id=')||row.id===values[0]));
  if(sql.includes('FROM geane_sheet.records'))return sql.startsWith('SELECT person_id')?[{person_id:personId}]:clone(state.records.filter(row=>!sql.includes('WHERE person_id=')||row.person_id===values[0]));
  if(sql.includes('FROM geane_sheet.people p')||sql.includes('FROM geane_sheet.people ORDER'))return !sql.includes('WHERE p.id=')||values[0]===personId?[{id:personId,version:1,primary_record_id:recordId}]:[];
  if(sql.includes('geane_sheet.sources')||sql.includes('geane_sheet.conversations')||sql.includes('geane_sheet.workflow_events')||sql.includes('geane_sheet.clinic_settings')||sql.includes('geane_sheet.relationship_quotes')||sql.includes('geane_sheet.relationship_cadences')||sql.includes('geane_sheet.relationship_tasks')||sql.includes('geane_sheet.relationship_events')||sql.includes('geane_sheet.relationship_appointments')||sql.includes('geane_sheet.events'))return [];
  throw Error('Consulta inesperada: '+sql);
 };
 const db=(parts,...values)=>{const query={sql:parts.join('?'),values};return {query,then:(resolve,reject)=>Promise.resolve().then(()=>run(query)).then(resolve,reject)};};
 db.transaction=async(queries,options={})=>{transactions.push({queries:queries.map(query=>query.query),options});const before=clone(state);try{return queries.map(query=>run(query.query));}catch(error){state=before;throw error;}};
 return {db,calls,transactions,personId,recordId,snapshot:()=>clone(state),rename:name=>{state.records[0].cells[1]=name;},rejectReceipt:()=>{rejectReceipt=true;}};
}

test('new and altered monetary revenues require a receipt method and plan; legacy notes preserve original cash',()=>{
 const legacy={data:{date:'2026-10-01',gross:100,net:90,notes:'Original'}};
 assert.throws(()=>validateRevenueWrite({gross:100,net:90}),/forma de recebimento/);
 assert.throws(()=>validateRevenueWrite({...legacy.data,gross:101},legacy),/forma de recebimento/);
 assert.throws(()=>validateRevenueWrite({...legacy.data,gross:0,net:0},legacy),/forma de recebimento/);
 assert.deepEqual(validateRevenueWrite({...legacy.data,notes:'Conferido'},legacy),{...legacy.data,notes:'Conferido'});
 assert.doesNotThrow(()=>validateRevenueWrite(receipt()));
});

test('confirmed receipt history and terms cannot be silently removed or altered',()=>{
 const data=receipt({receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':'2026-10-01'}}}),old={data};
 assert.throws(()=>validateRevenueWrite({...data,receiptPlan:null},old),/plano de recebimento/);
 assert.throws(()=>validateRevenueWrite({...data,receiptPlan:{...data.receiptPlan,confirmations:{}}},old),/confirmados/);
 for(const patch of [{gross:301},{net:299},{date:'2026-09-30'},{paymentMethod:'Dinheiro'}])assert.throws(()=>validateRevenueWrite({...data,...patch},old),/confirmados/);
 assert.doesNotThrow(()=>validateRevenueWrite({...data,notes:'Descrição conferida'},old));
});

test('installment payment and its receipt commit atomically and retry without duplication',async()=>{
 const root=installment(),s=store({finance:[root]}),body={id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,paidCount:1},receiptData:receipt()};
 const first=await mutateFinance(s.db,'finance-save',body,{actorName:'Geane'});
 assert.equal(s.snapshot().finance.length,2);assert.equal(s.snapshot().finance.find(row=>row.id===root.id).data.paidCount,1);
 assert.equal(s.transactions.filter(tx=>!tx.options.readOnly).length,1);assert.equal(s.transactions.find(tx=>!tx.options.readOnly).queries.length,2);
 const income=s.snapshot().finance.find(row=>row.kind==='revenue');assert.equal(income.data.installmentId,root.id);assert.equal(income.data.gross,300);assert.equal(income.data.sale,0);
 const retry=await mutateFinance(s.db,'finance-save',body);assert.equal(retry.result.id,first.result.id);assert.equal(retry.result.replayed,true);assert.equal(s.snapshot().finance.length,2);
});
test('generated installment receipts discard unrelated clinical/split links supplied by an older financial form',async()=>{
 const root=installment(),s=store({finance:[root]}),forged=randomUUID();await mutateFinance(s.db,'finance-save',{id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,paidCount:1},receiptData:receipt({crmProcedureId:forged,chartProcedureId:forged,chartPaymentSplit:true,personId:forged})});
 const income=s.snapshot().finance.find(row=>row.kind==='revenue');assert.equal(income.data.installmentId,root.id);assert.equal(income.data.crmProcedureId,undefined);assert.equal(income.data.chartProcedureId,undefined);assert.equal(income.data.chartPaymentSplit,undefined);assert.equal(income.data.personId,s.personId);assert.equal(income.data.sale,0);
});
test('legacy CRM writes retain canonical procedure revenue and discard unrelated installment/split links',async()=>{
 const s=store(),forged=randomUUID();await mutateRelationship(s.db,'relationship-procedure',{personId:s.personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount:300,receiptVersion:0,receiptData:receipt({chartProcedureId:forged,installmentId:forged,installmentReceipt:'unrelated',chartPaymentSplit:true})});
 const saved=s.snapshot(),income=saved.finance.find(row=>row.kind==='revenue');assert.equal(income.data.crmProcedureId,saved.procedures[0].id);assert.equal(income.data.chartProcedureId,undefined);assert.equal(income.data.chartPaymentSplit,undefined);assert.equal(income.data.installmentId,undefined);assert.equal(income.data.installmentReceipt,undefined);assert.equal(income.data.sale,300);
});

test('a failed receipt rolls back the installment counter and idempotency marker',async()=>{
 const root=installment(),s=store({finance:[root]}),before=s.snapshot();s.rejectReceipt();
 await assert.rejects(mutateFinance(s.db,'finance-save',{id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,paidCount:1},receiptData:receipt()}),/Falha simulada/);
 assert.deepEqual(s.snapshot(),before);
});

test('installment payment requires the matching value and one step per operation',async()=>{
 for(const patch of [{paidCount:1},{paidCount:2},{paidCount:1,downPayment:100}]){
  const root=installment(),s=store({finance:[root]});
  await assert.rejects(mutateFinance(s.db,'finance-save',{id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,...patch}}),/recebimento|vez/);
  assert.equal(s.snapshot().finance[0].data.paidCount,0);
 }
 const root=installment(),s=store({finance:[root]});
 await assert.rejects(mutateFinance(s.db,'finance-save',{id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,paidCount:1},receiptData:receipt({gross:299,net:299})}),/corresponder/);
 assert.equal(s.snapshot().finance.length,1);
});

test('a newly recorded down payment creates one matching revenue without advancing installments',async()=>{
 const root=installment(),s=store({finance:[root]});
 await mutateFinance(s.db,'finance-save',{id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,downPayment:150},receiptData:receipt({gross:150,net:150,sale:150})});
 assert.equal(s.snapshot().finance[0].data.paidCount,0);assert.equal(s.snapshot().finance[1].data.gross,150);
 assert.match(s.snapshot().finance[1].data.installmentReceipt,/down-payment/);
});

test('CRM procedure and its linked revenue save in one transaction with stable receipt linkage',async()=>{
 const s=store(),body={personId:s.personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount:900,notes:'Atendimento de exemplo',receiptData:receipt(),receiptVersion:0};
 const result=await mutateRelationship(s.db,'relationship-procedure',body,{actorName:'Geane'});
 const saved=s.snapshot(),proc=saved.procedures[0],income=saved.finance[0];
 assert.equal(proc.id,financeReceiptIdentity(body.requestId+':procedure'));
 assert.equal(income.id,proc.id);assert.equal(income.data.crmProcedureId,proc.id);assert.equal(income.data.personId,s.personId);assert.equal(income.data.sale,900);assert.equal(income.data.gross,300);
 assert.equal(result.procedures[0].financeReceipt.id,proc.id);assert.equal(result.procedures[0].financeReceipt.version,1);
 const writes=s.transactions.filter(tx=>!tx.options.readOnly);assert.equal(writes.length,1);assert.equal(writes[0].queries.length,2);
 assert(writes[0].queries[0].sql.includes('apply_relationship'));assert(writes[0].queries[1].sql.includes('apply_finance'));
 await mutateRelationship(s.db,'relationship-procedure',body);assert.equal(s.snapshot().finance.length,1);assert.equal(s.snapshot().procedures.length,1);
});

test('a rejected CRM receipt rolls back the procedure and profile version together',async()=>{
 const s=store(),before=s.snapshot();s.rejectReceipt();
 await assert.rejects(mutateRelationship(s.db,'relationship-procedure',{personId:s.personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount:900,receiptData:receipt(),receiptVersion:0}),/Falha simulada/);
 assert.deepEqual(s.snapshot(),before);
});

test('new positive CRM amounts cannot bypass payment details, while unchanged legacy amounts remain editable',async()=>{
 const s=store();await assert.rejects(mutateRelationship(s.db,'relationship-procedure',{personId:s.personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount:900}),/forma de recebimento/);
 const personId=randomUUID(),proc={id:randomUUID(),person_id:personId,version:1,procedure_key:'botox',performed_on:'2026-10-01',amount:900,status:'active'},legacy=store({procedures:[proc]});
 await mutateRelationship(legacy.db,'relationship-procedure',{id:proc.id,version:1,personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount:900,notes:'Observação corrigida'});
 assert.equal(legacy.snapshot().finance.length,0);assert.equal(legacy.snapshot().procedures[0].notes,'Observação corrigida');
});

test('derived receipt identities are valid stable UUIDs and separate different payments',()=>{
 const key=randomUUID(),a=financeReceiptIdentity(key+':receipt');
 assert.equal(a,financeReceiptIdentity(key+':receipt'));assert.match(a,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);assert.notEqual(a,financeReceiptIdentity(key+':other'));
});

test('CSV exports settlements in their own month without repeating the transaction net',()=>{
 const income={id:randomUUID(),kind:'revenue',version:1,data:receipt({date:'2026-09-01',sale:100,gross:100,net:95,paymentMethod:'Cartão de crédito',receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{'1':'2026-10-01'}}})};
 const oct=buildFinanceState([income],{year:2026,selectedMonth:10},{year:2026,month:10,today:'2026-10-31'}),schedule=parseCsv(financeCsv(oct,'receipts')),report=parseCsv(financeCsv(oct,'report'));
 assert.equal(schedule.length,2);assert.equal(schedule[1][0],'2026-09-01');assert.equal(schedule[1][1],'2026-10-01');assert.equal(schedule[1][2],'2026-10-01');assert.equal(schedule[1][12],'Recebido');
 assert.equal(report.length,2);assert.equal(report[1][0],'Recebimento');assert.equal(Number(report[1][8]),oct.totals.received);
 const sep=buildFinanceState([income],{year:2026,selectedMonth:9},{year:2026,month:9,today:'2026-10-31'}),sale=parseCsv(financeCsv(sep,'report'));
 assert.equal(sale[1][0],'Venda');assert.equal(sale[1][5],'100');assert.equal(sale[1][6],'');assert.equal(sale[1][8],'');
 assert.equal(parseCsv(financeCsv(oct,'receipts',{all:true})).length,4);
});

test('direct revenues accept explicit existing patients while protecting clinical and installment links',async()=>{
 const s=store(),body={requestId:randomUUID(),version:0,kind:'revenue',data:receipt({crmProcedureId:randomUUID(),personId:s.personId,installmentId:randomUUID()})};
 await mutateFinance(s.db,'finance-save',body);
 const saved=s.snapshot().finance[0];assert.equal(saved.data.crmProcedureId,undefined);assert.equal(saved.data.personId,s.personId);assert.equal(saved.data.patient,'Paciente de exemplo');assert.equal(saved.data.installmentId,undefined);
 await assert.rejects(mutateFinance(s.db,'finance-save',{...body,requestId:randomUUID(),data:receipt({personId:randomUUID()})}),/paciente/);
 const personId=randomUUID(),proc={id:randomUUID(),person_id:personId,version:1,procedure_key:'botox',performed_on:'2026-10-01',amount:300,status:'active'},linked={...saved,id:proc.id,data:{...saved.data,crmProcedureId:proc.id,personId}},existing=store({finance:[linked],procedures:[proc]});
 await mutateFinance(existing.db,'finance-save',{requestId:randomUUID(),id:linked.id,version:1,kind:'revenue',data:{...linked.data,crmProcedureId:randomUUID(),personId:randomUUID(),notes:'Conferido'}});
 assert.equal(existing.snapshot().finance[0].data.crmProcedureId,proc.id);assert.equal(existing.snapshot().finance[0].data.personId,personId);
});

function hideFirstCompletedRequest(db,table){
 let hidden=false;const wrapped=(parts,...values)=>{const sql=parts.join('?');if(!hidden&&sql.includes('FROM geane_sheet.'+table)){hidden=true;return Promise.resolve([]);}return db(parts,...values);};
 wrapped.transaction=db.transaction;wrapped.query=db.query;return wrapped;
}
test('a duplicate installment request that commits between lookup and root read still replays',async()=>{
 const root=installment(),s=store({finance:[root]}),body={id:root.id,version:1,requestId:randomUUID(),kind:'installment',data:{...root.data,paidCount:1},receiptData:receipt()};
 await mutateFinance(s.db,'finance-save',body);const before=s.snapshot();
 const result=await mutateFinance(hideFirstCompletedRequest(s.db,'finance_requests'),'finance-save',body);
 assert.equal(result.result.replayed,true);assert.deepEqual(s.snapshot(),before);
});
test('a duplicate CRM receipt that commits between lookup and linked row read still replays',async()=>{
 const s=store(),body={personId:s.personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount:900,receiptData:receipt(),receiptVersion:0};
 await mutateRelationship(s.db,'relationship-procedure',body);const before=s.snapshot();
 const result=await mutateRelationship(hideFirstCompletedRequest(s.db,'relationship_requests'),'relationship-procedure',body);
 assert.equal(result.result.replayed,true);assert.deepEqual(s.snapshot(),before);
});

test('current CRM identity and amounts appear in Finance and patient overview without rewriting financial history',async()=>{
 const personId=randomUUID(),proc={id:randomUUID(),person_id:personId,version:1,procedure_key:'botox',performed_on:'2026-10-01',amount:900,status:'active'},income={id:proc.id,kind:'revenue',version:1,data:receipt({sale:500,patient:'Nome antigo',crmProcedureId:proc.id,personId})},s=store({finance:[income],procedures:[proc]});
 s.rename('Nome corrigido');const before=s.snapshot(),finance=await readFinance(s.db,{today:'2026-10-31',year:2026,month:10}),detail=await getRelationshipPatient(s.db,personId);
 assert.equal(finance.patients[0].name,'Nome corrigido');assert.equal(finance.revenue[0].data.patient,'Nome corrigido');assert.equal(finance.revenue[0].sale,900);assert.equal(detail.financial.summary.sales,900);assert.equal(detail.procedures[0].financeReceipt.data.patient,'Nome corrigido');assert.deepEqual(s.snapshot(),before);
 for(const patch of [{sale:777},{patient:'Outra paciente'},{procedure:'Outro procedimento'}])await assert.rejects(mutateFinance(s.db,'finance-save',{id:income.id,version:1,requestId:randomUUID(),kind:'revenue',data:{...income.data,...patch}}),/CRM|atendimento/);
 assert.deepEqual(s.snapshot(),before);
});

test('Changing the CRM amount updates the sale and preserves confirmed cash',async()=>{
 for(const amount of [750,0,null]){
  const personId=randomUUID(),proc={id:randomUUID(),person_id:personId,version:1,procedure_key:'botox',performed_on:'2026-10-01',amount:900,status:'active'},income={id:proc.id,kind:'revenue',version:1,data:receipt({sale:900,crmProcedureId:proc.id,personId,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':'2026-10-01'}}})},s=store({finance:[income],procedures:[proc]});
  await mutateRelationship(s.db,'relationship-procedure',{id:proc.id,version:1,personId,personVersion:1,requestId:randomUUID(),procedureKey:'botox',performedOn:'2026-10-01',amount});
  const financial=await readFinance(s.db,{today:'2026-10-31',year:2026,month:10});assert.equal(financial.totals.sales,amount??0);assert.equal(financial.totals.received,300);assert.deepEqual(s.snapshot().finance[0],income);
 }
});

test('explicit patient selection links and unlinks a direct receipt without a clinical procedure or inferred identity',async()=>{
 const s=store();await mutateFinance(s.db,'finance-save',{version:0,requestId:randomUUID(),kind:'revenue',data:receipt({personId:s.personId})});
 let income=s.snapshot().finance[0],detail=await getRelationshipPatient(s.db,s.personId);assert.equal(detail.financial.items.length,1);assert.equal(detail.financial.summary.netPending,300);assert.equal(detail.procedures.length,0);
 await mutateFinance(s.db,'finance-save',{id:income.id,version:1,patientLinkId:null,requestId:randomUUID(),kind:'revenue',data:income.data});
 detail=await getRelationshipPatient(s.db,s.personId);assert.equal(detail.financial.items.length,0);assert.equal(s.snapshot().finance.length,1);assert.equal(s.snapshot().finance[0].data.personId,undefined);
});

test('installment payment identity follows an explicitly selected parent without rewriting existing child receipts',async()=>{
 const root=installment({paidCount:1}),child={id:randomUUID(),kind:'revenue',version:1,archived:false,data:receipt({sale:300,installmentId:root.id,installmentReceipt:'installment:1'})},s=store({finance:[root,child]}),oldChild=structuredClone(child);
 await mutateFinance(s.db,'finance-save',{id:root.id,version:1,patientLinkId:s.personId,requestId:randomUUID(),kind:'installment',data:root.data});
 let detail=await getRelationshipPatient(s.db,s.personId);assert.equal(detail.financial.items.length,1);assert.equal(detail.financial.installments.length,1);assert.equal(detail.financial.items[0].data.personId,s.personId);assert.equal(detail.financial.summary.sales,0);assert.equal(detail.financial.summary.netPending,300);assert.deepEqual(s.snapshot().finance.find(row=>row.id===child.id),oldChild);
 s.rename('Paciente renomeada');detail=await getRelationshipPatient(s.db,s.personId);assert.equal(detail.financial.items[0].data.patient,'Paciente renomeada');
 const parent=s.snapshot().finance.find(row=>row.id===root.id);await assert.rejects(mutateFinance(s.db,'finance-save',{id:root.id,version:parent.version,patientLinkId:null,requestId:randomUUID(),kind:'installment',data:parent.data}),/paciente|ficha/);
 detail=await getRelationshipPatient(s.db,s.personId);assert.equal(detail.financial.items.length,1);assert.deepEqual(s.snapshot().finance.find(row=>row.id===child.id),oldChild);assert.equal(s.snapshot().finance.find(row=>row.id===root.id).data.paidCount,1);
});

test('a generated payment cannot change its gross value, patient link, or disappear while the counter stays paid',async()=>{
 const root=installment({paidCount:1}),child={id:randomUUID(),kind:'revenue',version:1,archived:false,data:receipt({sale:0,quoted:0,installmentId:root.id,installmentReceipt:'installment:1'})},s=store({finance:[root,child]}),before=s.snapshot();
 await assert.rejects(mutateFinance(s.db,'finance-save',{id:child.id,version:1,requestId:randomUUID(),kind:'revenue',data:{...child.data,gross:301}}),/bruto|parcela/);
 await assert.rejects(mutateFinance(s.db,'finance-save',{id:child.id,version:1,patientLinkId:randomUUID(),requestId:randomUUID(),kind:'revenue',data:child.data}),/paciente|parcelamento/);
 await assert.rejects(mutateFinance(s.db,'finance-archive',{id:child.id,version:1,requestId:randomUUID(),archived:true}),/parcela/);assert.deepEqual(s.snapshot(),before);
});

test('active clinical or confirmed financial links cannot be archived while cancelled pending receipts allow explicit archival',async()=>{
 for(const [status,confirmed,allowed]of [['active',false,false],['cancelled',true,false],['cancelled',false,true]]){
  const personId=randomUUID(),proc={id:randomUUID(),person_id:personId,version:1,procedure_key:'botox',performed_on:'2026-10-01',amount:300,status},income={id:proc.id,kind:'revenue',version:1,archived:false,data:receipt({crmProcedureId:proc.id,personId,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:confirmed?{'1':'2026-10-01'}:{}}})},s=store({finance:[income],procedures:[proc]}),body={id:income.id,version:1,requestId:randomUUID(),archived:true};
  if(allowed){await mutateFinance(s.db,'finance-archive',body);assert.equal(s.snapshot().finance[0].archived,true);}else {await assert.rejects(mutateFinance(s.db,'finance-archive',body),/atendimento|confirmados/);assert.equal(s.snapshot().finance[0].archived,false);}
 }
});
