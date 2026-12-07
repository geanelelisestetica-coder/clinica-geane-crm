import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateFinanceReceipts,buildFinanceState,validateFinanceData,financeToday,addFinanceDays} from '../lib/finance-engine.js';

const settings={year:2026,selectedMonth:10,reportMonth:10};
const plan=(patch={},receiptPatch={})=>({date:'2026-10-01',patient:'Paciente de exemplo',procedure:'Procedimento',quoted:1000,sale:900,gross:900,net:870,status:'Recebido',paymentMethod:'Crédito',receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{},...receiptPatch},...patch});
const item=(data,id='revenue')=>({id,kind:'revenue',version:2,data,archived:false});
const state=(data,options={})=>buildFinanceState([item(data)],settings,{today:'2027-12-31',...options});
const cents=value=>Math.round(value*100);
const sumCents=(rows,key)=>rows.reduce((total,row)=>total+cents(row[key]),0);

test('advance settles the complete net amount next day independently of patient installments',()=>{
 const data=plan({}, {mode:'advance'}),before=structuredClone(data),receipts=calculateFinanceReceipts(data,'2026-10-31');
 assert.deepEqual(receipts,[{number:1,dueOn:'2026-10-02',gross:900,fee:30,net:870,receivedOn:null,status:'pending'}]);
 assert.deepEqual(data,before);
 for(const installments of [1,12,1200])assert.deepEqual(calculateFinanceReceipts(plan({}, {mode:'advance',installments}),'2026-10-31'),receipts);
});

test('the acquirer forecast may replace the next-day default independently from the actual date',()=>{
 const [receipt]=calculateFinanceReceipts(plan({}, {mode:'advance',firstDueOn:'2026-10-06',confirmations:{1:'2026-10-09'}}),'2026-10-31');
 assert.equal(receipt.dueOn,'2026-10-06');
 assert.equal(receipt.receivedOn,'2026-10-09');
});

test('without anticipation the first settlement is exactly 30 days after payment then monthly',()=>{
 const receipts=calculateFinanceReceipts(plan({}, {installments:4}),'2026-10-31');
 assert.deepEqual(receipts.map(row=>row.dueOn),['2026-10-31','2026-11-30','2026-12-31','2027-01-31']);
 assert.equal(receipts.length,4);
});

test('monthly settlement dates retain the first due-day anchor through short and leap months',()=>{
 const ordinary=calculateFinanceReceipts(plan({date:'2026-01-01'},{installments:4}),'2026-10-31');
 assert.deepEqual(ordinary.map(row=>row.dueOn),['2026-01-31','2026-02-28','2026-03-31','2026-04-30']);
 const leap=calculateFinanceReceipts(plan({date:'2028-01-01'},{installments:3}),'2028-01-01');
 assert.deepEqual(leap.map(row=>row.dueOn),['2028-01-31','2028-02-29','2028-03-31']);
});

test('a single credit installment still requires anticipation choice and follows its delay',()=>{
 assert.equal(calculateFinanceReceipts(plan({}, {installments:1}),'2026-10-31')[0].dueOn,'2026-10-31');
 assert.equal(calculateFinanceReceipts(plan({}, {mode:'advance',installments:1}),'2026-10-31')[0].dueOn,'2026-10-02');
 assert.throws(()=>validateFinanceData('revenue',plan({}, {mode:'immediate',installments:1})),error=>error.status===400);
});

test('new plans split cents without losing money and preserve gross equals net plus fee per settlement',()=>{
 for(const [gross,net,installments]of [[100,98.99,3],[.05,.01,4],[1000,999.99,1200],[1.005,.995,3],[0,0,3],[999999999999,999999999998.99,3]]){
  const receipts=calculateFinanceReceipts(plan({gross,net},{installments}),'2026-10-31');
  assert.equal(sumCents(receipts,'gross'),gross===1.005?101:cents(gross));
  assert.equal(sumCents(receipts,'net'),net===.995?100:cents(net));
  assert.equal(sumCents(receipts,'fee'),sumCents(receipts,'gross')-sumCents(receipts,'net'));
  for(const receipt of receipts){assert.equal(cents(receipt.gross),cents(receipt.net)+cents(receipt.fee));assert(receipt.net>=0);}
  const amounts=receipts.map(row=>cents(row.gross));assert(Math.max(...amounts)-Math.min(...amounts)<=1);
 }
});

