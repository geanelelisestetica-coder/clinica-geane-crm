import test from 'node:test';
import assert from 'node:assert/strict';
import {financeCommercialRows,projectFinancialItems} from '../lib/integration.js';
import {buildFinanceState} from '../lib/finance-engine.js';
import {readFinance,financeCsv} from '../lib/finance-repository.js';
import {parseCsv} from '../lib/core.js';

const today='2026-11-18',personId='p',patients=[{id:personId,name:'Paciente de teste'}],options={today,year:2026,month:11};
const budget=(patch={},extra={})=>({id:'budget',person_id:personId,kind:'budget',archived:false,created_at:'2026-11-18',data:{mode:'proposal',status:'presented',presentedOn:'2026-11-16',scheduledOn:'2026-11-20',title:'Clube e bioestimulador',items:[{id:'one',quantity:1,unitPrice:1900},{id:'two',quantity:1,unitPrice:2520}],discountType:'amount',discountValue:200,total:999,...patch},...extra});
const revenue=(id,data)=>({id,kind:'revenue',archived:false,data:{patient:'Paciente de teste',personId,date:today,status:'Recebido',...data}});
function state(items=[],entries=[budget()],extra={}){const commercialRows=financeCommercialRows(items,{entries,patients,today,...extra});return buildFinanceState(items,{}, {...options,commercialRows});}

test('presented chart budgets include discounts in month, annual, insights and CSV without posting sales, receipts or debts',()=>{
 const items=[revenue('assessment',{sale:100,gross:100,net:100}),revenue('legacy',{personId:'other',quoted:1410,sale:1410,gross:0,net:0})],before=buildFinanceState(items,{},options),after=state(items);
 assert.equal(after.totals.quoted,5730);assert.equal(after.totals.appointments,3);assert.equal(after.totals.closed,2);assert.equal(after.totals.closedValue,1510);assert.equal(after.totals.conversion,2/3);
 assert.equal(after.summary[10].quoted,5730);assert.equal(after.annual.quoted,5730);assert.equal(after.insights.revenue.month.quoted,5730);assert.equal(after.insights.revenue.year.quoted,5730);
 const quote=after.commercialRows.find(row=>row.id==='budget');assert.deepEqual([quote.date,quote.quoted,quote.sale],['2026-11-16',4220,0]);
 for(const key of ['sales','received','receivable','expenses','cashBalance','fees'])assert.equal(after.totals[key],before.totals[key],key);
 for(const key of ['items','revenue','receipts','installments'])assert.deepEqual(after[key],before[key],key);
 const csv=parseCsv(financeCsv(after,'annual')),index=csv[0].indexOf('Valor orçado');assert(index>=0);assert.equal(csv.find(row=>row[0]==='Novembro')[index],'5730');
});

test('drafts, cancelled or archived budgets, undated plans and future presentations do not count',()=>{
 const invalid=[budget({status:'draft'}),budget({status:'cancelled'}),budget({}, {archived:true}),budget({presentedOn:null}),budget({presentedOn:'2026-11-19'}),budget({presentedOn:'2026-02-30'}),budget({mode:'procedure-plan',status:'planned',presentedOn:null},{kind:'planning'}),budget({items:[{quantity:1}]})];
 for(const entry of invalid)assert.equal(state([], [entry]).totals.quoted,0,JSON.stringify(entry));
 const previous=state([], [budget({presentedOn:'2026-10-31'})]);assert.equal(previous.totals.quoted,0);assert.equal(previous.summary[9].quoted,4220);
 const legacy=budget({mode:undefined,status:undefined});assert.equal(state([], [legacy]).totals.quoted,4220);
});

test('contract conversion counts a proposal once, uses negotiated sale and ignores subsequent collections and bank reversals',()=>{
 const entry=budget();entry.data.items[0].contractId='contract';
 const contract={id:'contract',kind:'contract',person_id:personId,data:{amount:1800,status:'active',proposalSource:{entryId:'budget',itemId:'one'}}};
 const sale=revenue('contract',{chartContractId:'contract',sale:1800,quoted:1814.03,gross:600,net:580,paymentReversal:{reason:'Corrigir depósito'}}),collection=revenue('collection',{chartContractId:'contract',installmentId:'ledger',sale:0,gross:600,net:580});
 const result=state([sale,collection],[entry],{contracts:[contract]});assert.equal(result.totals.quoted,4220);assert.equal(result.totals.closedValue,1800);assert.equal(result.totals.closed,1);assert.equal(result.totals.appointments,1);assert.equal(result.commercialRows.length,1);
 const unrelated=revenue('unrelated',{quoted:300,sale:0,gross:0,net:0});assert.equal(state([sale,unrelated],[entry],{contracts:[contract]}).totals.quoted,4520);
 const wrongOwner=state([sale],[entry],{contracts:[{...contract,person_id:'another'}]});assert.equal(wrongOwner.commercialRows.find(row=>row.id==='budget').sale,0);
});

