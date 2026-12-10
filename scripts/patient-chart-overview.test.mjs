import assert from 'node:assert/strict';
import test from 'node:test';
import {buildContractControl} from '../lib/contract-control.js';
import {buildPatientChartOverview} from '../lib/patient-chart-overview.js';

const today='2026-11-10',id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const chart=(kind,n,data)=>({id:id(n),kind,data,version:1,archived:false});
const ledger=(n,data)=>chart('installment',n,data);
const view=input=>buildPatientChartOverview({...input,today,contractControl:buildContractControl({...input,today})});

test('separates a settled patient balance from operator deposits and fees',()=>{
 const entries=[chart('contract',1,{title:'Tratamento',amount:1000,status:'active',chartData:{sessionCount:2}})];
 const revenue=[chart('revenue',2,{date:'2026-11-02',gross:1000,net:920,status:'A receber',paymentMethod:'Cartão de crédito',chartContractId:id(1),receiptPlan:{version:1,mode:'monthly',installments:2,firstDueOn:'2026-12-02',confirmations:{}}})];
 const [row]=view({entries,revenue}).contracts;
 assert.equal(row.paid,1000);
 assert.equal(row.balance,0);
 assert.equal(row.patientDue.future,0);
 assert.equal(row.operatorDue.count,2);
 assert.equal(row.operatorDue.amount,920);
 assert.deepEqual(row.operatorDue.entries.map(r=>r.fee),[40,40]);
});

test('matches linked historical receipts by ledger without adding them to the amount already recognized',()=>{
 const installments=[ledger(1,{saleDate:'2026-09-02',total:3240,downPayment:0,installments:12,paidCount:2,firstDueOn:'2026-10-02',contextSnapshot:{clubKind:'skin',label:'Clube da Pele em Dia'}})];
 const revenue=[chart('revenue',2,{date:'2026-11-03',gross:270,net:177.19,status:'Recebido',installmentId:id(1),paymentMethod:'Pix'}),chart('revenue',3,{date:'2026-11-03',gross:270,net:270,status:'Recebido',installmentId:id(900)})];
 const [row]=view({installments,revenue}).contracts;
 assert.equal(row.balance,2700);
 assert.equal(row.paid,540);
 assert.equal(row.cash,177.19);
 assert.equal(row.patientDue.future,2700);
 assert.equal(row.patientDue.entries[0].dueOn,'2026-12-01');
 assert.deepEqual(row.linkedReceipts.map(r=>r.id),[id(2)]);
 assert.equal(row.confirmedAvailable,null);
 assert.ok(row.checks.some(c=>c.code==='history'));
});

test('classifies overdue, due today, future and undated debt separately',()=>{
 const installments=[ledger(1,{saleDate:'2026-09-01',total:300,downPayment:0,installments:3,paidCount:0,firstDueOn:'2026-10-11'}),ledger(2,{saleDate:'2026-09-01',total:300,downPayment:0,installments:3,paidCount:0,firstDueOn:null})];
 const [scheduled,undated]=view({installments}).contracts;
 assert.deepEqual(Object.fromEntries(Object.entries(scheduled.patientDue).filter(([k])=>k!=='entries')),{overdue:100,today:100,future:100,undated:0});
 assert.equal(undated.patientDue.undated,300);
});

test('shows why availability cannot be confirmed when a completed club visit conflicts with a cancelled import',()=>{
 const installments=[ledger(1,{saleDate:'2026-01-15',total:2520,downPayment:0,installments:12,paidCount:11,firstDueOn:'2026-01-20',contextSnapshot:{clubKind:'botox',label:'Clube do Botox'}})];
 const entries=[chart('planning',2,{mode:'contract-control',targetType:'ledger',targetId:id(1),items:[{id:'primary',name:'Botox',quantity:3}],release:'installments',every:4,historyReviewed:false,startOn:'2026-01-03',endOn:'2026-12-31'}),
  chart('planning',3,{mode:'botox-club',installmentId:id(1),startOn:'2026-11-10',endOn:'2027-11-10'}),
  chart('appointment',4,{title:'Botox · atendimento 1',scheduledOn:'2026-09-16',scheduledTime:'17:00',status:'completed',botoxClubId:id(3),botoxClubCycle:1})];
 const procedures=[{id:id(5),procedure_key:'botox',performed_on:'2026-09-16',status:'cancelled',imported:true}];
 const result=view({installments,entries,procedures}),[row]=result.contracts;
 assert.equal(row.used,1);
 assert.equal(row.available,1);
 assert.equal(row.confirmedAvailable,null);
 assert.equal(row.next,1);
 assert.deepEqual(row.checks.map(c=>c.code),['history','conflicting-validity','cancelled-completed']);
 assert.deepEqual(row.conflictingRecordIds,[id(4)]);
 assert.equal(result.appointments[0].contractTitle,'Clube do Botox');
 assert.equal(result.visits[0].imported,true);
 assert.equal(result.visits[0].status,'cancelled');
});

