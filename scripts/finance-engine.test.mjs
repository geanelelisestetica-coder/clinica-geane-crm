import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildFinanceState,calculateFinanceInstallment,validateFinanceData,validateFinanceSettings,validFinanceDay,addFinanceDays,addFinanceMonths,financeExpenseOccurrence,financeToday,adjustFinanceInstallment,replanFinanceInstallment,recordFinancePayment,installmentValueAt,installmentValueChanges,installmentScheduleTotal} from '../lib/finance-engine.js';
import {randomUUID} from 'node:crypto';
const row=(kind,data,id=kind)=>({id,kind,version:1,data});
const settings={year:2026,selectedMonth:11,reportMonth:12,months:{'2026-11':{goal:1000,workdays:20}},catalogs:{procedures:['Botox'],categories:['Materiais']}};
const fixed={today:'2026-10-31'};
const near=(a,b,detail='')=>assert(Math.abs(a-b)<1e-8,`${detail}: ${a} != ${b}`);

test('sales, actual cash and unpaid amounts use separate source columns and statuses',()=>{
 const items=[row('revenue',{date:'2026-11-01',patient:'Ana',procedure:'Botox',quoted:1000,sale:900,gross:400,net:390,status:'Recebido'},'r1'),row('revenue',{date:'2026-11-02',quoted:0,sale:0,gross:500,net:480,status:'A receber'},'r2'),row('expense',{date:'2026-11-03',amount:100,status:'Pago'},'e1'),row('expense',{date:'2026-11-04',amount:200,status:'A pagar'},'e2')];
 const {totals:t}=buildFinanceState(items,settings,fixed);
 assert.equal(t.sales,900);assert.equal(t.received,390);assert.equal(t.receivable,500);assert.equal(t.expenses,300);assert.equal(t.paidExpenses,100);assert.equal(t.payable,200);assert.equal(t.cashBalance,290);assert.equal(t.fees,10);assert.equal(t.closed,1);assert.equal(t.appointments,1);
});
test('input fractions of cents remain exact across monthly and annual calculations',()=>{
 const s=buildFinanceState([row('revenue',{date:'2026-11-01',gross:500,net:479.2675,status:'Recebido'}),row('expense',{date:'2026-11-01',amount:100.01,status:'Pago'})],settings,fixed);
 assert.equal(s.totals.received,479.2675);assert.equal(s.totals.fees,20.7325);assert.equal(s.totals.cashBalance,379.2575);assert.equal(s.annual.cashBalance,379.2575);assert.equal(s.revenue[0].data.net,479.2675);
});
test('zero manual fee override remains zero and blank override restores gross-minus-net',()=>{
 const data={date:'2026-11-01',gross:100,net:90,status:'Recebido',feeOverride:0};
 assert.equal(buildFinanceState([row('revenue',data)],settings,fixed).totals.fees,0);
 assert.equal(buildFinanceState([row('revenue',{...data,feeOverride:null})],settings,fixed).totals.fees,10);
});
test('cash balance rolls from prior ending balances and annual ratios use annual numerators',()=>{
 const s=buildFinanceState([row('revenue',{date:'2026-01-01',gross:100,net:100,status:'Recebido',quoted:100,sale:100},'a'),row('expense',{date:'2026-02-01',amount:150,status:'Pago'},'b'),row('revenue',{date:'2026-02-02',quoted:1000,sale:0,gross:0,net:0,status:'A receber'},'c')],settings,fixed);
 assert.equal(s.summary[0].cumulativeBalance,100);assert.equal(s.summary[1].cumulativeBalance,-50);assert.equal(s.summary[11].cumulativeBalance,-50);assert.equal(s.annual.cashBalance,-50);assert.equal(s.annual.conversion,.5);assert.equal(s.annual.ticket,100);
});
test('each period uses both year and month, including the report filters',()=>{
 const s=buildFinanceState([row('revenue',{date:'2025-11-02',sale:999,net:900,status:'Recebido'},'old'),row('revenue',{date:'2026-11-02',sale:25,net:25,status:'Recebido'},'current')],settings,{...fixed,reportMonth:11});
 assert.equal(s.totals.sales,25);assert.equal(s.report.revenue.length,1);assert(s.years.includes(2025));
});
test('monthly report retains its source rule of all displayed net and expense values',()=>{
 const s=buildFinanceState([row('revenue',{date:'2026-11-01',net:80,gross:100,status:'A receber'}),row('expense',{date:'2026-11-01',amount:20,status:'A pagar'})],settings,{...fixed,reportMonth:11});
 assert.equal(s.report.received,80);assert.equal(s.report.expensesTotal,20);assert.equal(s.report.balance,60);assert.equal(s.totals.received,0);assert.equal(s.totals.cashBalance,0);
});
test('goals preserve zero, missing workdays and exact daily/weekly calculations',()=>{
 const s=buildFinanceState([],settings,fixed);assert.equal(s.totals.dailyGoal,50);assert.equal(s.totals.weeklyGoal,250);assert.equal(s.totals.goalGap,1000);assert.equal(s.totals.goalAchievement,0);
 const zero=buildFinanceState([],{...settings,months:{'2026-11':{goal:0,workdays:null}}},fixed).totals;assert.equal(zero.goal,0);assert.equal(zero.goalGap,0);assert.equal(zero.dailyGoal,null);assert.equal(zero.goalAchievement,null);
 assert.equal(buildFinanceState([],settings,{...fixed,month:12}).totals.goal,null);
});
test('weekly workdays retain the source default five and respect an explicit adjustment',()=>{
 assert.equal(buildFinanceState([],settings,fixed).totals.weeklyGoal,250);
 assert.equal(buildFinanceState([],{...settings,weeklyWorkdays:6},fixed).totals.weeklyGoal,300);
 assert.equal(buildFinanceState([],{...settings,weeklyWorkdays:1},fixed).totals.weeklyGoal,50);
 for(const weeklyWorkdays of [0,8,1.5,'6'])assert.throws(()=>validateFinanceSettings({...settings,weeklyWorkdays}),e=>e.status===400);
});
test('commercial conversion counts quotes and closed quotes without counting collection-only rows',()=>{
 const s=buildFinanceState([row('revenue',{date:'2026-11-01',quoted:100,sale:100},'one'),row('revenue',{date:'2026-11-02',quoted:200,sale:0},'two'),row('revenue',{date:'2026-11-03',quoted:0,sale:50,gross:50,net:50,status:'Recebido'},'three')],settings,fixed);
 assert.equal(s.totals.appointments,2);assert.equal(s.totals.closed,1);assert.equal(s.totals.conversion,.5);assert.equal(s.totals.sales,150);assert.equal(s.totals.closedValue,100);assert.equal(s.totals.ticket,100);
});
test('installment dates preserve exact 30-day cycles rather than calendar-month shifts',()=>{
 const p=calculateFinanceInstallment({saleDate:'2026-01-15',total:2520,downPayment:0,installments:12,firstDueOn:'2026-01-20',paidCount:10},'2026-10-31');
 assert.equal(p.installmentValue,210);assert.equal(p.totalReceived,2100);assert.equal(p.balance,420);assert.equal(p.nextLabel,'11ª de 12');assert.equal(p.nextDueOn,'2026-11-16');assert.equal(p.daysUntilDue,16);assert.equal(p.status,'current');
 assert.equal(calculateFinanceInstallment({total:300,downPayment:0,installments:3,paidCount:1,firstDueOn:'2026-01-31'},'2026-02-01').nextDueOn,'2026-03-02');
});
test('next-installment overdue and upcoming-seven-day boundaries match source TODAY comparisons',()=>{
 const d={total:1000,downPayment:100,installments:3,paidCount:0};
 assert.equal(calculateFinanceInstallment({...d,firstDueOn:'2026-10-30'},'2026-10-31').status,'overdue');
 assert.equal(calculateFinanceInstallment({...d,firstDueOn:'2026-10-31'},'2026-10-31').status,'due_soon');
 assert.equal(calculateFinanceInstallment({...d,firstDueOn:'2026-11-07'},'2026-10-31').status,'due_soon');
 assert.equal(calculateFinanceInstallment({...d,firstDueOn:'2026-11-08'},'2026-10-31').status,'current');
});
test('paid plans have no next amount or due date and preserve the exact total',()=>{
 const p=calculateFinanceInstallment({total:1000,downPayment:0,installments:3,paidCount:3,firstDueOn:'2026-01-01'},fixed.today);assert.equal(p.totalReceived,1000);assert.equal(p.balance,0);assert.equal(p.status,'paid');assert.equal(p.nextDueOn,null);assert.equal(p.nextAmount,null);
});
test('manual installment-value override is retained, including a valid explicit zero',()=>{
 const d={total:6422,downPayment:3600,installments:1,paidCount:0,firstDueOn:'2026-11-01',installmentValueOverride:2822};assert.equal(calculateFinanceInstallment(d,fixed.today).nextAmount,2822);
 assert.equal(calculateFinanceInstallment({...d,total:7000},fixed.today).installmentValue,2822);assert.equal(calculateFinanceInstallment({...d,installmentValueOverride:0},fixed.today).nextAmount,0);
});
test('installment controls are separate from revenue and expense totals to avoid duplication',()=>{
 const s=buildFinanceState([row('installment',{saleDate:'2026-11-01',patient:'Ana',total:1000,downPayment:100,installments:3,paidCount:0,firstDueOn:'2026-10-30'})],settings,fixed);assert.equal(s.installmentTotals.balance,900);assert.equal(s.installmentTotals.overdue,300);assert.equal(s.installmentTotals.active,1);assert.equal(s.totals.sales,0);assert.equal(s.totals.received,0);
});
test('incomplete and nonnumeric originals remain visible with concrete alerts',()=>{
 const items=[row('expense',{date:null,description:null,amount:null,notes:'Observação de origem'},'note'),row('revenue',{date:'data inválida',net:'R$ 50,00',status:'Recebido'},'bad'),row('installment',{patient:'Dados incompletos',total:100,downPayment:0,installments:2,paidCount:null},'plan')],before=structuredClone(items),s=buildFinanceState(items,settings,fixed);
 assert.equal(s.expenses.length,1);assert.equal(s.expenses[0].data.notes,'Observação de origem');assert.equal(s.revenue[0].net,null);assert.equal(s.installments[0].status,'incomplete');assert(s.alerts.some(a=>a.itemId==='note'&&a.field==='amount'));assert(s.alerts.some(a=>a.itemId==='bad'&&a.field==='net'));assert.deepEqual(items,before);
});
test('blank receipt status is highlighted and never inferred from a nonzero net amount',()=>{
 const s=buildFinanceState([row('revenue',{date:'2026-11-01',gross:100,net:90,status:null})],settings,fixed);assert.equal(s.totals.received,0);assert.equal(s.revenue[0].data.status,null);assert(s.alerts.some(a=>a.field==='status'));assert.equal(s.revenue[0].net,90);
});
test('archived entries are excluded and calculations preserve every raw item and metadata',()=>{
 const items=[{...row('revenue',{date:'2026-11-01',sale:100},'r'),archived:true},row('expense',{date:'2026-11-02',amount:5,status:'Pago',sourceValues:{A3:{value:'raw'}}},'e')],before=structuredClone(items),s=buildFinanceState(items,settings,fixed);assert.equal(s.revenue.length,0);assert.equal(s.items.length,2);assert.deepEqual(items,before);assert.deepEqual(s.expenses[0].data.sourceValues,before[1].data.sourceValues);assert.equal(s.archivedItems[0].id,'r');assert.equal(s.archivedItems[0].computed.sale,100);assert.equal(s.archivedItems[0].archived,true);assert.equal(s.totals.sales,0);
});
test('breakdowns include every source category and new unlisted labels with original spelling',()=>{
 const s=buildFinanceState([row('revenue',{date:'2026-11-01',procedure:'Procedimento novo',sale:12}),row('expense',{date:'2026-11-02',category:'Categoria nova',amount:2})],settings,fixed);
 assert(s.breakdowns.procedures.some(r=>r.name==='Botox'&&r.sales===0));assert(s.breakdowns.procedures.some(r=>r.name==='Procedimento novo'&&r.sales===12));assert(s.breakdowns.categories.some(r=>r.name==='Categoria nova'&&r.amount===2));
});
test('catalog breakdowns reproduce case-insensitive SUMIFS without discarding distinct source spelling',()=>{
 const data=[row('revenue',{date:'2026-11-01',procedure:'BOTOX',sale:10},'a'),row('revenue',{date:'2026-11-02',procedure:'Botox ',sale:20},'b'),row('expense',{date:'2026-11-01',category:'MATERIAIS',amount:5})];
 const s=buildFinanceState(data,settings,fixed);assert.equal(s.breakdowns.procedures.find(p=>p.name==='Botox').sales,10);assert.equal(s.breakdowns.procedures.find(p=>p.name==='Botox ').sales,20);assert.equal(s.breakdowns.categories.find(p=>p.name==='Materiais').amount,5);assert.equal(s.revenue[0].data.procedure,'BOTOX');
});
test('validation rejects impossible values and preserves permitted blank and zero fields',()=>{
 for(const data of [{date:'2026-02-30'},{net:'50'},{sale:-1},{gross:Infinity}])assert.throws(()=>validateFinanceData('revenue',data),e=>e.status===400);
 assert.deepEqual(validateFinanceData('revenue',{date:null,sale:0,net:null,notes:''}),{date:null,sale:0,net:null,notes:''});
 assert.throws(()=>validateFinanceData('installment',{total:10,downPayment:11}));assert.throws(()=>validateFinanceData('installment',{installments:2,paidCount:3}));assert.throws(()=>validateFinanceData('installment',{installments:1.5}));assert.throws(()=>validateFinanceData('installment',{installmentValueOverride:-1}));
});
test('settings validate month controls, catalog types and supported installment cadence',()=>{
 assert.deepEqual(validateFinanceSettings(settings),settings);for(const patch of [{year:0},{selectedMonth:13},{months:{'2026-11':{workdays:32}}},{months:{'2026-11':{goal:'1000'}}},{catalogs:{procedures:[1]}},{installmentIntervalDays:31}])assert.throws(()=>validateFinanceSettings({...settings,...patch}),e=>e.status===400);
});
test('date calculations use Sao Paulo local days and validate leap-year boundaries',()=>{
 assert.equal(financeToday(new Date('2026-11-01T01:00:00Z')),'2026-10-31');assert.equal(addFinanceDays('2028-02-28',1),'2028-02-29');assert.equal(validFinanceDay('2026-02-29'),false);
});
test('editable financial dates retain source validation bounds of 2020 through 2035',()=>{
 for(const [kind,fields]of [['revenue',['date']],['expense',['date']],['installment',['saleDate','firstDueOn']]])for(const field of fields){
  for(const date of ['2020-01-01','2035-12-31',null])assert.equal(validateFinanceData(kind,{[field]:date})[field],date);
  for(const date of ['2019-12-31','2036-01-01'])assert.throws(()=>validateFinanceData(kind,{[field]:date}),error=>error.status===400&&/2020.*2035/.test(error.message));
 }
 assert.equal(validFinanceDay('2036-01-01'),true,'The generic calendar helper remains independent from editable source bounds.');
});

