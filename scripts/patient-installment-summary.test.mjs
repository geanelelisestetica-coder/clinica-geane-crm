import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFinanceState} from '../lib/finance-engine.js';
import {patientFinancialState,projectFinancialItems} from '../lib/integration.js';
await import('../public/patient-chart-financial.js');
const build=globalThis.GeaneChartFinancialSummary.build;
const ledger=(id='ledger',extra={},patch={})=>({id,kind:'installment',version:1,archived:false,data:{personId:'p',patient:'Paciente sintética',description:'Contrato de teste',saleDate:'2026-09-18',total:3240,downPayment:0,installments:12,paidCount:1,firstDueOn:'2026-10-19',...extra},...patch});
const detail=(installments,procedures=[],items=[],receipts=[])=>({patient:{id:'p'},procedures,financial:{installments,items,receipts}});
const proc=(id,amount,extra={})=>({id,person_id:'p',status:'active',version:1,amount,performed_on:'2026-09-18',procedure_key:'botox',...extra});
const receipt=(id,gross,extra={})=>({id,kind:'revenue',version:1,archived:false,data:{personId:'p',gross,net:gross,paymentMethod:'Pix',status:'Recebido',...extra}});

test('a patient with only a linked installment displays 3240 contracted, 270 paid, 2970 remaining and zero bank cash',()=>{
 const row=ledger(),before=structuredClone(row),result=build(detail([row]));
 assert.equal(result.total,3240);assert.equal(result.paid,270);assert.equal(result.balance,2970);assert.equal(result.cashReceived,0);assert.equal(result.paidPercentage,8.33);assert.equal(result.procedureCount,0);assert.equal(result.installmentCount,1);assert.equal(result.count,1);assert.equal(result.rows[0].sourceType,'installment');assert.equal(result.rows[0].paymentSource,'installment');assert.equal(result.rows[0].performedOn,'2026-09-18');assert.deepEqual(row,before);
});
test('backend exposes calculated installment progress separately from actual cash and financial sale totals',()=>{
 const state=patientFinancialState(buildFinanceState([ledger()],{}, {today:'2026-11-06',year:2026,month:11}),'p');
 assert.deepEqual(state.installmentSummary,{count:1,total:3240,paid:270,balance:2970,unknownTotalCount:0,unknownPaidCount:0,unknownBalanceCount:0});assert.equal(state.installments[0].computed.nextLabel,'2ª de 12');assert.equal(state.installments[0].nextDueOn,'2026-11-18');assert.equal(state.summary.netReceived,0);assert.equal(state.summary.sales,0);
});
test('same-name rows without an explicit patient UUID and unrelated historical sales do not enter the patient totals',()=>{
 const unlinked=ledger('unlinked',{personId:undefined}),legacy=receipt('old-sale',0,{personId:undefined,patient:'Paciente sintética',sale:3240,net:0}),result=build(detail([ledger(),unlinked],[],[legacy]));
 assert.equal(result.total,3240);assert.equal(result.installmentCount,1);assert.equal(result.cashReceived,0);
});
test('an explicitly linked procedure and its ledger count as one contract and never add the same payment twice',()=>{
 const row=ledger('linked',{chartProcedureId:'procedure',total:1000,downPayment:200,installments:8,paidCount:1,initialReceiptId:'initial'}),initial=receipt('initial',200,{crmProcedureId:'procedure',chartProtocolInstallmentId:'linked'}),child=receipt('child',100,{installmentId:'linked',net:90}),procedure=proc('procedure',1000,{financeReceipt:initial}),result=build(detail([row],[procedure],[initial,child]));
 assert.equal(result.count,1);assert.equal(result.procedureCount,1);assert.equal(result.installmentCount,1);assert.equal(result.total,1000);assert.equal(result.paid,300);assert.equal(result.balance,700);assert.equal(result.cashReceived,290);assert.deepEqual(result.rows[0].installmentIds,['linked']);
});
test('the exact initial receipt UUID can connect a ledger to its procedure without matching description text',()=>{
 const initial=receipt('initial',100,{crmProcedureId:'procedure'}),row=ledger('linked',{total:1000,downPayment:100,installments:9,paidCount:1,initialReceiptId:'initial'}),result=build(detail([row],[proc('procedure',1000,{financeReceipt:initial})],[initial]));
 assert.equal(result.count,1);assert.equal(result.total,1000);assert.equal(result.paid,200);assert.equal(result.cashReceived,100);
});
test('a ledger tracking only the remaining part of a procedure combines its history with a separate confirmed entry',()=>{
 const row=ledger('remaining',{chartProcedureId:'procedure',total:600,downPayment:0,installments:3,paidCount:2}),initial=receipt('separate-entry',400,{crmProcedureId:'procedure'}),result=build(detail([row],[proc('procedure',1000,{financeReceipt:initial})],[initial]));
 assert.equal(result.total,1000);assert.equal(result.paid,800);assert.equal(result.balance,200);assert.equal(result.cashReceived,400);
});
test('full-scope ledger history and procedure confirmations describe the same paid amount',()=>{
 const row=ledger('full',{chartProcedureId:'procedure',total:1000,downPayment:0,installments:10,paidCount:4}),initial=receipt('primary',400,{crmProcedureId:'procedure'}),result=build(detail([row],[proc('procedure',1000,{financeReceipt:initial})],[initial]));
 assert.equal(result.paid,400);assert.equal(result.cashReceived,400);assert.equal(result.balance,600);
});
test('deduplication uses ledger UUID and newest version rather than a procedure or patient name',()=>{
 const first=ledger('same',{total:1000,installments:10,paidCount:1}),latest=ledger('same',{total:1000,installments:10,paidCount:2},{version:2}),other=ledger('independent',{total:1000,installments:10,paidCount:3}),result=build(detail([first,other]),[],{installments:[latest]});
 assert.equal(result.installmentCount,2);assert.equal(result.total,2000);assert.equal(result.paid,500);assert.equal(result.balance,1500);
});
test('a newer archived or reassigned ledger suppresses an older active copy',()=>{
 const first=ledger('same'),archived={...first,version:2,archived:true},reassigned=ledger('same',{personId:'another'},{version:3});
 assert.equal(build(detail([first]),[],{installments:[],archivedItems:[archived]}).count,0);assert.equal(build(detail([first]),[],{installments:[reassigned]}).count,0);
});
test('missing historical payment counts remain unknown instead of being declared paid or becoming bank cash',()=>{
 for(const patch of [{paidCount:null},{downPayment:null},{installments:null}]){const result=build(detail([ledger('incomplete',patch)]));assert.equal(result.total,3240);assert.equal(result.rows[0].paid,null);assert.equal(result.rows[0].balance,null);assert.equal(result.unknownPaidCount,1);assert.equal(result.paidPercentage,null);assert.equal(result.cashReceived,0);}
});
test('monthly cent schedules and declared manual patient payments retain their existing meaning',()=>{
 const monthly=ledger('monthly',{chartProcedureId:'procedure',total:1000,downPayment:83.34,installments:11,paidCount:1,schedule:'monthly',installmentAmounts:[83.34,83.34,83.34,...Array(8).fill(83.33)]}),result=build(detail([monthly],[proc('procedure',1000)]));assert.equal(result.paid,166.68);assert.equal(result.cashReceived,0);
 const declared=build(detail([monthly],[proc('procedure',1000)]),[{id:'meta',kind:'procedure-detail',version:1,data:{procedureId:'procedure',patientPaidAmount:500}}]);assert.equal(declared.paid,500);assert.equal(declared.rows[0].paymentSource,'declared');
});
test('later linked installments advance the paid total beyond an old declared entry without adding that entry twice',()=>{
 const initial=receipt('entry',100,{crmProcedureId:'procedure',chartProtocolInstallmentId:'contract'}),metadata=[{id:'meta',kind:'procedure-detail',version:1,data:{procedureId:'procedure',patientPaidAmount:100,protocol:{type:'annual-club',paymentMethod:'pix'}}}],base=ledger('contract',{chartProcedureId:'procedure',total:1200,downPayment:100,installments:11,paidCount:0,initialReceiptId:'entry'}),procedure=proc('procedure',1200,{financeReceipt:initial});
 const before=build(detail([base],[procedure],[initial]),metadata);assert.equal(before.paid,100);assert.equal(before.balance,1100);
 const later=ledger('contract',{...base.data,paidCount:2},{version:3}),result=build(detail([base],[procedure],[initial]),metadata,{installments:[later]});assert.equal(result.paid,300);assert.equal(result.balance,900);assert.equal(result.cashReceived,100);assert.equal(result.rows[0].paymentSource,'installment');
});
test('ledger confirmations use net cash only and a known gross never fills an unknown historical net',()=>{
 const row=ledger('contract',{total:1000,installments:10,paidCount:1}),confirmed=receipt('receipt',100,{net:95,installmentId:'contract'}),known=build(detail([row],[],[confirmed]));assert.equal(known.paid,100);assert.equal(known.cashReceived,95);
 const unknown=build(detail([row],[],[{...confirmed,data:{...confirmed.data,net:null}}]));assert.equal(unknown.cashReceived,0);assert.equal(unknown.unknownCashCount,1);
});
test('an unselected patient cannot aggregate the global Finance state',()=>{
 const result=build({},[],{installments:[ledger()],revenue:[receipt('cash',100)]});assert.equal(result.count,0);assert.equal(result.cashReceived,0);
});
test('fresh pending receipt slices replace stale confirmed copies before calculating cash and patient payment',()=>{
 const old=receipt('receipt',100,{crmProcedureId:'procedure',net:95,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':'2026-10-20'}}}),fresh={...old,version:2,data:{...old.data,status:'A receber',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}}},paidSlice={rootId:old.id,rootVersion:1,number:1,gross:100,net:95,receivedOn:'2026-10-20'},pendingSlice={...paidSlice,rootVersion:2,receivedOn:null},input=detail([],[proc('procedure',100,{financeReceipt:old})],[old],[paidSlice]);
 const result=build(input,[],{revenue:[fresh],receipts:[pendingSlice]});assert.equal(result.cashReceived,0);assert.equal(result.paid,0);assert.equal(result.balance,100);
 // A current root with no cached slices falls back to its own confirmations;
 // slices from an older root version cannot resurrect a cleared confirmation.
 const rootOnly=build(input,[],{revenue:[fresh],receipts:[]});assert.equal(rootOnly.cashReceived,0);assert.equal(rootOnly.paid,0);
 const unstamped=build({...input,financial:{...input.financial,receipts:[{...paidSlice,rootVersion:undefined}]}},[],{revenue:[fresh],receipts:[{...pendingSlice,rootVersion:undefined}]});assert.equal(unstamped.cashReceived,0);assert.equal(unstamped.paid,0);
});