test('uses explicit procedure references and shows a verified count when the history is complete',()=>{
 const entries=[chart('contract',1,{title:'Procedimento',amount:0,status:'performed',procedureId:id(3),chartData:{sessionCount:2}}),
  chart('planning',2,{mode:'contract-control',targetType:'contract',targetId:id(1),items:[{id:'primary',name:'Procedimento',quantity:2}],release:'full-payment',historyReviewed:true,startOn:'2026-11-01'})];
 const procedures=[{id:id(3),status:'active',procedure_key:'cleansing',performed_on:'2026-11-07',amount:0}];
 const result=view({entries,procedures,legacyAppointments:[{id:id(4),status:'scheduled',scheduled_on:'2026-11-20',procedure_name:'Retorno',procedure_id:id(3)}]});
 assert.equal(result.contracts[0].confirmedAvailable,1);
 assert.equal(result.visits[0].contractTitle,'Procedimento');
 assert.equal(result.appointments[0].contractTitle,'Procedimento');
});

test('retains paid installment dates and methods alongside future and overdue amounts',()=>{
 const installments=[ledger(1,{saleDate:'2026-09-01',total:630,downPayment:0,installments:3,paidCount:1,firstDueOn:'2026-09-15'})];
 const revenue=[chart('revenue',2,{date:'2026-09-14',gross:210,net:210,status:'Recebido',installmentId:id(1),installmentReceipt:'installment:1',paymentMethod:'Pix'})];
 const [row]=view({installments,revenue}).contracts;
 assert.equal(row.installmentTimeline.parcelled,true);
 assert.deepEqual(row.installmentTimeline.schedule.map(item=>[item.number,item.remaining]),[[1,0],[2,210],[3,210]]);
 assert.deepEqual(row.installmentTimeline.payments,[{number:1,amount:210,on:'2026-09-14',method:'Pix'}]);
 assert.equal(row.patientDue.overdue,210);
 assert.equal(row.patientDue.future,210);
});

test('shows an advanced credit purchase as installment terms and a single operator transfer',()=>{
 const entries=[chart('contract',1,{title:'Tratamento',amount:900,status:'active',chartData:{}})];
 const revenue=[chart('revenue',2,{date:'2026-11-02',gross:900,net:850,status:'A receber',paymentMethod:'Cartão de crédito',chartContractId:id(1),receiptPlan:{version:1,mode:'advance',installments:3,firstDueOn:'2026-11-12',confirmations:{}}})];
 const [row]=view({entries,revenue}).contracts;
 assert.equal(row.installmentTimeline.parcelled,true);
 assert.equal(row.installmentTimeline.cardPurchases[0].installments,3);
 assert.equal(row.installmentTimeline.card.length,1);
 assert.equal(row.balance,0);
});

test('uses the actual completion date and reserves remaining sessions by exact item and contract',()=>{
 const entries=[chart('contract',1,{title:'Plano',amount:450,contractedOn:'2026-11-01',status:'active',chartData:{},terms:{type:'continuity',items:[{id:'peel',name:'Peeling',quantity:2},{id:'clean',name:'Limpeza',quantity:1}],startOn:'2026-11-01',endOn:'2026-12-01',release:'immediate',paymentMethod:'Pix'}}),
  chart('appointment',2,{title:'Peeling',scheduledOn:'2026-11-09',status:'completed',contractSession:{targetType:'contract',targetId:id(1),itemId:'peel',performedOn:'2026-11-10'}}),
  chart('appointment',3,{title:'Peeling',scheduledOn:'2026-11-20',status:'scheduled',contractSession:{targetType:'contract',targetId:id(1),itemId:'peel'}})];
 const [row]=view({entries}).contracts;
 assert.deepEqual(row.items.map(item=>[item.id,item.used,item.pending,item.scheduled,item.bookable]),[['peel',1,1,1,0],['clean',0,1,0,1]]);
 assert.deepEqual(row.uses.map(use=>[use.itemId,use.on]),[['peel','2026-11-10']]);
 assert.equal(row.appointments.length,2);
 assert.deepEqual(row.sessionProgress,{contracted:3,performed:1,pending:2,scheduled:1,completed:false});
});