test('monthly recurrence clamps the initial day independently across short and leap months',()=>{
 assert.equal(addFinanceMonths('2026-01-31',1),'2026-02-28');assert.equal(addFinanceMonths('2026-01-31',2),'2026-03-31');
 assert.equal(addFinanceMonths('2028-01-31',1),'2028-02-29');assert.equal(addFinanceMonths('2026-12-31',2),'2027-02-28');
 const expense=row('expense',{date:'2026-01-31',amount:90,status:'Pago',recurrence:{mode:'months',months:3}},'rent');
 assert.deepEqual(buildFinanceState([expense],settings,fixed).expenses.map(r=>r.date),['2026-01-31','2026-02-28','2026-03-31']);
});

test('finite expense recurrence includes the first month, stops exactly, and never duplicates the source row',()=>{
 const expense=row('expense',{date:'2026-11-15',description:'Aluguel',amount:100,status:'Pago',recurrence:{mode:'months',months:3}},'rent'),before=structuredClone(expense);
 const current=buildFinanceState([expense],settings,{...fixed,month:11}),next=buildFinanceState([expense],settings,{...fixed,year:2027,month:1});
 assert.deepEqual(current.expenses.map(r=>r.id),['rent','rent:2026-12']);assert.deepEqual(next.expenses.map(r=>r.id),['rent','rent:2027-01']);
 assert.equal(current.annual.expenses,200);assert.equal(next.totals.expenses,100);assert.equal(next.summary[1].expenses,0);
 assert.equal(financeExpenseOccurrence(expense,'2026-11'),null);assert.equal(financeExpenseOccurrence(expense,'2027-02'),null);assert.equal(financeExpenseOccurrence(expense,'2026-10'),null);
 assert.equal(current.items.length,1);assert.deepEqual(expense,before);assert.deepEqual(current.items,[before]);
 assert.equal(buildFinanceState([{...expense,data:{...expense.data,recurrence:{mode:'months',months:1}}}],settings,fixed).expenses.length,1);
});