test('new cent rounding does not change historical fractional-cent entries',()=>{
 const legacy={date:'2026-10-01',gross:500,net:479.2675,status:'Recebido'},s=state(legacy);
 assert.deepEqual(calculateFinanceReceipts(legacy),[]);
 assert.equal(s.totals.received,479.2675);assert.equal(s.totals.fees,20.7325);assert.equal(s.revenue[0].data.net,479.2675);
 assert.deepEqual(s.receipts,[]);
});

test('sale, quote, conversion counts and procedure breakdown are counted once on transaction month',()=>{
 const s=state(plan({date:'2026-09-30'},{installments:4}));
 assert.equal(s.summary[8].sales,900);assert.equal(s.summary[8].quoted,1000);assert.equal(s.summary[8].appointments,1);assert.equal(s.summary[8].closed,1);
 assert.equal(s.totals.sales,0);assert.equal(s.totals.quoted,0);assert.equal(s.annual.sales,900);assert.equal(s.annual.appointments,1);
 assert.equal(s.totals.received,0);assert.equal(s.totals.receivable,217.5);assert.equal(s.annual.receivable,652.5);assert.equal(s.annual.fees,0);
 assert.equal(s.receipts.length,4);assert.equal(s.receipts[0].rootId,'revenue');assert.equal(s.receipts[0].id,'revenue:receipt:1');assert.equal(s.receipts[0].transactionOn,'2026-09-30');
});

test('passing a due date or marking the root received never confirms a settlement',()=>{
 const s=state(plan());
 assert(s.receipts.every(row=>row.status==='pending'&&row.receivedOn===null));
 assert.equal(s.annual.received,0);assert.equal(s.annual.fees,0);assert.equal(s.annual.cashBalance,0);
 assert.equal(s.revenue[0].nextReceiptOn,'2026-10-31');assert.equal(s.revenue[0].scheduledNet,870);assert.equal(s.revenue[0].receivedNet,0);
});

test('explicit confirmations affect cash and fees in actual settlement month rather than due month',()=>{
 const s=state(plan({}, {confirmations:{'1':'2026-11-04','3':'2026-12-31'}}));
 assert.equal(s.summary[9].received,0);assert.equal(s.summary[9].receivable,0);
 assert.equal(s.summary[10].received,290);assert.equal(s.summary[10].fees,10);assert.equal(s.summary[10].receivable,290);
 assert.equal(s.summary[11].received,290);assert.equal(s.annual.received,580);assert.equal(s.annual.fees,20);assert.equal(s.annual.receivable,290);
 assert.equal(s.revenue[0].nextReceiptOn,'2026-11-30');assert.equal(s.revenue[0].scheduledNet,290);assert.equal(s.revenue[0].receivedNet,580);
 assert.equal(s.receipts[0].date,'2026-11-04');assert.equal(s.receipts[0].dueOn,'2026-10-31');
});

test('immediate methods require one installment and explicit cash confirmation',()=>{
 const data=plan({paymentMethod:'Pix'}, {mode:'immediate',installments:1}),receipts=calculateFinanceReceipts(data,'2026-10-31');
 assert.equal(receipts.length,1);assert.equal(receipts[0].dueOn,data.date);assert.equal(receipts[0].status,'pending');
 assert.equal(state(data).totals.received,0);
 const received=state({...data,receiptPlan:{...data.receiptPlan,confirmations:{'1':'2026-10-01'}}});
 assert.equal(received.totals.received,870);assert.equal(received.totals.receivable,0);assert.equal(received.totals.fees,30);
});

test('reports combine original report rules with settlements while excluding planned root net',()=>{
 const planned=item(plan({date:'2026-09-30'},{installments:3})),legacy=item({date:'2026-10-03',net:80,gross:100,status:'A receber'},'legacy');
 const s=buildFinanceState([planned,legacy],settings,{today:'2026-10-31',reportMonth:10});
 assert.equal(s.report.revenue.length,1);assert.equal(s.report.receipts.length,1);assert.equal(s.report.received,370);assert.equal(s.totals.received,0);assert.equal(s.totals.receivable,390);
 const initial=state(plan({date:'2026-10-02'}),{reportMonth:10});
 assert.equal(initial.report.revenue.length,1);assert.equal(initial.report.receipts.length,0);assert.equal(initial.report.received,0);
});

test('settlement years include cross-year dates and each selected year accounts only its settlements',()=>{
 const data=plan({date:'2026-12-02'},{installments:3}),s=state(data),next=state(data,{year:2027,month:1});
 assert(s.years.includes(2027));assert.equal(s.annual.sales,900);assert.equal(s.annual.receivable,0);
 assert.equal(next.annual.sales,0);assert.equal(next.annual.receivable,870);assert.equal(next.totals.receivable,290);
});

