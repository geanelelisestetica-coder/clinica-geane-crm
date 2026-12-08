import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validateChartProtocol,protocolPaymentSchedule,chartProtocolInstallmentData,chartProcedureInstallmentData} from '../lib/patient-chart-protocol.js';
import {calculateFinanceInstallment,validateFinanceData,buildFinanceState} from '../lib/finance-engine.js';
import {validateChartData} from '../lib/patient-chart.js';
import {projectFinancialItems} from '../lib/integration.js';
import {validateRevenueWrite} from '../lib/finance-repository.js';

const protocol={type:'annual-club',clubKind:'skin',startOn:'2026-01-31',firstDueOn:'2026-01-31',paymentMethod:'pix',installments:12};
const personId=randomUUID(),procedureId=randomUUID(),receiptId=randomUUID();
const args={protocol,total:1000,personId,procedureId,patient:'Paciente de teste',name:'Clube da Pele em Dia',receiptId};

test('annual clubs end one year after contracting, including leap days; finite combos have no annual expiry',()=>{
 assert.equal(validateChartProtocol({...protocol,startOn:'2024-02-29',firstDueOn:'2024-02-29'}).endOn,'2025-02-28');
 assert.equal(validateChartProtocol({...protocol,endOn:'2026-10-20',firstDueOn:'2026-01-15'}).endOn,'2026-10-20');
 assert.equal(validateChartProtocol({...protocol,type:'combo'}).endOn,null);
 assert.equal(validateChartProtocol(null),null);
 for(const patch of [{startOn:'2026-02-30'},{installments:0},{installments:'12'},{paymentMethod:'unknown'},{firstDueOn:'2019-12-31'},{endOn:'2026-01-01'},{endOn:'2099-01-01'},{clubKind:'unknown'}])assert.throws(()=>validateChartProtocol({...protocol,...patch}),error=>error.status===400);
 assert.throws(()=>validateChartData('procedure-detail',{procedureId,protocol}),/Vincule/);
 assert.equal(validateChartData('procedure-detail',{procedureId,groupId:randomUUID(),protocol}).protocol.endOn,'2027-01-31');
 assert.throws(()=>validateChartData('procedure-detail',{procedureId,groupId:randomUUID(),protocol,patientPaidAmount:100}),/parcelas confirmadas/);
 assert.throws(()=>validateChartProtocol({...protocol,paymentMethod:'cash'}),/Pix ou cartão/);
 assert.throws(()=>validateChartProtocol({...protocol,paymentMethod:'other'}),/Pix ou cartão/);
});

test('annual Pix creates twelve monthly obligations without marking any payment received',()=>{
 const data=chartProtocolInstallmentData(args);validateFinanceData('installment',data);
 assert.equal(data.installments,12);assert.equal(data.downPayment,0);assert.equal(data.paidCount,0);assert.equal(data.initialReceiptId,undefined);
 const schedule=protocolPaymentSchedule(protocol,1000);assert.equal(schedule[1].dueOn,'2026-02-28');assert.equal(schedule[2].dueOn,'2026-03-31');
 assert.equal(schedule.reduce((sum,row)=>sum+Math.round(row.amount*100),0),100000);
 assert.equal(calculateFinanceInstallment(data,'2026-01-31').balance,1000);
 assert.equal(calculateFinanceInstallment({...data,paidCount:2},'2026-03-01').nextDueOn,'2026-03-31');
 const state=buildFinanceState([{id:randomUUID(),kind:'installment',data}],{}, {year:2026,month:1,today:'2026-01-31'});assert.equal(state.summary[0].received,0);assert.equal(state.summary[0].sales,0);
});

test('only an explicitly confirmed first Pix leaves eleven remaining and retains its exact receipt link',()=>{
 const receipt={gross:83.34,net:83.34,receiptPlan:{mode:'immediate',confirmations:{'1':'2026-01-31'}}};
 const data=chartProtocolInstallmentData({...args,receipt});validateFinanceData('installment',data);
 assert.equal(data.installments,11);assert.equal(data.downPayment,83.34);assert.equal(data.paidCount,0);assert.equal(data.initialReceiptId,receiptId);assert.equal(data.firstDueOn,'2026-02-28');
 const first=calculateFinanceInstallment(data,'2026-01-31');assert.equal(first.nextLabel,'2ª de 12');assert.equal(first.balance,916.66);
 const next=calculateFinanceInstallment({...data,paidCount:1},'2026-03-01');assert.equal(next.nextDueOn,'2026-03-31');assert.equal(next.nextLabel,'3ª de 12');
 assert.equal(calculateFinanceInstallment({...data,paidCount:11},'2027-01-31').balance,0);
 assert.equal(chartProtocolInstallmentData({...args,receipt:{...receipt,receiptPlan:{confirmations:{}}}}).downPayment,0);
 assert.throws(()=>chartProtocolInstallmentData({...args,receipt:{...receipt,gross:500}}),/primeira parcela/);
});

test('card settlement plans and single-payment protocols create no duplicate Pix debt',()=>{
 for(const paymentMethod of ['card','card-anticipated'])assert.equal(chartProtocolInstallmentData({...args,protocol:{...protocol,paymentMethod}}),null);
 for(const paymentMethod of ['cash','other'])assert.equal(chartProtocolInstallmentData({...args,protocol:{...protocol,paymentMethod,installments:1}}),null);
 assert.equal(chartProtocolInstallmentData({...args,protocol:{...protocol,installments:1}}),null);
 assert.equal(chartProtocolInstallmentData({...args,total:0}),null);
});