test('infinite recurrence continues into distant years without creating unbounded rows',()=>{
 const expense=row('expense',{date:'2026-12-31',amount:10,status:'Pago',recurrence:{mode:'infinite'}},'rent');
 const first=buildFinanceState([expense],settings,{...fixed,month:12}),future=buildFinanceState([expense],settings,{...fixed,year:2100,month:2});
 assert.equal(first.expenses.length,1);assert.equal(future.expenses.length,13);assert.equal(future.annual.expenses,120);assert.equal(future.totals.expenses,10);
 assert.equal(future.expenses.find(r=>r.occurrenceMonth==='2100-02').date,'2100-02-28');assert.equal(future.items.length,1);
 assert.equal(new Set(future.expenses.map(r=>r.id)).size,future.expenses.length);
});

test('future recurring expenses remain unpaid independently from the initial payment',()=>{
 const expense=row('expense',{date:'2026-01-15',amount:75,status:'Pago',recurrence:{mode:'months',months:3}},'rent');
 const state=buildFinanceState([expense],settings,{...fixed,month:2});
 assert.equal(state.summary[0].paidExpenses,75);assert.equal(state.summary[0].cashBalance,-75);assert.equal(state.totals.paidExpenses,0);assert.equal(state.totals.payable,75);assert.equal(state.totals.cashBalance,0);
 assert.equal(state.expenses[0].rootId,'rent');assert.equal(state.expenses[0].recurrenceIndex,1);assert.equal(state.expenses[0].isRecurringOccurrence,false);
 assert.equal(state.expenses[1].rootId,'rent');assert.equal(state.expenses[1].occurrenceMonth,'2026-02');assert.equal(state.expenses[1].recurrenceIndex,2);assert.equal(state.expenses[1].isRecurringOccurrence,true);
 assert.equal(state.expenses[1].data.status,'A pagar');
});

