import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {buildFinanceState} from '../lib/finance-engine.js';
import {parseCsv} from '../lib/core.js';
import {validateFinanceRequest,mutateFinance,readFinance,financeSource,financeCsv,financeRoute} from '../lib/finance-repository.js';
const id=randomUUID(),settings={year:2026,selectedMonth:11,reportMonth:12,months:{'2026-11':{goal:1000,workdays:20}},catalogs:{procedures:['Botox'],categories:['Materiais']}};
const item=(kind,data,key=id)=>({id:key,kind,version:3,data,source_id:'source',source_sheet:kind==='installment'?'PARCELAS':'LANÇAMENTOS',source_row:8,archived:false});
test('editing a card forecast preserves confirmed cash and a later deposit can have a different date and net',async()=>{
 const original=item('revenue',{date:'2026-09-18',gross:540,sale:540,net:518.18,status:'A receber',paymentMethod:'Crédito',cardSettlementLedgerId:randomUUID(),
  receiptPlan:{version:1,mode:'monthly',installments:2,confirmations:{1:'2026-09-29'},calendar:[{dueOn:'2026-09-29',expectedNet:259.09,receivedNet:259.09,advance:true},{dueOn:'2026-10-15',expectedNet:259.09}]}});
 let saved;
 const db=async(parts,...values)=>{
  const query=parts.join('?');
  if(query.includes('finance_requests'))return [];
  if(query.includes('finance_items'))return [structuredClone(original)];
  if(query.includes('apply_finance')){saved=JSON.parse(values[0]);return [{result:{id,version:4}}];}
  throw Error('Consulta inesperada');
 };
 await mutateFinance(db,'finance-card-settlement',{id,version:3,requestId:randomUUID(),number:2,dueOn:'2026-10-17'});
 assert.deepEqual(saved.data.receiptPlan.confirmations,{1:'2026-09-29'});
 assert.equal(saved.data.receiptPlan.calendar[1].dueOn,'2026-10-17');
 await mutateFinance(db,'finance-card-settlement',{id,version:3,requestId:randomUUID(),number:2,receivedOn:'2026-10-18',receivedNet:258});
 assert.equal(saved.data.receiptPlan.calendar[1].dueOn,'2026-10-15');
 assert.equal(saved.data.receiptPlan.calendar[1].expectedNet,259.09);
 assert.equal(saved.data.receiptPlan.calendar[1].receivedNet,258);
 assert.deepEqual(saved.data.receiptPlan.confirmations,{1:'2026-09-29',2:'2026-10-18'});
});
function rows(){return [item('revenue',{date:'2026-11-01',patient:'Ana; Maria',procedure:'Botox',quoted:1000,sale:900,gross:100,net:90,status:'Recebido',paymentMethod:'Pix',notes:'Primeira linha\nsegunda linha'}),item('revenue',{date:'2026-12-01',patient:'Dezembro',quoted:0,sale:0,gross:50,net:50,status:'Recebido'},randomUUID()),item('expense',{date:'2026-11-01',description:'Fornecedor',category:'Materiais',amount:120,status:'Pago',notes:'=HYPERLINK("externo")'},randomUUID()),item('installment',{saleDate:'2026-01-01',patient:'Parcela',description:'Plano',total:300,downPayment:0,installments:3,firstDueOn:'2026-11-01',paidCount:0},randomUUID())];}
function readDb(items=rows()){
 const calls=[],db=async(parts,...values)=>{const sql=parts.join('?');calls.push({sql,values});if(sql.includes('finance_items'))return structuredClone(items);if(sql.includes('finance_settings'))return [{version:7,value:structuredClone(settings)}];if(sql.includes('finance_sources'))return [{id:'source',name:'Fonte',coverage:{sheetCount:6}}];if(/geane_sheet\.(people|records|relationship_procedures|relationship_quotes|patient_chart_entries|patient_chart_requests)/.test(sql))return [];throw Error('Unexpected query');};
 db.transaction=async(queries,options)=>{assert.equal(options.readOnly,true);assert.equal(options.isolationLevel,'RepeatableRead');return Promise.all(queries);};return {db,calls};
}
test('financial write validation enforces versions, fresh request IDs, item types and typed editable values',()=>{
 const base={requestId:randomUUID(),version:0,kind:'revenue',data:{date:'2026-11-01',net:0}};
 assert.equal(validateFinanceRequest('finance-save',base),true);
 for(const patch of [{requestId:null},{version:-1},{version:1.5},{id:'invalid'},{kind:'patient'},{data:{date:'2026-02-30'}},{data:{net:'100'}}])assert.throws(()=>validateFinanceRequest('finance-save',{...base,...patch}),e=>e.status===400);
 assert.equal(validateFinanceRequest('finance-archive',{requestId:randomUUID(),id,version:3,archived:true}),true);
 assert.throws(()=>validateFinanceRequest('finance-archive',{requestId:randomUUID(),id,version:3,archived:'true'}),e=>e.status===400);
 assert.equal(validateFinanceRequest('finance-settings',{requestId:randomUUID(),version:7,settings}),true);
});
test('server mutation constructs its own actor, event and operation envelope, preserving source data payloads',async()=>{
 let captured;const db=async(parts,...values)=>{const sql=parts.join('?');if(sql.includes('finance_requests'))return [];if(sql.includes('finance_items'))return [{id,kind:'revenue',version:3,data:{date:'2026-11-01',net:null}}];assert(sql.includes('apply_finance'));captured={op:values[0],payload:JSON.parse(values[1])};return [{result:{id,version:4}}];};
 const data={date:'2026-11-01',notes:'Texto exato',net:null,sourceValues:{H3:{value:0}}},body={requestId:randomUUID(),id,version:3,kind:'revenue',data,eventId:'forged',actorName:'forged'};
 const before=structuredClone(body),result=await mutateFinance(db,'finance-save',body,{actorName:'Geane'});
 assert.equal(captured.op,'save');assert.equal(captured.payload.actorName,'Geane');assert.notEqual(captured.payload.eventId,'forged');assert.match(captured.payload.fingerprint,/^[a-f0-9]{64}$/);assert.equal(captured.payload.version,3);assert.deepEqual(captured.payload.data,data);assert.deepEqual(body,before);assert.equal(result.result.version,4);
});
test('invalid mutations do not reach the database',async()=>{
 let calls=0;await assert.rejects(mutateFinance(async()=>{calls++;},'finance-save',{requestId:randomUUID(),version:0,kind:'expense',data:{amount:-1}}),e=>e.status===400);assert.equal(calls,0);
});
test('readFinance keeps configured month and report synchronized and supports selected year/month overrides',async()=>{
 const {db}=readDb(),s=await readFinance(db,{today:'2026-10-31'});assert.equal(s.month,11);assert.equal(s.report.month,11);assert.equal(s.report.revenue.length,1);assert.equal(s.settingsVersion,7);assert.equal(s.settings.reportMonth,12);
 const selected=await readFinance(db,{today:'2026-10-31',year:2026,month:12});assert.equal(selected.month,12);assert.equal(selected.report.month,12);assert.equal(selected.report.revenue[0].data.patient,'Dezembro');assert.equal(selected.sources[0].id,'source');
});
function sourceFixture(){
 const original=Buffer.from('original financial workbook bytes'),sha256=createHash('sha256').update(original).digest('hex');
 const manifest={sha256,definedNames:[{name:'Taxas',value:'LISTAS!G2:G5'}],calculation:{fullCalcOnLoad:true},sheets:[{name:'PAINEL',position:0,state:'visible',mergedRanges:['B2:F2'],cells:[{address:'B2',value:'Financeiro',cached:'Financeiro',isFormula:false},{address:'B9',value:{text:'=SUM(A1:A2)'},cached:'R$ 10.00',isFormula:true},{address:'C3',value:null,isFormula:false,styleId:7}]},{name:'LISTAS',position:1,cells:[{address:'A1',value:'Receita',isFormula:false}]}]};
 return {row:{id:'source',name:'fluxo.xlsx',sha256,original_base64:original.toString('base64'),manifest_gzip_base64:gzipSync(JSON.stringify(manifest)).toString('base64'),coverage:{nonemptyCellCoverage:{secret:'large-map'},sheets:2},imported_at:'2026-10-31T12:00:00Z'},original};
}
test('source cell pagination preserves formula objects, cached values, metadata and blank styles on request',async()=>{
 const {row}=sourceFixture(),db=async()=>[row],first=await financeSource(db,new URL('https://test/api?action=finance-source&id=source&sheet=PAINEL&limit=1'));
 assert.equal(first.sheet.totalCells,2);assert.equal(first.sheet.cells.length,1);assert.equal(first.sheet.nextOffset,1);assert.equal(first.sheet.cells[0].address,'B2');assert.deepEqual(first.sheet.mergedRanges,['B2:F2']);assert.equal(first.sheets.length,2);assert.equal(first.source.sha256,row.sha256);assert.equal(first.source.coverage.nonemptyCellCoverage,undefined);
 const second=await financeSource(db,new URL('https://test/api?action=finance-source&sheet=PAINEL&offset=1&limit=1'));assert.deepEqual(second.sheet.cells[0].value,{text:'=SUM(A1:A2)'});assert.equal(second.sheet.cells[0].cached,'R$ 10.00');assert.equal(second.sheet.nextOffset,null);
 const styled=await financeSource(db,new URL('https://test/api?action=finance-source&sheet=PAINEL&blank=1&q=C3'));assert.equal(styled.sheet.totalCells,1);assert.equal(styled.sheet.cells[0].styleId,7);assert.equal(styled.definedNames[0].name,'Taxas');
});
test('original download returns exact imported bytes with its workbook MIME and no-store headers',async()=>{
 const {row,original}=sourceFixture(),response=await financeSource(async()=>[row],new URL('https://test/api?action=finance-original&id=source'));
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),original);assert.match(response.headers.get('Content-Type'),/spreadsheetml/);assert.equal(response.headers.get('Cache-Control'),'no-store');
 await assert.rejects(financeSource(async()=>[],new URL('https://test/api?action=finance-source')),e=>e.status===404);
});
test('CSV retains financial values and notes while excluding retired origin metadata',()=>{
 const state=buildFinanceState(rows(),settings,{today:'2026-10-31',reportMonth:11});
 const month=parseCsv(financeCsv(state,'revenue'));assert.equal(month.length,2);assert.equal(month[1][1],'Ana; Maria');assert.equal(month[1][10],'Primeira linha\nsegunda linha');assert(!month[0].some(label=>/origem|linha original/i.test(label)));assert(!month[1].includes('LANÇAMENTOS'));assert.equal(month[1][6],'10');
 assert.equal(parseCsv(financeCsv(state,'revenue',{all:true})).length,3);
 const expense=parseCsv(financeCsv(state,'expense'));assert.equal(expense[1][1],'Fornecedor');assert.equal(expense[1][6],"'=HYPERLINK(\"externo\")");assert(!expense[1].includes('LANÇAMENTOS'));assert.equal(expense[0][7],'Recorrência');
 const plans=parseCsv(financeCsv(state,'installment'));assert.equal(plans[1][8],'100');assert.equal(plans[1][10],'300');assert.equal(plans[1][12],'2026-11-01');assert(!plans[1].includes('PARCELAS'));assert.equal(plans[0].length,16);
});
test('annual and report CSV include every metric and preserve data against spreadsheet formula injection',()=>{
 const state=buildFinanceState(rows(),settings,{today:'2026-10-31',reportMonth:11}),annual=parseCsv(financeCsv(state,'annual'));assert.equal(annual.length,14);assert.equal(annual[0].length,21);assert.equal(annual.at(-1)[0],'Total do ano');assert.equal(annual[11][9],'-30','Negative cash must remain numeric, not apostrophe-prefixed text.');
 const report=parseCsv(financeCsv(state,'report'));assert.equal(report.length,3);assert.equal(report[1][0],'Receita');assert.equal(report[2][0],'Despesa');assert.equal(report[2][12],"'=HYPERLINK(\"externo\")");
});
test('CSV treats a negative number as numeric while neutralizing a negative-looking user formula string',()=>{
 const state=buildFinanceState([item('expense',{date:'2026-11-01',description:'-cmd|teste',amount:20,status:'Pago'})],settings,{today:'2026-10-31',reportMonth:11});
 assert.equal(parseCsv(financeCsv(state,'expense'))[1][1],"'-cmd|teste");assert.equal(parseCsv(financeCsv(state,'annual'))[11][9],'-20');
});
test('financial routes enforce methods and valid period controls before reading data',async()=>{
 let calls=0;const db=async()=>{calls++;throw Error('Unexpected DB call');};
 for(const query of ['month=13','year=1','month=x','year=2026.5']){const url=new URL('https://test/api?action=finance-state&'+query);await assert.rejects(financeRoute(db,'finance-state',new Request(url),url),e=>e.status===400);}
 for(const action of ['finance-state','finance-original','finance-source','finance-export','finance-history']){const url=new URL('https://test/api?action='+action);await assert.rejects(financeRoute(db,action,new Request(url,{method:'POST'}),url),e=>e.status===405);}
 assert.equal(calls,0);
});

