import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFinanceState,buildFinanceInsights,recordExpensePayment} from '../lib/finance-engine.js';

const settings={year:2026,selectedMonth:12,reportMonth:12},fixed={today:'2026-12-20'},row=(id,kind,data,extra={})=>({id,kind,version:1,archived:false,data,...extra});
const revenue=(id,patch={})=>row(id,'revenue',{date:'2026-12-10',gross:100,net:95,status:'A receber',paymentMethod:'Pix',...patch});
const expense=(id,patch={})=>row(id,'expense',{date:'2026-12-10',amount:100,status:'A pagar',description:'Despesa sintética',...patch});
const credit=(id,patch={},plan={})=>revenue(id,{date:'2026-11-01',quoted:1000,sale:900,gross:900,net:870,status:'A receber',paymentMethod:'Cartão de crédito',receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{'1':'2026-12-10'},...plan},...patch});
const ledger=(id,patch={})=>row(id,'installment',{saleDate:'2026-01-01',total:1200,downPayment:0,installments:12,paidCount:1,firstDueOn:'2026-01-31',...patch});
const insights=(items,options={})=>buildFinanceState(items,settings,{...fixed,...options}).insights;

test('a partial expense reduces cash on the paid date and carries only the remainder to the new due date',()=>{
 const original=expense('expense',{date:'2026-11-01',amount:500});
 const paid=recordExpensePayment(original,{amount:200,paidOn:'2026-11-09',dueOn:'2026-12-03',paymentMethod:'Pix',paymentId:'first'},'2026-11-09');
 const state=buildFinanceState([{...original,data:paid}],settings,{today:'2026-11-09',year:2026,month:12});
 assert.equal(state.summary[10].paidExpenses,200);
 assert.equal(state.summary[10].payable,0);
 assert.equal(state.summary[11].paidExpenses,0);
 assert.equal(state.summary[11].payable,300);
 assert.equal(state.annual.expenses,500);
 assert.equal(state.insights.expense.year.total,500);
 const final=recordExpensePayment({...original,data:paid},{amount:300,paidOn:'2026-12-03',paymentId:'last'},'2026-12-03');
 const settled=buildFinanceState([{...original,data:final}],settings,{today:'2026-12-03',year:2026});
 assert.equal(settled.annual.paidExpenses,500);
 assert.equal(settled.annual.payable,0);
 assert.equal(settled.expenses.length,2);
});

test('a recurring expense payment affects only that occurrence even if its remainder moves to the next year',()=>{
 const original=expense('series',{date:'2026-11-01',amount:100,recurrence:{mode:'months',months:3}});
 const payment={occurrenceMonth:'2026-12',amount:40,paidOn:'2026-12-10',dueOn:'2027-01-05',paymentId:'part'};
 assert.throws(()=>recordExpensePayment(original,{...payment,dueOn:null},'2026-12-10'),/nova data/);
 assert.throws(()=>recordExpensePayment(original,{...payment,amount:101},'2026-12-10'),/saldo/);
 const data=recordExpensePayment(original,payment,'2026-12-10');
 const state=buildFinanceState([{...original,data}],settings,{today:'2026-12-10',year:2027,month:1});
 assert.equal(state.summary[0].payable,160);
 assert.equal(state.insights.expense.month.pending,160);
 assert.equal(state.expenses.find(row=>row.id==='series:2027-01').amount,100);
 assert.equal(state.expenses.find(row=>row.id==='series:2026-12').amount,60);
 assert.equal(original.data.amount,100);
});