test('one month payment and value overrides update summaries, reports and categories without changing other months',()=>{
 const expense=row('expense',{date:'2026-01-31',description:'Aluguel',category:'Aluguel',amount:100,status:'Pago',recurrence:{mode:'months',months:3},recurrenceOverrides:{'2026-02':{date:'2026-02-27',amount:120,status:'Pago',category:'Ajuste',notes:'Valor do mês'}}},'rent'),before=structuredClone(expense);
 assert.deepEqual(validateFinanceData('expense',expense.data),expense.data);
 const state=buildFinanceState([expense],settings,{...fixed,month:2,reportMonth:2}),feb=state.expenses.find(r=>r.occurrenceMonth==='2026-02'),march=state.expenses.find(r=>r.occurrenceMonth==='2026-03');
 assert.equal(feb.date,'2026-02-27');assert.equal(feb.amount,120);assert.equal(feb.data.status,'Pago');assert.equal(feb.data.notes,'Valor do mês');assert.equal(Object.hasOwn(feb.data,'recurrenceOverrides'),false);
 assert.equal(march.date,'2026-03-31');assert.equal(march.amount,100);assert.equal(march.data.status,'A pagar');assert.equal(state.annual.expenses,320);assert.equal(state.annual.paidExpenses,220);
 assert.equal(state.totals.cashBalance,-120);assert.equal(state.report.expenses.length,1);assert.equal(state.report.expensesTotal,120);assert.equal(state.breakdowns.categories.find(r=>r.name==='Ajuste').amount,120);assert.deepEqual(expense,before);
});

test('shortening or stopping a series preserves saved paid months in calculations and excludes unsaved months',()=>{
 const data={date:'2026-01-15',amount:50,status:'Pago',recurrence:{mode:'months',months:2},recurrenceOverrides:{'2026-03':{amount:70,status:'Pago'},'2025-12':{notes:'Anterior'}}};
 assert.deepEqual(validateFinanceData('expense',data),data);
 const shortened=buildFinanceState([row('expense',data)],settings,{...fixed,month:3,reportMonth:3});
 assert.equal(shortened.expenses.length,3);assert.equal(shortened.totals.expenses,70);assert.equal(shortened.totals.paidExpenses,70);assert.equal(shortened.totals.cashBalance,-70);assert.equal(shortened.report.expensesTotal,70);assert.equal(shortened.items[0].data.recurrenceOverrides['2026-03'].amount,70);
 const march=shortened.expenses.find(r=>r.occurrenceMonth==='2026-03');assert.equal(march.recurrenceDetached,true);assert.equal(march.recurrenceIndex,null);assert.equal(march.date,'2026-03-15');assert.equal(financeExpenseOccurrence(row('expense',data),'2026-04'),null);
 const stopped=buildFinanceState([row('expense',{...data,recurrence:null})],settings,{...fixed,month:3});
 assert.deepEqual(stopped.expenses.map(r=>r.date),['2026-01-15','2026-03-15']);assert.equal(stopped.totals.paidExpenses,70);assert.equal(stopped.annual.expenses,120);assert.equal(stopped.annual.paidExpenses,120);assert.equal(stopped.items[0].data.recurrenceOverrides['2026-03'].status,'Pago');
 assert.equal(stopped.expenses.some(r=>r.occurrenceMonth==='2026-02'),false);assert.equal(stopped.expenses.filter(r=>r.id==='expense').length,1);
});

test('saved monthly fields remain stable after changing the series amount or start date',()=>{
 const saved={date:'2026-03-20',description:'Aluguel antigo',category:'Imóvel',amount:70,status:'Pago',paymentMethod:'Pix',notes:'Quitado'},data={date:'2026-05-31',description:'Contrato novo',amount:500,status:'A pagar',recurrence:{mode:'infinite'},recurrenceOverrides:{'2026-03':saved,'2027-01':{...saved,date:'2027-01-20'}}};
 const state=buildFinanceState([row('expense',data,'rent')],settings,{...fixed,month:3});
 const historical=state.expenses.find(r=>r.occurrenceMonth==='2026-03');for(const [key,value]of Object.entries(saved))assert.equal(historical.data[key],value);
 assert.equal(historical.recurrenceDetached,true);assert.equal(state.totals.paidExpenses,70);assert.equal(state.summary[5].expenses,500);assert.equal(state.expenses.find(r=>r.occurrenceMonth==='2026-06').date,'2026-06-30');
 const next=buildFinanceState([row('expense',data,'rent')],settings,{...fixed,year:2027,month:1});assert.equal(next.totals.paidExpenses,70);assert.equal(next.expenses.find(r=>r.occurrenceMonth==='2027-01').date,'2027-01-20');
 const stopped=buildFinanceState([row('expense',{...data,date:null,amount:null,recurrence:null},'rent')],settings,{...fixed,month:3});
 assert.equal(stopped.totals.paidExpenses,70);assert.equal(stopped.expenses.find(r=>r.occurrenceMonth==='2026-03').date,'2026-03-20');assert.equal(stopped.expenses.length,2);
});

test('moving the series start into an individually saved month is rejected to prevent duplicate expenses',()=>{
 const data={date:'2026-01-15',amount:50,status:'Pago',recurrence:{mode:'infinite'},recurrenceOverrides:{'2026-03':{date:'2026-03-15',amount:70,status:'Pago'}}};
 assert.deepEqual(validateFinanceData('expense',data),data);
 for(const recurrence of [data.recurrence,null])assert.throws(()=>validateFinanceData('expense',{...data,date:'2026-03-31',recurrence}),error=>error.status===400&&error.message==='Já existe uma despesa salva no mês escolhido. Edite esse mês ou escolha outro início para a recorrência.');
 assert.equal(buildFinanceState([row('expense',data)],settings,{...fixed,month:3}).totals.expenses,70);
});