function expenseDb(root){
 const requests=new Map(),calls=[];let stored=structuredClone(root),beforeApply=null;
 const db=async(parts,...values)=>{
  const sql=parts.join('?');calls.push({sql,values});
  if(sql.includes('FROM geane_sheet.finance_requests'))return requests.has(values[0])?[structuredClone(requests.get(values[0]))]:[];
  if(sql.includes('FROM geane_sheet.finance_items'))return stored&&stored.id===values[0]?[structuredClone(stored)]:[];
  if(sql.includes('apply_finance')){
   const payload=JSON.parse(values[1]),prior=requests.get(payload.requestId);
   if(prior){assert.equal(prior.fingerprint,payload.fingerprint);return [{result:{...prior.result,replayed:true}}];}
   if(beforeApply)beforeApply(stored);
   if(stored.version!==payload.version){const error=Error('O lançamento mudou em outra janela.');error.status=409;throw error;}
   stored={...stored,data:payload.data,version:stored.version+1};
   const result={id:stored.id,version:stored.version,replayed:false};requests.set(payload.requestId,{fingerprint:payload.fingerprint,result});return [{result}];
  }
  throw Error('Unexpected expense query: '+sql);
 };
 return {db,calls,root:()=>stored,change:patch=>Object.assign(stored,patch),beforeApply:callback=>{beforeApply=callback;}};
}
const recurringExpense=(data={})=>item('expense',{date:'2026-10-31',description:'Aluguel',category:'Fixas',amount:1000,status:'Pago',paymentMethod:'Pix',notes:'Contrato',recurrence:{mode:'months',months:3},...data},randomUUID());
const occurrenceBody=(root,data={},month='2026-11')=>({requestId:randomUUID(),id:root.id,version:root.version,kind:'expense',occurrenceMonth:month,data});