test('cancelled realizations retain the offered budget and cannot become a closed sale',()=>{
 const entry=budget({mode:undefined,status:undefined});entry.data.items[0].procedureId='procedure';
 const items=[revenue('procedure',{crmProcedureId:'procedure',quoted:4220,sale:4220,gross:0,net:0})],procedures=[{id:'procedure',person_id:personId,procedure_key:'other',status:'cancelled',amount:4220,performed_on:today}];
 const projected=projectFinancialItems(items,{patients,procedures}),result=state(projected,[entry]);assert.equal(result.totals.quoted,4220);assert.equal(result.totals.sales,0);assert.equal(result.totals.closedValue,0);assert.equal(result.totals.closed,0);assert.equal(result.totals.received,0);
});

test('relationship quotes and legacy financial quote rows remain commercial records independent of cash',()=>{
 const quotes=[{id:'q',person_id:personId,presented_on:'2026-11-03',amount:'500.10',status:'open'},{id:'closed',presented_on:'2026-11-04',amount:900,status:'closed'},{id:'cancelled',presented_on:'2026-11-02',amount:300,status:'cancelled'}];
 const result=state([],[],{quotes});assert.equal(result.totals.quoted,1400.1);assert.equal(result.totals.closedValue,900);assert.equal(result.totals.closed,1);assert.equal(result.totals.sales,0);assert.equal(result.totals.received,0);
 assert.equal(state([revenue('future',{date:'2026-12-01',quoted:200,sale:0})],[]).summary[11].quoted,200);
});

test('readFinance reads the stored chart proposal in a read-only snapshot and exposes it in both commercial summaries',async()=>{
 const entry=budget(),queries=[];
 const db=(parts)=>{const sql=parts.join('?');queries.push(sql);if(sql.includes('finance_settings'))return Promise.resolve([{version:1,value:{}}]);if(sql.includes('patient_chart_entries'))return Promise.resolve([structuredClone(entry)]);if(sql.includes('people'))return Promise.resolve([{id:personId,identity_name:'Paciente de teste'}]);return Promise.resolve([]);};
 db.transaction=async(queries,options)=>{assert.equal(options.readOnly,true);assert.equal(options.isolationLevel,'RepeatableRead');return Promise.all(queries);};
 const result=await readFinance(db,options);assert.equal(result.totals.quoted,4220);assert.equal(result.crmSummary.quotedAmount,4220);assert.equal(result.crmSummary.quotesCount,1);assert.equal(result.totals.sales,0);assert.equal(result.totals.received,0);assert.equal(result.items.length,0);assert(queries.every(q=>q.trimStart().startsWith('SELECT')));
});

test('follow-up status uses pending quote items rather than cash or total sale',()=>{
 const entry=budget({items:[{id:'one',name:'Pendente',quantity:1,unitPrice:100},{id:'two',name:'Feito',quantity:1,unitPrice:200,status:'performed',procedureId:'done'}]});
 const row=state([], [entry]).commercialRows[0];assert.equal(row.quoteStatus,'partial');assert.equal(row.openItemCount,1);assert.deepEqual(row.pendingItemNames,['Pendente']);assert.equal(row.sale,0);
 entry.data.items[0].contractId='contract';assert.equal(state([], [entry]).commercialRows[0].quoteStatus,'closed');entry.data.items=[];assert.equal(state([], [budget()]).commercialRows[0].quoteStatus,'open');
});