test('archiving a recurring source excludes the entire schedule while retaining its rule for restoration',()=>{
 const expense={...row('expense',{date:'2026-01-15',amount:50,status:'Pago',recurrence:{mode:'infinite'}},'rent'),archived:true};
 const state=buildFinanceState([expense],settings,fixed);assert.equal(state.expenses.length,0);assert.equal(state.annual.expenses,0);assert.equal(state.archivedItems.length,1);assert.deepEqual(state.archivedItems[0].data.recurrence,{mode:'infinite'});
 assert.equal(buildFinanceState([{...expense,archived:false}],settings,fixed).expenses.length,12);
});

test('recurrence validation rejects malformed duration, missing start values and unsafe overrides',()=>{
 const data={date:'2026-11-15',amount:0,recurrence:{mode:'months',months:1}};
 for(const recurrence of [true,[],{},'',{mode:'weekly'},{mode:'months'},{mode:'months',months:0},{mode:'months',months:1.5},{mode:'months',months:'3'},{mode:'months',months:1201},{mode:'infinite',months:12},{mode:'infinite',extra:true}])assert.throws(()=>validateFinanceData('expense',{...data,recurrence}),error=>error.status===400);
 for(const patch of [{date:null},{amount:null},{amount:''}])assert.throws(()=>validateFinanceData('expense',{...data,...patch}),error=>error.status===400);
 for(const recurrenceOverrides of [[],true,{'2026-13':{}},{'2026-12':{recurrence:{mode:'infinite'}}},{'2026-12':{amount:-1}},{'2026-12':{amount:null}},{'2026-12':{date:'2027-01-01'}},{'2026-12':{date:'2026-12-32'}},{'2201-01':{}},JSON.parse('{"__proto__":{"status":"Pago"}}')])assert.throws(()=>validateFinanceData('expense',{...data,recurrenceOverrides}),error=>error.status===400);
 assert.deepEqual(validateFinanceData('expense',data),data);assert.equal(validateFinanceData('expense',{...data,recurrence:{mode:'months',months:1200}}).recurrence.months,1200);
 assert.equal(validateFinanceData('expense',{...data,recurrence:{mode:'infinite'},recurrenceOverrides:{'2100-01':{date:'2100-01-15',status:'Pago'}}}).recurrenceOverrides['2100-01'].status,'Pago');
});

let source,controls;
try{source=JSON.parse(readFileSync(new URL('../private/finance-workbook/import.json',import.meta.url),'utf8'));controls=JSON.parse(readFileSync(new URL('../private/finance-workbook/mapped.json',import.meta.url),'utf8')).controls;}catch{}
test('all imported source rows and twelve source monthly controls reconcile independently',{skip:!source},()=>{
 const s=buildFinanceState(source.items,source.settings,fixed);assert.equal(s.revenue.length,171);assert.equal(s.expenses.length,140);assert.equal(s.installments.length,30);
 const keys={sales:'sales',receivedNet:'received',receivables:'receivable',expensesTotal:'expenses',expensesPaid:'paidExpenses',payables:'payable',cash:'cashBalance',quoted:'quoted',closedValue:'closedValue',appointments:'appointments',closed:'closed',fees:'fees'};
 for(const c of controls.monthly)for(const [input,output]of Object.entries(keys))near(s.summary[c.month-1][output],c[input],`${c.month}.${output}`);
 for(const [input,output]of Object.entries(keys))near(s.annual[output],controls.totals[input],'annual '+output);
 assert.equal(s.annual.goal,151310);assert.equal(s.annual.workdays,105);assert.equal(s.annual.goalGap,62219.31);
 const m=s.summary[10];assert.equal(m.goal,27000);assert.equal(m.workdays,19);near(m.dailyGoal,27000/19);near(m.weeklyGoal,27000/19*5);assert.equal(s.report.month,12);assert.equal(s.report.revenue.length,0);
});
test('source raw metadata and all manual overrides remain exact after calculations',{skip:!source},()=>{
 const before=structuredClone(source),s=buildFinanceState(source.items,source.settings,fixed);assert.deepEqual(source,before);
 for(const sourceRow of [46,148]){const r=s.revenue.find(r=>r.source_row===sourceRow);assert.equal(r.data.feeOverride,0);assert.equal(r.fee,0);}
 const p=s.installments.find(r=>r.source_row===29);assert.equal(p.data.installmentValueOverride,2822);assert.equal(p.installmentValue,2822);
});

test('C3: parcela legada de R$ 1.000 em 3x é rateada em centavos, com residual na última',()=>{
 const base={total:1000,downPayment:0,installments:3,paidCount:0,firstDueOn:'2026-01-01'};
 const first=calculateFinanceInstallment(base,fixed.today);
 // Mesma técnica do replanejamento: o centavo extra vai para as primeiras
 // parcelas e a última é o residual — nunca R$ 333,333...
 assert.equal(first.installmentValue,333.34);
 assert.equal(first.nextAmount,333.34);
 assert.equal(first.balance,1000);
 const afterTwo=calculateFinanceInstallment({...base,paidCount:2},fixed.today);
 assert.equal(afterTwo.totalReceived,666.67);
 assert.equal(afterTwo.nextAmount,333.33);
 assert.equal(afterTwo.balance,333.33);
 const paid=calculateFinanceInstallment({...base,paidCount:3},fixed.today);
 assert.equal(paid.totalReceived,1000);
 assert.equal(paid.balance,0);
 assert.equal(paid.status,'paid');
});

test('M1: dois replanejamentos seguidos não repetem IDs de parcelas',()=>{
 const today='2026-11-07',pay=(data,amount)=>recordFinancePayment(data,{amount,paidOn:today,paymentId:randomUUID(),receiptId:randomUUID()},today);
 let data=pay({saleDate:'2026-11-01',total:1350,downPayment:0,installments:3,paidCount:0,firstDueOn:'2026-11-07'},450);
 data=replanFinanceInstallment(data,{installments:2,firstDueOn:'2026-12-07',schedule:'monthly'},today);
 const firstIds=data.collectionPlan.entries.map(entry=>entry.id);
 data=replanFinanceInstallment(data,{installments:2,firstDueOn:'2027-01-07',schedule:'monthly'},today);
 const secondIds=data.collectionPlan.entries.map(entry=>entry.id);
 assert.equal(new Set([...firstIds,...secondIds]).size,firstIds.length+secondIds.length);
 assert.equal(data.collectionPlan.closedSchedules.length,2);
});