test('expense payment retries preserve one settlement and a stale second payment cannot reduce the balance',async()=>{
 const expense=recurringExpense({status:'A pagar'}),fixture=expenseDb(expense);
 const request={id:expense.id,version:expense.version,requestId:randomUUID(),amount:350,paidOn:'2026-10-31',dueOn:'2026-12-15',paymentMethod:'Pix'};
 await mutateFinance(fixture.db,'finance-expense-payment',request);
 assert.equal((await mutateFinance(fixture.db,'finance-expense-payment',request)).result.replayed,true);
 assert.equal(fixture.root().data.expenseSettlements.base.payments.length,1);
 assert.equal(fixture.root().data.expenseSettlements.base.payments[0].amount,350);
 await assert.rejects(mutateFinance(fixture.db,'finance-expense-payment',{...request,requestId:randomUUID()}),error=>error.status===409);
 assert.equal(fixture.root().data.amount,1000);
});

test('monthly expense request validation keeps dates in the occurrence month and supports years after 2035',()=>{
 const root=recurringExpense(),body=occurrenceBody(root,{date:'2036-02-29',amount:1000},'2036-02');
 assert.equal(validateFinanceRequest('finance-save',body),true);
 for(const patch of [{id:undefined},{kind:'revenue'},{occurrenceMonth:'2036-13'},{occurrenceMonth:'2036-2'},{data:{date:'2036-03-01'}},{data:{date:'2037-02-29'}},{data:{amount:-1}},{data:[]}])assert.throws(()=>validateFinanceRequest('finance-save',{...body,...patch}),e=>e.status===400);
 assert.throws(()=>validateFinanceRequest('finance-archive',{requestId:randomUUID(),id:root.id,version:3,archived:true,occurrenceMonth:'2026-11'}),e=>e.status===400);
});