test('monthly protocol cents and original legacy thirty-day schedules stay distinct',()=>{
 const legacy={saleDate:'2026-01-31',firstDueOn:'2026-01-31',total:1000,downPayment:0,installments:12,paidCount:2};
 assert.equal(calculateFinanceInstallment(legacy,'2026-03-01').nextDueOn,'2026-04-01');
 const monthly=chartProtocolInstallmentData(args);assert.throws(()=>validateFinanceData('installment',{...monthly,installmentAmounts:[1]}),/parcelas mensais/);
 assert.throws(()=>validateFinanceData('installment',{...monthly,installmentAmounts:Array(12).fill(1)}),/parcelas mensais/);
});

test('a future installment receipt resolves its originating procedure through explicit IDs',()=>{
 const ledgerId=randomUUID(),id=randomUUID(),items=[{id:ledgerId,kind:'installment',data:chartProtocolInstallmentData(args)},{id,kind:'revenue',data:{installmentId:ledgerId,patient:'Nome antigo',sale:999,gross:83.34}}];
 const result=projectFinancialItems(items,{patients:[{id:personId,name:'Paciente atual'}],procedures:[{id:procedureId,person_id:personId,status:'active',procedure_key:'hair'}]});
 assert.equal(result[1].data.chartProcedureId,procedureId);assert.equal(result[1].data.personId,personId);assert.equal(result[1].data.sale,0);assert.equal(result[1].data.patient,'Paciente atual');
});

test('a protocol sales receipt cannot accept extra Pix outside its linked installment ledger',()=>{
 const data={date:'2026-01-31',gross:0,net:0,paymentMethod:'Pix',sale:1200,chartProtocolInstallmentId:randomUUID(),receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}},previous={data};
 assert.equal(validateRevenueWrite({...data,notes:'Anotação conservada'},previous).gross,0);
 for(const patch of [{gross:100,net:100},{paymentMethod:'Dinheiro'},{date:'2026-02-01'}])assert.throws(()=>validateRevenueWrite({...data,...patch},previous),/aba Parcelas/);
});

test('standalone procedure on Pix installments creates one monthly ledger with the first due date asked at launch',()=>{
 const base={installments:3,firstDueOn:'2026-10-10',paymentMethod:'Pix',total:1000,personId,patient:'Paciente de teste',procedureId,name:'Botox terço superior',saleDate:'2026-10-01',receiptId};
 const data=chartProcedureInstallmentData(base);validateFinanceData('installment',data);
 assert.equal(data.installments,3);assert.equal(data.downPayment,0);assert.equal(data.paidCount,0);
 assert.equal(data.firstDueOn,'2026-10-10');assert.equal(data.scheduleAnchorOn,'2026-10-10');
 assert.equal(data.plannedPaymentMethod,'Pix');assert.equal(data.paymentMethod,'Pix');
 assert.deepEqual(data.installmentAmounts,[333.34,333.33,333.33]);
 assert.equal(calculateFinanceInstallment(data,'2026-10-01').balance,1000);
 assert.equal(calculateFinanceInstallment(data,'2026-10-01').nextDueOn,'2026-10-10');
 assert.equal(calculateFinanceInstallment({...data,paidCount:1},'2026-10-11').nextDueOn,'2026-11-10');
 const state=buildFinanceState([{id:randomUUID(),kind:'installment',data}],{}, {year:2026,month:10,today:'2026-10-01'});assert.equal(state.summary[0].sales,0);
 for(const method of ['Boleto','Dinheiro','Transferência'])assert.equal(chartProcedureInstallmentData({...base,paymentMethod:method}).plannedPaymentMethod,method);
 const firstPaid=chartProcedureInstallmentData({...base,receipt:{gross:333.34,net:333.34,receiptPlan:{mode:'immediate',confirmations:{'1':'2026-10-01'}}}});validateFinanceData('installment',firstPaid);
 assert.equal(firstPaid.installments,2);assert.equal(firstPaid.downPayment,333.34);assert.equal(firstPaid.firstDueOn,'2026-11-10');assert.equal(firstPaid.initialReceiptId,receiptId);
 assert.equal(calculateFinanceInstallment(firstPaid,'2026-10-01').balance,666.66);
 assert.equal(chartProcedureInstallmentData({...base,receipt:{gross:0,net:0,receiptPlan:{mode:'immediate',confirmations:{}}}}).downPayment,0);
 assert.throws(()=>chartProcedureInstallmentData({...base,receipt:{gross:500,net:500,receiptPlan:{mode:'immediate',confirmations:{'1':'2026-10-01'}}}}),/primeira parcela/);
 for(const patch of [{installments:1},{installments:121},{installments:'3'},{firstDueOn:'2026-09-30'},{firstDueOn:'2026-02-30'},{paymentMethod:'Cartão de crédito'},{paymentMethod:'Cartão de débito'},{paymentMethod:''},{total:0},{total:-10},{saleDate:'2026-10-11'}])assert.throws(()=>chartProcedureInstallmentData({...base,...patch}),error=>error.status===400);
});