test('M5: histórico reconstruído pelo ajuste usa centavos inteiros e soma o baseline',()=>{
 const data=adjustFinanceInstallment({saleDate:'2026-11-01',total:100,downPayment:0,installments:3,paidCount:3,firstDueOn:'2026-11-07'},{saleDate:'2026-11-01',total:100,downPayment:0,installments:3,paidCount:3,firstDueOn:'2026-11-07'},'2026-11-07');
 const historical=data.collectionPlan.historicalPayments;
 assert.deepEqual(historical.map(row=>row.amount),[33.34,33.33,33.33]);
 assert.equal(historical.reduce((sum,row)=>sum+row.amount,0),100);
 assert.ok(historical.every(row=>Number.isInteger(Math.round(row.amount*100))));
});

test('I6: a entrada não pode superar o valor da venda mesmo após ajuste do dono',()=>{
 assert.throws(()=>validateFinanceData('installment',{total:100,downPayment:101,collectionPlan:{version:1,ownerAdjusted:true,baselineReceived:0,paidCountAtPlanStart:0,allocationStart:0,payments:[],entries:[],entitlementAmounts:[100],entitlementPaidBaseline:0,entitlementPaidCount:0}}),/entrada não pode superar/i);
});

test('M2: validação do plano de parcelamento aponta a causa, não uma mensagem única',()=>{
 const invalid={total:1000,downPayment:0,installments:3,paidCount:0,firstDueOn:'2026-11-07',collectionPlan:{version:1,baselineReceived:0,paidCountAtPlanStart:0,allocationStart:0,payments:[],entries:[{id:'a',dueOn:'2026-11-07',amount:100}],entitlementAmounts:[1000],entitlementPaidBaseline:0,entitlementPaidCount:0}};
 assert.throws(()=>validateFinanceData('installment',invalid),/somar exatamente o saldo/);
});