test('saving one monthly expense preserves the root, provenance, schedule and other monthly adjustments',async()=>{
 const root=recurringExpense({sourceValues:{A1:'original'},recurrenceOverrides:{'2026-12':{amount:1200}}}),store=expenseDb(root);
 const body=occurrenceBody(root,{date:'2026-11-29',amount:1100,status:'Pago',recurrence:null}),original=structuredClone(body);
 await mutateFinance(store.db,'finance-save',body,{actorName:'Geane'});
 const saved=store.root();assert.equal(saved.version,4);assert.equal(saved.data.date,'2026-10-31');assert.equal(saved.data.amount,1000);assert.equal(saved.data.status,'Pago');assert.deepEqual(saved.data.recurrence,{mode:'months',months:3});assert.deepEqual(saved.data.sourceValues,{A1:'original'});
 assert.deepEqual(saved.data.recurrenceOverrides,{'2026-11':{date:'2026-11-29',amount:1100,status:'Pago'},'2026-12':{amount:1200}});assert.deepEqual(body,original);
 const state=buildFinanceState([saved],settings,{year:2026,month:11,today:'2026-10-31'});assert.equal(state.totals.paidExpenses,1100);assert.equal(state.summary[9].paidExpenses,1000);assert.equal(state.summary[11].paidExpenses,0);assert.equal(state.summary[11].expenses,1200);
});