test('four periods expose exact calendar boundaries and next thirty days follows today rather than the selected month',()=>{
 const data=insights([],{year:2030,month:7});assert.equal(data.periods.month.from,'2030-07-01');assert.equal(data.periods.month.to,'2030-07-31');assert.equal(data.periods.year.to,'2030-12-31');assert.equal(data.periods.nextMonth.from,'2030-08-01');assert.equal(data.periods.next30.from,'2026-12-20');assert.equal(data.periods.next30.to,'2027-01-18');
 const december=insights([]);assert.equal(december.periods.nextMonth.from,'2027-01-01');assert.equal(december.periods.nextMonth.to,'2027-01-31');
});
test('bank revenue combines actual-date confirmations with unconfirmed due-date amounts while recording the sale once',()=>{
 const data=insights([credit('card'),revenue('pending',{date:'2026-12-25',gross:100,net:90,sale:0,quoted:0})]);
 assert.equal(data.revenue.month.receivedGross,300);assert.equal(data.revenue.month.netReceived,290);assert.equal(data.revenue.month.pendingGross,100);assert.equal(data.revenue.month.netPending,90);assert.equal(data.revenue.month.netExpected,380);assert.equal(data.revenue.month.gross,400);assert.equal(data.revenue.month.fees,20);assert.equal(data.revenue.month.sales,0);assert.equal(data.revenue.year.sales,900);assert.equal(data.revenue.year.quoted,1000);
 assert.equal(data.revenue.nextMonth.netPending,290);assert.equal(data.revenue.nextMonth.sales,0);assert.equal(data.revenue.next30.netPending,380);assert.equal(data.revenue.next30.netReceived,0);
});
test('late confirmation moves cash to its actual month and removes that receipt from its old expected month',()=>{
 const items=[credit('late',{date:'2026-10-02',gross:300,net:285,sale:300},{installments:1,confirmations:{'1':'2026-12-05'}})],november=insights(items,{month:11}),december=insights(items);
 assert.equal(november.revenue.month.gross,0);assert.equal(november.revenue.month.netExpected,0);assert.equal(december.revenue.month.netReceived,285);assert.equal(december.revenue.month.netPending,0);assert.equal(december.revenue.year.netExpected,285);
});
test('anticipated card credit produces a single next-day bank entry, independent of the patient installment count',()=>{
 const data=insights([credit('advance',{date:'2026-12-31',gross:1000,net:970,sale:1000},{mode:'advance',installments:12,confirmations:{}})]);
 assert.equal(data.revenue.month.sales,1000);assert.equal(data.revenue.month.netPending,0);assert.equal(data.revenue.nextMonth.pendingCount,1);assert.equal(data.revenue.nextMonth.gross,1000);assert.equal(data.revenue.nextMonth.netPending,970);assert.equal(data.revenue.next30.netPending,970);
});
test('all revenue periods preserve archival and actual cancellation without manufacturing pending cash',()=>{
 const actual=credit('cancelled-plan',{status:'Cancelado'}),data=insights([revenue('cancelled',{status:'Cancelada'}),{...revenue('archived'),archived:true},actual]);
 assert.equal(data.revenue.month.netReceived,290);assert.equal(data.revenue.month.netPending,0);assert.equal(data.revenue.nextMonth.netPending,0);assert.equal(data.revenue.year.sales,0);assert.equal(data.revenue.year.netExpected,290);
});
test('canonical root UUIDs and payment-child markers prevent repeated sales while preserving real collection cash',()=>{
 const parent=revenue('sale',{sale:1000,quoted:1200,status:'Recebido'}),old={...parent,version:0,data:{...parent.data,sale:9999,net:9999}},childA=revenue('collection',{installmentId:'debt',sale:1000,quoted:1200,status:'Recebido'}),childB=revenue('split',{chartProcedureId:'procedure',sale:1000,quoted:1200,status:'Recebido'}),data=insights([old,parent,childA,childB]);
 assert.equal(data.revenue.month.sales,1000);assert.equal(data.revenue.month.quoted,1200);assert.equal(data.revenue.month.receivedCount,3);assert.equal(data.revenue.month.netReceived,285);
 const archived={...parent,version:2,archived:true};assert.equal(insights([parent,archived]).revenue.month.netExpected,0);
});
test('quotes do not become cash and scheduled legacy receipts remain pending without changing imported totals',()=>{
 const items=[revenue('quote',{quoted:5000,sale:0,gross:null,net:null}),revenue('scheduled',{status:'Agendado',gross:100,net:90})],state=buildFinanceState(items,settings,fixed);
 assert.equal(state.insights.revenue.month.quoted,5000);assert.equal(state.insights.revenue.month.netReceived,0);assert.equal(state.insights.revenue.month.netPending,90);assert.equal(state.insights.revenue.month.count,1);assert.equal(state.totals.receivable,0);assert.equal(state.report.received,90);
});
test('unknown monetary subsets remain explicit and do not infer net or a negative fee from known gross alone',()=>{
 const data=insights([revenue('unknown-pending',{net:null}),revenue('unknown-received',{gross:200,net:null,status:'Recebido'}),revenue('known',{gross:90,net:90}),revenue('unknown-gross',{gross:null,net:70})]).revenue.month;
 assert.equal(data.count,4);assert.equal(data.netExpected,160);assert.equal(data.netReceived,0);assert.equal(data.netPending,160);assert.equal(data.unknownNetCount,2);assert.equal(data.unknownReceivedNetCount,1);assert.equal(data.receivedCount,1);assert.equal(data.unknownPendingNetCount,1);assert.equal(data.pendingCount,3);assert.equal(data.unknownGrossCount,1);assert.equal(data.unknownPendingGrossCount,1);assert.equal(data.fees,0);assert.equal(data.unknownFeeCount,3);
 const explicit=insights([revenue('known-manual-fee',{gross:null,net:95,feeOverride:5})]).revenue.month;assert.equal(explicit.netPending,95);assert.equal(explicit.unknownGrossCount,1);assert.equal(explicit.fees,5);assert.equal(explicit.unknownFeeCount,0);
});
test('invalid plans and undated records are retained as uncertainty instead of fallback confirmed cash',()=>{
 const data=insights([credit('invalid',{}, {mode:'invalid'}),revenue('undated',{date:null,status:'Recebido',gross:100,net:90})]);
 for(const key of Object.keys(data.periods)){assert.equal(data.revenue[key].netReceived,0);assert.equal(data.revenue[key].invalidPlanCount,1);assert.equal(data.revenue[key].unknownDateCount,1);}
});
test('next-thirty-day expense recurrence crosses the year and preserves a single explicitly saved monthly exception',()=>{
 const recurring=expense('rent',{date:'2026-12-05',amount:100,status:'Pago',recurrence:{mode:'infinite'},recurrenceOverrides:{'2027-01':{amount:150,status:'A pagar',date:'2027-01-07'}}}),data=insights([recurring]);
 assert.equal(data.expense.month.total,100);assert.equal(data.expense.month.paid,100);assert.equal(data.expense.nextMonth.total,150);assert.equal(data.expense.nextMonth.pending,150);assert.equal(data.expense.nextMonth.count,1);assert.equal(data.expense.next30.total,150);assert.equal(data.expense.next30.pending,150);
 const distant=insights([recurring],{year:2030,month:7});assert.equal(distant.expense.month.pending,100);assert.equal(distant.expense.year.pending,1200);assert.equal(distant.expense.next30.pending,150);
});
test('stopped and finite series retain paid exceptions without inventing later monthly expenses',()=>{
 const stopped=expense('stopped',{date:'2026-12-05',status:'Pago',recurrence:null,recurrenceOverrides:{'2027-01':{amount:150,status:'Pago',date:'2027-01-07'}}}),finite=expense('finite',{date:'2026-11-30',amount:25,recurrence:{mode:'months',months:2}}),data=insights([stopped,finite],{today:'2027-01-10'});
 assert.equal(data.expense.nextMonth.total,150);assert.equal(data.expense.nextMonth.paid,150);assert.equal(data.expense.nextMonth.pending,0);assert.equal(data.expense.nextMonth.count,1);assert.equal(data.expense.next30.total,0);assert.equal(data.expense.year.total,150);
 const hidden=insights([{...stopped,archived:true},{...finite,archived:true}]);assert.equal(hidden.expense.year.total,0);assert.equal(hidden.expense.nextMonth.total,0);
});
test('expense unknown counts match paid, pending and overdue subsets while preserving known values',()=>{
 const data=insights([expense('unknown-overdue',{date:'2026-12-01',amount:null}),expense('known-future',{date:'2026-12-25',amount:200}),expense('paid',{date:'2026-12-10',amount:50,status:'Pago'}),expense('cancelled',{amount:900,status:'Cancelado'})]).expense.month;
 assert.equal(data.total,250);assert.equal(data.paid,50);assert.equal(data.pending,200);assert.equal(data.overdue,0);assert.equal(data.overdueCount,1);assert.equal(data.unknownOverdueAmountCount,1);assert.equal(data.unknownPendingAmountCount,1);assert.equal(data.unknownPaidAmountCount,0);assert.equal(data.unknownAmountCount,1);
});
test('monthly ledger due dates keep the original anchor while legacy debt retains thirty-day intervals, and neither becomes bank revenue',()=>{
 const monthly=ledger('monthly',{saleDate:'2027-01-31',firstDueOn:'2027-01-31',schedule:'monthly',scheduleAnchorOn:'2027-01-31',installmentNumberOffset:0,installmentAmounts:Array(12).fill(100)}),legacy=ledger('legacy',{saleDate:'2027-01-31',firstDueOn:'2027-01-31'}),data=insights([monthly,legacy],{year:2027,month:2,today:'2027-02-01'});
 assert.equal(data.installment.month.pendingGross,100);assert.equal(data.installment.month.pendingCount,1);assert.equal(data.installment.nextMonth.pendingGross,200);assert.equal(data.installment.next30.pendingGross,200);assert.equal(data.revenue.month.netExpected,0);assert.equal(data.revenue.year.sales,0);
});
test('ledger forecasts exclude paid installments, count malformed debt as unknown and remain separate from captured receipt plans',()=>{
 const debt=ledger('debt',{saleDate:'2026-12-01',firstDueOn:'2026-12-01',paidCount:1,total:300,installments:3}),invalid=ledger('invalid',{paidCount:4,installments:3}),capture=credit('capture',{date:'2026-12-01',gross:100,net:97,sale:0,installmentId:'debt'},{mode:'advance',installments:1,confirmations:{}}),data=insights([debt,invalid,capture]);
 assert.equal(data.installment.month.pendingGross,100);assert.equal(data.installment.month.pendingCount,1);assert.equal(data.installment.month.unknownCount,1);assert.equal(data.installment.nextMonth.pendingGross,100);assert.equal(data.revenue.month.netPending,97);assert.equal(data.revenue.month.sales,0);
});
test('fractional historical net values retain their precision and insights never mutate their inputs',()=>{
 const items=[revenue('fraction',{status:'Recebido',gross:500,net:479.2675}),expense('fraction-expense',{amount:100.005,status:'Pago'})],before=structuredClone(items),data=buildFinanceInsights(items,{year:2026,month:12,today:fixed.today});
 assert.equal(data.revenue.month.netReceived,479.2675);assert.equal(data.revenue.month.fees,20.7325);assert.equal(data.expense.month.paid,100.005);assert.deepEqual(items,before);
});