test('archiving a revenue removes every computed settlement and preserves the saved plan',()=>{
 const row={...item(plan()),archived:true},before=structuredClone(row),s=buildFinanceState([row],settings,{today:'2026-10-31'});
 assert.deepEqual(s.receipts,[]);assert.equal(s.revenue.length,0);assert.equal(s.annual.sales,0);assert.equal(s.annual.receivable,0);
 assert.equal(s.archivedItems[0].receipts.length,3);assert.deepEqual(row,before);
});

test('structured validation enforces date, payment method, gross/net and explicit credit mode',()=>{
 const invalid=[
  {date:null},{date:'2026-02-30'},{paymentMethod:''},{paymentMethod:15},{gross:null},{gross:'900'},{net:null},{net:901},{net:-1},
  {receiptPlan:{version:2,mode:'monthly',installments:3}},
  {receiptPlan:{version:1,mode:'other',installments:3}},
  {receiptPlan:{version:1,mode:'immediate',installments:1}},
  {receiptPlan:{version:1,mode:'monthly',installments:0}},
  {receiptPlan:{version:1,mode:'monthly',installments:1.5}},
  {receiptPlan:{version:1,mode:'monthly',installments:1201}},
  {receiptPlan:{version:1,mode:'monthly',installments:3,extra:true}},
 ];
 for(const patch of invalid)assert.throws(()=>validateFinanceData('revenue',plan(patch)),error=>error.status===400,JSON.stringify(patch));
 for(const paymentMethod of ['Crédito','Cartão','Cartão de crédito','Credit card']){
  assert.doesNotThrow(()=>validateFinanceData('revenue',plan({paymentMethod})));
  assert.throws(()=>validateFinanceData('revenue',plan({paymentMethod},{mode:'immediate',installments:1})),error=>error.status===400);
 }
});

test('noncredit labels reject delayed plans and debit can be recorded immediately',()=>{
 for(const paymentMethod of ['Pix','Dinheiro','Débito','Cartão de débito','Debit card']){
  assert.throws(()=>validateFinanceData('revenue',plan({paymentMethod})),error=>error.status===400);
  assert.doesNotThrow(()=>validateFinanceData('revenue',plan({paymentMethod},{mode:'immediate',installments:1})));
  assert.throws(()=>validateFinanceData('revenue',plan({paymentMethod},{mode:'immediate',installments:2})),error=>error.status===400);
 }
});

test('manual fee must reconcile to plan gross minus net including explicit zero',()=>{
 assert.doesNotThrow(()=>validateFinanceData('revenue',plan({feeOverride:30})));
 assert.doesNotThrow(()=>validateFinanceData('revenue',plan({gross:900,net:900,feeOverride:0})));
 assert.throws(()=>validateFinanceData('revenue',plan({feeOverride:0})),error=>error.status===400);
 assert.throws(()=>validateFinanceData('revenue',plan({feeOverride:31})),error=>error.status===400);
});

test('confirmations require valid existing installment numbers and real nonfuture dates',()=>{
 const today=financeToday(),future=addFinanceDays(today,1);
 for(const confirmations of [[],{'0':'2026-10-01'},{'01':'2026-10-01'},{'4':'2026-10-01'},{'1':'2026-09-30'},{'1':'2026-02-30'},{'1':future},{'1':true},{'1':null}])assert.throws(()=>validateFinanceData('revenue',plan({}, {confirmations})),error=>error.status===400);
 assert.throws(()=>validateFinanceData('revenue',plan({}, {mode:'advance',confirmations:{'2':'2026-10-02'}})),error=>error.status===400);
 assert.throws(()=>calculateFinanceReceipts(plan({}, {confirmations:{'1':'2026-11-01'}}),'2026-10-31'),error=>error.status===400);
 assert.doesNotThrow(()=>calculateFinanceReceipts(plan({}, {confirmations:{'1':'2026-10-31'}}),'2026-10-31'));
});

test('invalid persisted plans are flagged and cannot manufacture fallback cash',()=>{
 const s=state(plan({}, {mode:'invalid'}));
 assert.equal(s.receipts.length,0);assert.equal(s.totals.received,0);assert.equal(s.totals.receivable,0);
 assert(s.alerts.some(alert=>alert.field==='receiptPlan'));assert.equal(s.totals.sales,900);
});

test('legacy missing payment details remain editable and no validation is retroactively imposed',()=>{
 for(const data of [{date:null,net:null},{date:'2026-10-01',net:12.3456},{date:'2026-10-01',paymentMethod:'Crédito',gross:100,net:90},{date:'2026-10-01',receiptPlan:null}])assert.doesNotThrow(()=>validateFinanceData('revenue',data));
});