test('standalone contract is quoted and closed before receipt; monthly installment cash stays separate',()=>{
 const contract={id:'contract',kind:'contract',person_id:personId,data:{title:'Botox',amount:1100,contractedOn:'2026-11-16',status:'active'}};
 const items=[revenue('contract',{chartContractId:'contract',date:'2026-11-17',quoted:0,sale:1100,gross:1100,net:1000,status:'A receber'})];
 const projected=projectFinancialItems(items,{patients,contracts:[contract]}),before=buildFinanceState(projected,{},options),result=state(projected,[],{contracts:[contract]});
 assert.equal(result.totals.quoted,1100);assert.equal(result.totals.closedValue,1100);assert.equal(result.totals.received,0);assert.equal(result.commercialRows[0].date,'2026-11-16');assert.equal(result.commercialRows[0].source,'contract');assert.deepEqual(result.commercialRows[0].financeIds,['contract']);assert.equal(result.commercialRows[0].quoteStatus,'closed');
 for(const key of ['sales','received','receivable','cashBalance','fees'])assert.equal(result.totals[key],before.totals[key],key);assert.deepEqual(result.items,before.items);assert.equal(items[0].data.quoted,0);
});
test('explicit 7000 offer dominates linked 5000 contract regardless receipt and stays in presentation month',()=>{
 const entry=budget({presentedOn:'2026-10-20',discountValue:0,items:[{id:'one',quantity:1,unitPrice:7000,contractId:'contract'}]}),contract={id:'contract',kind:'contract',person_id:personId,data:{title:'Tratamento',amount:5000,contractedOn:today,status:'active',procedureId:'done',proposalSource:{entryId:'budget',itemId:'one'}}},procedures=[{id:'done',person_id:personId,status:'active',amount:5000,performed_on:today}];
 for(const items of [[],[revenue('contract',{chartContractId:'contract',sale:5000,quoted:0,gross:0,net:0,status:'A receber'}),revenue('collection',{chartContractId:'contract',installmentId:'ledger',sale:0,gross:500,net:500})]]){
 const rows=financeCommercialRows(items,{entries:[entry],contracts:[contract],procedures,patients,today});assert.equal(rows.length,1);assert.equal(rows[0].quoted,7000);assert.equal(rows[0].sale,5000);assert.equal(rows[0].date,'2026-10-20');assert.equal(rows[0].quoteStatus,'closed');
 }
});
test('standalone procedure needs no receipt and explicit financial quote wins over procedure sale',()=>{
 const procedure={id:'proc',person_id:personId,status:'active',amount:5000,performed_on:today,procedure_key:'other'};
 const noReceipt=state([],[],{procedures:[procedure]});assert.equal(noReceipt.totals.quoted,5000);assert.equal(noReceipt.totals.closedValue,5000);assert.equal(noReceipt.totals.received,0);
 const items=[revenue('proc',{crmProcedureId:'proc',quoted:7000,sale:5000,gross:0,net:0,status:'A receber'})];const rows=financeCommercialRows(items,{procedures:[procedure],patients,today});assert.equal(rows.length,1);assert.equal(rows[0].quoted,7000);assert.equal(rows[0].sale,5000);assert.deepEqual(rows[0].financeIds,['proc']);
});
test('cancelled explicit source is not resurrected via a linked procedure or contract and unrelated names never link',()=>{
 const procedure={id:'proc',person_id:personId,status:'active',amount:5000,performed_on:today},entry=budget({status:'cancelled',items:[{id:'one',quantity:1,unitPrice:7000,procedureId:'proc'}]});
 assert.equal(state([revenue('proc',{crmProcedureId:'proc',quoted:0,sale:5000})],[entry],{procedures:[procedure]}).totals.quoted,0);
 assert.equal(state([], [entry],{procedures:[{...procedure,person_id:'other'}]}).totals.quoted,5000);
 const contract={id:'c',kind:'contract',person_id:personId,data:{amount:5000,contractedOn:today,status:'active',proposalSource:{entryId:'budget',itemId:'one'}}};assert.equal(state([], [entry],{contracts:[contract]}).totals.quoted,0);
});
test('contract session metadata deduplicates child procedures and inactive or future transactions are excluded',()=>{
 const contract={id:'c',kind:'contract',person_id:personId,data:{amount:1100,contractedOn:today,status:'active'}},procedure={id:'p1',person_id:personId,status:'active',amount:1100,performed_on:today},meta={id:'meta',kind:'procedure-detail',person_id:personId,data:{procedureId:'p1',contractSession:{targetType:'contract',targetId:'c',itemId:'primary'}}};
 assert.equal(state([],[],{contracts:[contract],procedures:[procedure],contextEntries:[meta]}).totals.quoted,1100);
 for(const status of ['cancelled','superseded'])assert.equal(state([],[],{procedures:[{...procedure,status}]}).totals.quoted,0);
 assert.equal(state([],[],{contracts:[{...contract,data:{...contract.data,status:'cancelled'}}]}).totals.quoted,0);
 assert.equal(state([],[],{procedures:[{...procedure,performed_on:'2026-12-01'}]}).annual.quoted,0);
});

test('CRM closed amount is actual negotiated value not the higher quote',async()=>{const {crmFinancialSummary}=await import('../lib/integration.js');const summary=crmFinancialSummary({year:2026,month:11,today,quotes:[{presented_on:today,amount:7000,closedAmount:5000,status:'closed'}]});assert.equal(summary.quotedAmount,7000);assert.equal(summary.closedQuotesAmount,5000);});