test('a scheduled session stays pending until its actual completion is recorded',()=>{
 const contract=chart('contract',1,{title:'Preenchimento',amount:1100,contractedOn:'2026-08-01',status:'active',chartData:{},terms:{type:'single',items:[{id:'fill',name:'Preenchimento',quantity:1}],release:'immediate',paymentMethod:'Pix'}});
 const appointment=chart('appointment',2,{title:'Preenchimento',scheduledOn:'2026-11-10',status:'scheduled',contractSession:{targetType:'contract',targetId:id(1),itemId:'fill'}});
 const entries=[contract,appointment],before=structuredClone(entries);
 const pending=view({entries}).contracts[0];
 assert.deepEqual(pending.sessionProgress,{contracted:1,performed:0,pending:1,scheduled:1,completed:false});
 assert.deepEqual(entries,before);
 appointment.data.status='completed';appointment.data.contractSession.performedOn='2026-11-10';
 assert.deepEqual(view({entries}).contracts[0].sessionProgress,{contracted:1,performed:1,pending:0,scheduled:0,completed:true});
 appointment.data.status='cancelled';
 assert.equal(view({entries}).contracts[0].sessionProgress.completed,false);
});

test('the same treatment sold on separate dates retains its own session progress',()=>{
 const first=chart('contract',1,{title:'Preenchimento',amount:1100,contractedOn:'2026-08-01',procedureId:id(3),chartData:{sessionCount:1}});
 const second=chart('contract',2,{title:'Preenchimento',amount:1200,contractedOn:'2026-11-01',chartData:{sessionCount:1}});
 const procedures=[{id:id(3),status:'active',procedure_key:'filler',performed_on:'2026-08-10'}];
 const contracts=view({entries:[first,second],procedures}).contracts;
 assert.deepEqual(contracts.map(row=>[row.targetId,row.purchaseOn,row.sessionProgress.completed,row.sessionProgress.pending]),[[id(1),'2026-08-01',true,0],[id(2),'2026-11-01',false,1]]);
});

test('a legacy contract with an unknown quantity remains available for review',()=>{
 const [contract]=view({installments:[ledger(1,{total:500,downPayment:0,installments:2,paidCount:0,firstDueOn:'2026-11-01'})]}).contracts;
 assert.equal(contract.sessionProgress.pending,null);
 assert.equal(contract.sessionProgress.completed,false);
});

test('the down payment appears first in the installment calendar so the listed amounts add up to the contract total',()=>{
 // Caso Marcia: anual de R$ 1.680 = entrada de R$ 840 + 4x R$ 210, 4/4 pagas.
 // Antes da correção, o calendário mostrava só 4x210 (R$ 840) contra o total de R$ 1.680.
 const [row]=view({installments:[ledger(1,{saleDate:'2026-08-03',total:1680,downPayment:840,installments:4,paidCount:4,firstDueOn:'2026-08-03',contextSnapshot:{catalogType:'annual-club',clubKind:'botox',label:'Clube do Botox'}})]}).contracts;
 assert.equal(row.total,1680);
 assert.equal(row.installmentTimeline.parcelled,true);
 assert.deepEqual(row.installmentTimeline.schedule.map(item=>[item.number,item.amount,item.remaining]),[[0,840,0],[1,210,0],[2,210,0],[3,210,0],[4,210,0]]);
 assert.equal(row.installmentTimeline.schedule[0].downPayment,true);
 assert.equal(row.installmentTimeline.schedule[0].dueOn,'2026-08-03');
 assert.equal(row.installmentTimeline.schedule.reduce((sum,item)=>sum+item.amount,0),1680);
});