test('monthly updates store only exceptions and allow an occurrence to return to the series values',async()=>{
 const root=recurringExpense({recurrenceOverrides:{'2026-11':{amount:1100,status:'Pago'}}}),store=expenseDb(root);
 await mutateFinance(store.db,'finance-save',occurrenceBody(root,{date:'2026-11-30',description:'Aluguel',amount:1000,status:'A pagar',paymentMethod:'Pix',notes:'Contrato'}));
 assert.deepEqual(store.root().data.recurrenceOverrides,{});assert.equal(store.root().data.status,'Pago');
});

test('editing or stopping a series retains saved monthly adjustments even if the client omits them',async()=>{
 const root=recurringExpense({recurrenceOverrides:{'2026-11':{status:'Pago'}}}),store=expenseDb(root),data={...root.data,description:'Aluguel reajustado',recurrence:null};delete data.recurrenceOverrides;
 await mutateFinance(store.db,'finance-save',{requestId:randomUUID(),id:root.id,version:3,kind:'expense',data});
 assert.equal(store.root().data.recurrence,null);assert.equal(store.root().data.description,'Aluguel reajustado');assert.deepEqual(store.root().data.recurrenceOverrides,{'2026-11':{date:'2026-11-30',description:'Aluguel',category:'Fixas',amount:1000,status:'Pago',paymentMethod:'Pix',notes:'Contrato'}});
});

test('changing the series start date and amount freezes already-saved monthly expense history',async()=>{
 const root=recurringExpense({recurrenceOverrides:{'2026-11':{status:'Pago'}}}),store=expenseDb(root);
 await mutateFinance(store.db,'finance-save',{requestId:randomUUID(),id:root.id,version:3,kind:'expense',data:{...root.data,date:'2026-10-15',amount:1500,description:'Contrato novo'}});
 const saved=store.root(),paid=saved.data.recurrenceOverrides['2026-11'];assert.equal(paid.date,'2026-11-30');assert.equal(paid.amount,1000);assert.equal(paid.description,'Aluguel');assert.equal(paid.status,'Pago');assert.equal(saved.data.date,'2026-10-15');assert.equal(saved.data.amount,1500);
 const state=buildFinanceState([saved],settings,{year:2026,month:11,today:'2026-10-31'});assert.equal(state.totals.paidExpenses,1000);assert.equal(state.summary[11].expenses,1500);
});

test('moving the initial expense into an already-saved monthly occurrence is rejected even when the client omits overrides',async()=>{
 const root=recurringExpense({date:'2026-01-31',recurrenceOverrides:{'2026-02':{status:'Pago'}}}),store=expenseDb(root),data={...root.data,date:'2026-02-15'};delete data.recurrenceOverrides;
 await assert.rejects(mutateFinance(store.db,'finance-save',{requestId:randomUUID(),id:root.id,version:root.version,kind:'expense',data}),error=>error.status===400&&/mês|mensal|recorrência/i.test(error.message));
 assert.equal(store.calls.filter(call=>call.sql.includes('apply_finance')).length,0);assert.deepEqual(store.root(),root);
 const state=buildFinanceState([store.root()],settings,{year:2026,month:2,today:'2026-10-31'});assert.equal(state.totals.expenses,1000);assert.equal(state.totals.paidExpenses,1000);
});