test('mudança de valor no meio do contrato: 6x145 + 6x155 soma 1800, com 11 pagas soma 1645 e saldo 155',()=>{
 const data={saleDate:'2026-01-16',total:1800,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16',installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]};
 const p=calculateFinanceInstallment(data,'2026-12-09');
 assert.equal(p.installmentValue,145);
 assert.equal(p.totalReceived,1645);
 assert.equal(p.balance,155);
 assert.equal(p.nextAmount,155);
 assert.equal(p.nextLabel,'12ª de 12');
 assert.deepEqual(p.installmentAmounts,[145,145,145,145,145,145,155,155,155,155,155,155]);
 assert.equal(installmentScheduleTotal(data),1800);
 assert.equal(installmentValueAt(data,6),145);
 assert.equal(installmentValueAt(data,7),155);
 assert.equal(installmentValueAt(data,12),155);
 assert.deepEqual(installmentValueChanges(data),[{fromNumber:7,value:155,on:'2026-07-01'}]);
});

test('mudança de valor com plano de cobrança corrige o saldo jogado na última parcela (caso Gisele)',()=>{
 const plan={version:1,ownerAdjusted:true,baselineReceived:1450,paidCountAtPlanStart:11,allocationStart:1,entitlementPaymentStart:1,
  payments:[{id:'pay-nov',receiptId:'rec-nov',amount:155,paidOn:'2026-11-17',allocations:[{entryId:'e11',amount:155}]}],
  entries:[{id:'e12',number:12,dueOn:'2026-12-16',amount:135}],
  closedSchedules:[{allocationStart:0,allocationEnd:1,entries:[{id:'e11',number:11,dueOn:'2026-11-16',amount:155}]}],
  entitlementAmounts:[135],entitlementPaidBaseline:11,entitlementPaidCount:11,
  originalTerms:{installments:12,paidCount:10,downPayment:0,firstDueOn:'2026-01-16',installmentValue:145,installmentNumberOffset:0}};
 const before={saleDate:'2026-01-16',total:1740,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16',installmentValueOverride:155,collectionPlan:plan};
 const beforeProgress=calculateFinanceInstallment(before,'2026-12-09');
 assert.equal(beforeProgress.totalReceived,1605);
 assert.equal(beforeProgress.balance,135);
 const result=adjustFinanceInstallment(before,{...before,total:1800,installmentValueOverride:null,installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]},'2026-12-09');
 assert.equal(result.collectionPlan.baselineReceived,1490);
 assert.deepEqual(result.collectionPlan.entries.map(entry=>entry.amount),[155]);
 assert.equal(result.collectionPlan.entries[0].number,12);
 assert.deepEqual(result.collectionPlan.historicalPayments.map(row=>row.amount),[145,145,145,145,145,145,155,155,155,155]);
 assert.equal(result.collectionPlan.historicalPayments.reduce((sum,row)=>sum+row.amount,0),1490);
 assert.deepEqual(result.collectionPlan.entitlementAmounts,[155]);
 const after=calculateFinanceInstallment(result,'2026-12-09');
 assert.equal(after.totalReceived,1645);
 assert.equal(after.balance,155);
 assert.equal(after.nextAmount,155);
 assert.equal(after.nextLabel,'12ª de 12');
 assert.equal(after.paidCount,11);
});

test('mudança de valor ignora alocações antigas do pagamento individual (caso Gisele em produção)',()=>{
 // Produção em 10/12/2026: o Pix de R$ 155 (17/11) estava alocado contra
 // os valores antigos — 145 na 11ª + 10 na 12ª. Pelo valor novo a 11ª
 // vale 155 e o Pix a cobre sozinha: nada sobra para a 12ª. Antes da
 // correção, o salvamento somava os R$ 10 como sobra e exibia pago
 // R$ 1.655 / saldo R$ 145 / 12ª R$ 145.
 const entries11=Array.from({length:11},(_,index)=>({id:'e'+(index+1),number:index+1,dueOn:'2026-'+String(index+1).padStart(2,'0')+'-16',amount:145}));
 const plan={version:1,ownerAdjusted:true,baselineReceived:1450,paidCountAtPlanStart:11,allocationStart:1,entitlementPaymentStart:1,
  payments:[{id:'pay-nov',receiptId:'rec-nov',amount:155,paidOn:'2026-11-17',allocations:[{entryId:'e11',amount:145},{entryId:'e12',amount:10}]}],
  entries:[{id:'e12',number:12,dueOn:'2026-12-16',amount:195}],
  closedSchedules:[{allocationStart:0,allocationEnd:1,entries:entries11}],
  entitlementAmounts:[195],entitlementPaidBaseline:11,entitlementPaidCount:11,
  originalTerms:{installments:12,paidCount:10,downPayment:0,firstDueOn:'2026-01-16',installmentValue:145,installmentNumberOffset:0}};
 const before={saleDate:'2026-01-16',total:1800,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16',installmentValueOverride:155,collectionPlan:plan};
 const beforeProgress=calculateFinanceInstallment(before,'2026-12-09');
 assert.equal(beforeProgress.totalReceived,1605);
 assert.equal(beforeProgress.balance,195);
 const result=adjustFinanceInstallment(before,{...before,total:1800,installmentValueOverride:null,installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]},'2026-12-09');
 assert.equal(result.collectionPlan.baselineReceived,1490);
 assert.deepEqual(result.collectionPlan.entries.map(entry=>entry.amount),[155]);
 assert.equal(result.collectionPlan.entries[0].number,12);
 const after=calculateFinanceInstallment(result,'2026-12-09');
 assert.equal(after.totalReceived,1645);
 assert.equal(after.balance,155);
 assert.equal(after.nextAmount,155);
 assert.equal(after.nextLabel,'12ª de 12');
 assert.equal(after.paidCount,11);
 assert.equal(after.entitlementPaidCount,11);
});

test('mudança de valor mantém a sobra real do pagamento individual para a próxima parcela',()=>{
 // Pagamento de R$ 200: cobre a 11ª a R$ 155 e, descontado o acréscimo de
 // R$ 40 nas parcelas 7ª a 10ª, sobram R$ 5 para a 12ª — então a 12ª fica
 // R$ 150. A sobra é calculada contra os valores novos, não contra a
 // alocação antiga (que, pelos valores antigos, apontaria R$ 55 para a 12ª
 // e deixaria a 12ª em R$ 100, com pago R$ 1.700).
 const entries11=Array.from({length:11},(_,index)=>({id:'e'+(index+1),number:index+1,dueOn:'2026-'+String(index+1).padStart(2,'0')+'-16',amount:145}));
 const plan={version:1,ownerAdjusted:true,baselineReceived:1450,paidCountAtPlanStart:11,allocationStart:1,entitlementPaymentStart:1,
  payments:[{id:'pay-nov',receiptId:'rec-nov',amount:200,paidOn:'2026-11-17',allocations:[{entryId:'e11',amount:145},{entryId:'e12',amount:55}]}],
  entries:[{id:'e12',number:12,dueOn:'2026-12-16',amount:195}],
  closedSchedules:[{allocationStart:0,allocationEnd:1,entries:entries11}],
  entitlementAmounts:[195],entitlementPaidBaseline:11,entitlementPaidCount:11,
  originalTerms:{installments:12,paidCount:10,downPayment:0,firstDueOn:'2026-01-16',installmentValue:145,installmentNumberOffset:0}};
 const before={saleDate:'2026-01-16',total:1800,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16',installmentValueOverride:155,collectionPlan:plan};
 const result=adjustFinanceInstallment(before,{...before,total:1800,installmentValueOverride:null,installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]},'2026-12-09');
 assert.equal(result.collectionPlan.baselineReceived,1450);
 assert.deepEqual(result.collectionPlan.entries.map(entry=>entry.amount),[150]);
 const after=calculateFinanceInstallment(result,'2026-12-09');
 assert.equal(after.totalReceived,1650);
 assert.equal(after.balance,150);
 assert.equal(after.nextAmount,150);
 assert.equal(after.paidCount,11);
});

test('mudança de valor ignora o valor por parcela antigo e preserva a liberação por parcelas quitadas',()=>{
 const plan={version:1,ownerAdjusted:true,baselineReceived:1450,paidCountAtPlanStart:11,allocationStart:1,entitlementPaymentStart:1,
  payments:[{id:'pay-nov',receiptId:'rec-nov',amount:155,paidOn:'2026-11-17',allocations:[{entryId:'e11',amount:155}]}],
  entries:[{id:'e12',number:12,dueOn:'2026-12-16',amount:135}],
  closedSchedules:[{allocationStart:0,allocationEnd:1,entries:[{id:'e11',number:11,dueOn:'2026-11-16',amount:155}]}],
  entitlementAmounts:[135],entitlementPaidBaseline:11,entitlementPaidCount:11,
  originalTerms:{installments:12,paidCount:10,downPayment:0,firstDueOn:'2026-01-16',installmentValue:145,installmentNumberOffset:0}};
 const before={saleDate:'2026-01-16',total:1740,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16',installmentValueOverride:155,collectionPlan:plan};
 const result=adjustFinanceInstallment(before,{...before,total:1800,installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]},'2026-12-09');
 const after=calculateFinanceInstallment(result,'2026-12-09');
 assert.equal(after.totalReceived,1645);
 assert.equal(after.balance,155);
 assert.equal(after.entitlementPaidCount,11);
 assert.equal(result.collectionPlan.entitlementPaidBaseline,11);
});

test('contrato sem mudança de valor continua igual após o ajuste',()=>{
 const data={saleDate:'2026-01-16',total:2520,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16'};
 const before=calculateFinanceInstallment(data,'2026-12-09');
 const result=adjustFinanceInstallment(data,{...data,total:2520},'2026-12-09');
 const after=calculateFinanceInstallment(result,'2026-12-09');
 assert.equal(before.totalReceived,2310);
 assert.equal(before.balance,210);
 assert.equal(after.totalReceived,2310);
 assert.equal(after.balance,210);
 assert.equal(after.nextAmount,210);
 assert.deepEqual(result.installmentValueChanges||[],[]);
});

test('mudança de valor rejeita parcela inicial inválida, valor que não cabe no total e combinação com parcelas mensais',()=>{
 const base={saleDate:'2026-01-16',total:1800,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-16'};
 assert.throws(()=>validateFinanceData('installment',{...base,installmentValueChanges:[{fromNumber:13,value:155}]}),/parcela inicial/);
 assert.throws(()=>validateFinanceData('installment',{...base,installmentValueChanges:[{fromNumber:7,value:155},{fromNumber:7,value:160}]}),/única mudança/);
 assert.throws(()=>validateFinanceData('installment',{...base,total:900,installmentValueChanges:[{fromNumber:7,value:155}]}),/não cabe no valor total/);
 assert.throws(()=>validateFinanceData('installment',{...base,schedule:'monthly',installmentAmounts:Array(12).fill(150),installmentValueChanges:[{fromNumber:7,value:155}]}),/não combina/);
 assert.equal(validateFinanceData('installment',{...base,installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}]}).total,1800);
});

test('reabrir a 12ª de parcelamento quitado com mudança de valor volta o saldo e o vencimento de dezembro (regressão Gisele)',()=>{
 // Quitado 12/12 com plano de cobrança: 145 até a 6ª, 155 da 7ª,
 // total 1800. Corrigir para 11 pagas reabre a 12ª: recebido 1645,
 // saldo 155, 12ª de 155 vencendo 16/12 (calendário mensal a partir
 // do firstDueOn 16/01), nunca 16/01 nem saldo zero.
 const settledPlan={version:1,ownerAdjusted:true,baselineReceived:1800,paidCountAtPlanStart:12,allocationStart:0,entitlementPaymentStart:0,payments:[],entries:[],entitlementAmounts:[],entitlementPaidBaseline:12,entitlementPaidCount:12,originalTerms:{installments:12,paidCount:12,downPayment:0,firstDueOn:'2026-01-16',installmentValue:155,installmentNumberOffset:0}};
 const settled={saleDate:'2026-01-16',total:1800,downPayment:0,installments:12,paidCount:12,firstDueOn:'2026-01-16',installmentValueChanges:[{fromNumber:7,value:155,on:'2026-07-01'}],collectionPlan:settledPlan};
 assert.equal(calculateFinanceInstallment(settled,'2026-12-16').balance,0);
 const reopened=adjustFinanceInstallment(settled,{...settled,paidCount:11},'2026-12-16');
 const after=calculateFinanceInstallment(reopened,'2026-12-16');
 assert.equal(after.paidCount,11);
 assert.equal(after.totalReceived,1645);
 assert.equal(after.balance,155);
 assert.equal(after.nextAmount,155);
 assert.equal(after.nextLabel,'12ª de 12');
 assert.equal(after.nextDueOn,'2026-12-16');
 assert.equal(after.entitlementPaidCount,11);
 assert.deepEqual(reopened.collectionPlan.entries.map(entry=>[entry.number,entry.dueOn,entry.amount]),[[12,'2026-12-16',155]]);
 assert.equal(reopened.collectionPlan.historicalPayments.reduce((sum,row)=>sum+row.amount,0),1645);
 // Mesmo quitado, mas com as últimas parcelas como pagamentos
 // individuais registrados: os pagamentos ficam, o recebido volta
 // para 1645 e o histórico reconstruído soma o baseline.
 const individualPlan={version:1,ownerAdjusted:true,baselineReceived:1490,paidCountAtPlanStart:11,allocationStart:1,entitlementPaymentStart:1,
  payments:[{id:'pay-nov',receiptId:'rec-nov',amount:155,paidOn:'2026-11-16',allocations:[{entryId:'e11',amount:155}]},{id:'pay-dez',receiptId:'rec-dez',amount:155,paidOn:'2026-12-16',allocations:[{entryId:'e12',amount:155}]}],
  entries:[{id:'e12',number:12,dueOn:'2026-12-16',amount:155}],
  closedSchedules:[{allocationStart:0,allocationEnd:1,entries:[{id:'e11',number:11,dueOn:'2026-11-16',amount:155}]}],
  entitlementAmounts:[155],entitlementPaidBaseline:11,entitlementPaidCount:12};
 const individual={...settled,collectionPlan:individualPlan};
 assert.equal(calculateFinanceInstallment(individual,'2026-12-16').balance,0);
 const reopenedIndividual=adjustFinanceInstallment(individual,{...individual,paidCount:11},'2026-12-16');
 const afterIndividual=calculateFinanceInstallment(reopenedIndividual,'2026-12-16');
 assert.equal(afterIndividual.totalReceived,1645);
 assert.equal(afterIndividual.balance,155);
 assert.equal(afterIndividual.nextAmount,155);
 assert.equal(afterIndividual.nextDueOn,'2026-12-16');
 assert.equal(reopenedIndividual.collectionPlan.payments.length,2);
 assert.equal(reopenedIndividual.collectionPlan.historicalPayments.reduce((sum,row)=>sum+row.amount,0),reopenedIndividual.collectionPlan.baselineReceived);
});

test('reabrir a 12ª de parcelamento quitado sem mudança de valor volta o saldo e o vencimento de dezembro (grupo 145)',()=>{
 const settledPlan={version:1,ownerAdjusted:true,baselineReceived:1740,paidCountAtPlanStart:12,allocationStart:0,entitlementPaymentStart:0,payments:[],entries:[],entitlementAmounts:[],entitlementPaidBaseline:12,entitlementPaidCount:12,originalTerms:{installments:12,paidCount:12,downPayment:0,firstDueOn:'2026-01-16',installmentValue:145,installmentNumberOffset:0}};
 const settled={saleDate:'2026-01-16',total:1740,downPayment:0,installments:12,paidCount:12,firstDueOn:'2026-01-16',collectionPlan:settledPlan};
 assert.equal(calculateFinanceInstallment(settled,'2026-12-16').balance,0);
 const reopened=adjustFinanceInstallment(settled,{...settled,paidCount:11},'2026-12-16');
 const after=calculateFinanceInstallment(reopened,'2026-12-16');
 assert.equal(after.paidCount,11);
 assert.equal(after.totalReceived,1595);
 assert.equal(after.balance,145);
 assert.equal(after.nextAmount,145);
 assert.equal(after.nextLabel,'12ª de 12');
 assert.equal(after.nextDueOn,'2026-12-16');
 assert.deepEqual(reopened.collectionPlan.entries.map(entry=>[entry.number,entry.dueOn,entry.amount]),[[12,'2026-12-16',145]]);
});