test('stopped and shortened recurrence keeps paid monthly expenses in totals and permits editing their saved month',async()=>{
 for(const recurrence of [null,{mode:'months',months:1}]){
  const root=recurringExpense({recurrenceOverrides:{'2026-11':{status:'Pago'}}}),store=expenseDb(root);
  await mutateFinance(store.db,'finance-save',{requestId:randomUUID(),id:root.id,version:3,kind:'expense',data:{...root.data,recurrence}});
  const state=buildFinanceState([store.root()],settings,{year:2026,month:11,reportMonth:11,today:'2026-10-31'}),saved=state.expenses.find(row=>row.occurrenceMonth==='2026-11');
  assert(saved.recurrenceDetached);assert.equal(state.totals.expenses,1000);assert.equal(state.totals.paidExpenses,1000);assert.equal(state.report.expensesTotal,1000);assert.equal(state.summary[11].expenses,0);
  const exported=parseCsv(financeCsv(state,'expense'));assert.equal(exported[1][exported[0].indexOf('Recorrência')],'Mensal (mês preservado)');
  await mutateFinance(store.db,'finance-save',occurrenceBody(store.root(),{amount:1050,notes:'Conferido'}));
  const updated=buildFinanceState([store.root()],settings,{year:2026,month:11,today:'2026-10-31'});assert.equal(updated.totals.paidExpenses,1050);assert.equal(store.root().data.amount,1000);assert.equal(store.root().data.recurrenceOverrides['2026-11'].date,'2026-11-30');
 }
});

test('monthly expense retries replay the original operation after the series changed without adding another update',async()=>{
 const root=recurringExpense(),store=expenseDb(root),body=occurrenceBody(root,{status:'Pago'}),first=await mutateFinance(store.db,'finance-save',body);
 const firstFingerprint=JSON.parse(store.calls.find(call=>call.sql.includes('apply_finance')).values[1]).fingerprint;
 const expected=createHash('sha256').update(JSON.stringify((function sorted(value){return Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;})({action:'finance-save',body}))).digest('hex');
 assert.equal(firstFingerprint,expected);
 store.change({archived:true,data:{...store.root().data,recurrence:null},version:5});
 const replay=await mutateFinance(store.db,'finance-save',body);assert.deepEqual(replay.result,{...first.result,replayed:true});assert.equal(store.root().version,5);assert.equal(store.calls.filter(call=>call.sql.includes('apply_finance')).length,1);
 await assert.rejects(mutateFinance(store.db,'finance-save',{...body,data:{status:'A pagar'}}),e=>e.status===400&&/Identificador/.test(e.message));
});

test('monthly edits reject missing, archived, stale or out-of-schedule expense roots',async()=>{
 const root=recurringExpense();
 for(const month of ['2026-10','2027-01']){const store=expenseDb(root);await assert.rejects(mutateFinance(store.db,'finance-save',occurrenceBody(root,{status:'Pago'},month)),e=>e.status===400);assert.equal(store.calls.filter(call=>call.sql.includes('apply_finance')).length,0);}
 for(const patch of [{archived:true},{data:{...root.data,recurrence:null}},{kind:'revenue'}]){const store=expenseDb({...root,...patch});await assert.rejects(mutateFinance(store.db,'finance-save',occurrenceBody(root,{status:'Pago'})),e=>e.status===400);}
 const missing=expenseDb(null);await assert.rejects(mutateFinance(missing.db,'finance-save',occurrenceBody(root,{status:'Pago'})),e=>e.status===404);
 const stale=expenseDb({...root,version:4});await assert.rejects(mutateFinance(stale.db,'finance-save',occurrenceBody(root,{status:'Pago'})),e=>e.status===409);
 const racing=expenseDb(root);racing.beforeApply(stored=>{stored.version++;});await assert.rejects(mutateFinance(racing.db,'finance-save',occurrenceBody(root,{status:'Pago'})),e=>e.status===409);assert.equal(racing.root().data.recurrenceOverrides,undefined);
});

test('an infinite monthly expense after 2035 can be paid without changing the original expense',async()=>{
 const root=recurringExpense({date:'2035-12-31',recurrence:{mode:'infinite'}}),store=expenseDb(root);
 await mutateFinance(store.db,'finance-save',occurrenceBody(root,{date:'2036-02-29',status:'Pago'},'2036-02'));
 assert.deepEqual(store.root().data.recurrenceOverrides,{'2036-02':{status:'Pago'}});assert.equal(store.root().data.date,'2035-12-31');
});

test('expense and monthly report CSV include recurring duration and the correct occurrence number',()=>{
 const root=recurringExpense(),state=buildFinanceState([root],settings,{year:2026,month:11,reportMonth:11,today:'2026-10-31'}),expense=parseCsv(financeCsv(state,'expense')),report=parseCsv(financeCsv(state,'report'));
 assert.deepEqual(expense[0].slice(-3),['Recorrência','Duração','Ocorrência']);assert.deepEqual(expense[1].slice(-3),['Mensal','3 meses','2']);assert.equal(expense[1][0],'2026-11-30');assert.equal(expense[1][4],'A pagar');assert.deepEqual(report[1].slice(-3),['Mensal','3 meses','2']);
 const infinite=buildFinanceState([recurringExpense({recurrence:{mode:'infinite'}})],settings,{year:2027,month:1,today:'2026-10-31'});assert.deepEqual(parseCsv(financeCsv(infinite,'expense'))[1].slice(-3),['Mensal','Infinita','4']);
});

test('ajuste de condições registra no histórico quem alterou, quando e o que mudou',async()=>{
 const plan={version:1,ownerAdjusted:true,baselineReceived:1450,paidCountAtPlanStart:11,allocationStart:1,entitlementPaymentStart:1,
  payments:[{id:'pay-nov',receiptId:'rec-nov',amount:155,paidOn:'2026-11-17',allocations:[{entryId:'e11',amount:155}]}],
  entries:[{id:'e12',number:12,dueOn:'2026-12-16',amount:135}],
  closedSchedules:[{allocationStart:0,allocationEnd:1,entries:[{id:'e11',number:11,dueOn:'2026-11-16',amount:155}]}],
  entitlementAmounts:[135],entitlementPaidBaseline:11,entitlementPaidCount:11,
  originalTerms:{installments:12,paidCount:10,downPayment:0,firstDueOn:'2026-01-16',installmentValue:145,installmentNumberOffset:0}};
 const original={saleDate:'2026-01-16',description:'Plano',total:1740,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16',installmentValueOverride:155,collectionPlan:plan};
 const root={id,kind:'installment',version:3,data:original,archived:false};
 let saved;
 const db=async(parts,...values)=>{const sql=parts.join('?');
  if(sql.includes('finance_requests'))return [];
  if(sql.includes('finance_items'))return [structuredClone(root)];
  if(sql.includes('apply_finance_correction')){saved=JSON.parse(values[0]);return [{result:{id,version:4}}];}
  throw Error('Consulta inesperada '+sql);};
 const body={requestId:randomUUID(),id,version:3,kind:'installment',adjustTerms:true,
  data:{...original,total:1800,installmentValueOverride:null,installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]}};
 const result=await mutateFinance(db,'finance-save',body,{actorName:'Geane',actorId:'user-geane'});
 assert.equal(result.result.version,4);
 assert.equal(saved.main.data.total,1800);
 assert.equal(saved.main.data.collectionPlan.baselineReceived,1490);
 const history=saved.main.data.termHistory;
 assert.equal(history.length,1);
 assert.equal(history[0].byName,'Geane');
 assert.equal(history[0].by,'user-geane');
 assert.match(history[0].on,/^\d{4}-\d{2}-\d{2}$/);
 assert.match(history[0].at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
 const byField=field=>history[0].changes.find(change=>change.field===field);
 assert.deepEqual(byField('total'),{field:'total',label:'Valor total',from:'R$ 1.740,00',to:'R$ 1.800,00'});
 assert.deepEqual(byField('installmentValueChanges'),{field:'installmentValueChanges',label:'Mensalidade a partir da 7ª parcela',from:'R$ 145,00',to:'R$ 155,00'});
 assert.deepEqual(byField('installmentValueOverride'),{field:'installmentValueOverride',label:'Valor por parcela',from:'R$ 155,00',to:'Dividido igualmente'});
});
