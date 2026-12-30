import test from 'node:test';
import assert from 'node:assert/strict';
import {financialPatients,projectFinancialItems,patientFinancialState,crmFinancialSummary} from '../lib/integration.js';
import {buildFinanceState} from '../lib/finance-engine.js';

const personId='11111111-1111-4111-a111-111111111111',procId='22222222-2222-4222-a222-222222222222',recordId='33333333-3333-4333-a333-333333333333';
const person={id:personId,primary_record_id:recordId},record={id:recordId,person_id:personId,cells:['Em andamento','Nome atual','31987654321'],archived:false},patient={id:personId,name:'Nome atual',phone:'31987654321',archived:false};
const procedure={id:procId,person_id:personId,procedure_key:'botox',performed_on:'2026-10-01',amount:'900.00',status:'active'};
const root=(data={},id=procId)=>({id,kind:'revenue',version:2,archived:false,data:{date:'2026-10-01',patient:'Nome anterior',procedure:'botox',sale:500,gross:900,net:870,status:'A receber',personId,crmProcedureId:procId,paymentMethod:'Cartão de crédito',receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{'1':'2026-10-31'}},...data}});
const fixed={today:'2026-10-31',year:2026,month:10};

test('financial patient list follows the current primary active record and retains archived identities',()=>{
 const older={...record,id:'44444444-4444-4444-a444-444444444444',cells:['','Nome antigo','000'],archived:true};
 assert.deepEqual(financialPatients([person],[older,record]),[patient]);
 assert.equal(financialPatients([person],[{...record,archived:true}])[0].archived,true);
});

test('linked revenue reads current patient, procedure and amount without rewriting any saved row',()=>{
 const saved=root(),before=structuredClone(saved),[row]=projectFinancialItems([saved],{patients:[patient],procedures:[procedure]});
 assert.equal(row.data.patient,'Nome atual');assert.equal(row.data.procedure,'Botox');assert.equal(row.data.sale,900);assert.equal(row.integration.type,'crm-procedure');assert.deepEqual(row.integration.lockedFields,['patient','procedure','sale']);assert(row.integration.archiveLocked);
 assert.deepEqual(saved,before);assert.equal(saved.data.sale,500);
});

test('changing a CRM amount to zero or null updates effective sales while confirmed cash remains intact',()=>{
 for(const amount of [0,null]){
  const saved=root(),rows=projectFinancialItems([saved],{patients:[patient],procedures:[{...procedure,amount}]}),state=buildFinanceState(rows,{},fixed);
  assert.equal(state.totals.sales,0);assert.equal(state.totals.received,290);assert.equal(state.totals.fees,10);assert.equal(state.revenue[0].data.sale,amount);assert.equal(saved.data.sale,500);assert.equal(saved.data.receiptPlan.confirmations['1'],'2026-10-31');
 }
});

test('same-name historical entries remain unlinked and retain exact original values',()=>{
 const saved=root({patient:'Nome atual',personId:undefined,crmProcedureId:undefined,net:479.2675,receiptPlan:null},'55555555-5555-4555-a555-555555555555'),[row]=projectFinancialItems([saved],{patients:[patient],procedures:[procedure]});
 assert.equal(row.integration.type,null);assert.equal(row.data.net,479.2675);assert.equal(row.data.sale,500);assert.equal(row.data.personId,undefined);
 assert.equal(patientFinancialState(buildFinanceState([row],{},fixed),personId).items.length,0);
});

test('existing debt collections contribute cash but never create another sale or quote',()=>{
 const debtId='66666666-6666-4666-a666-666666666666',income=root({crmProcedureId:undefined,installmentId:debtId,sale:300,quoted:300,gross:300,net:285},'77777777-7777-4777-a777-777777777777'),debt={id:debtId,kind:'installment',data:{patient:'Nome do parcelamento',personId}};
 const rows=projectFinancialItems([income,debt],{patients:[patient],procedures:[]}),row=rows[0];assert.equal(row.data.sale,0);assert.equal(row.data.quoted,0);assert.equal(row.data.patient,'Nome atual');assert.equal(row.integration.type,'installment-receipt');assert(row.integration.archiveLocked);assert(row.integration.lockedFields.includes('gross'));
 const state=buildFinanceState(rows,{},fixed);assert.equal(state.totals.sales,0);assert.equal(state.totals.received,95);
});

test('patient financial overview includes only explicit links and separates pending from confirmed credits',()=>{
 const direct=root({crmProcedureId:undefined,paymentMethod:'Pix',sale:200,gross:200,net:190,status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':'2026-10-02'}}},'88888888-8888-4888-a888-888888888888'),unlinked=root({personId:undefined,crmProcedureId:undefined},'99999999-9999-4999-a999-999999999999');
 const projected=projectFinancialItems([root(),direct,unlinked],{patients:[patient],procedures:[procedure]}),overview=patientFinancialState(buildFinanceState(projected,{},fixed),personId);
 assert.equal(overview.items.length,2);assert.equal(overview.receipts.length,4);assert.deepEqual(overview.summary,{sales:1100,gross:1100,netReceived:480,netPending:580,patientPending:0,bankPending:580,feesReceived:20,receiptsReceived:2,receiptsPending:2});assert(overview.unlinkedHistoricalExcluded);
});

test('archived patient transactions remain visible for history but are excluded from financial summary',()=>{
 const row={...root(),archived:true},overview=patientFinancialState(buildFinanceState(projectFinancialItems([row],{patients:[patient],procedures:[procedure]}),{},fixed),personId);
 assert.equal(overview.items.length,1);assert.equal(overview.summary.sales,0);assert.equal(overview.summary.netReceived,0);assert.equal(overview.receipts.length,0);
});

test('only cancelled CRM procedures without confirmed credits permit explicit financial archival',()=>{
 const pending=root({receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}});
 const context={patients:[patient],procedures:[{...procedure,status:'cancelled'}]};
 assert.equal(projectFinancialItems([pending],context)[0].integration.archiveLocked,false);
 assert.equal(projectFinancialItems([root()],context)[0].integration.archiveLocked,true);
});

test('procedure cancellation removes the sale, outstanding receipts and ledger while preserving posted credits',()=>{
 const ledger={id:'debt',kind:'installment',data:{personId,chartProcedureId:procId,total:900,downPayment:0,installments:3,paidCount:1,firstDueOn:'2026-10-31'}};
 const split=root({crmProcedureId:undefined,chartProcedureId:procId,receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}},'split');
 const saved=root(),context={patients:[patient],procedures:[{...procedure,status:'cancelled'}]};
 const state=buildFinanceState(projectFinancialItems([saved,split,ledger],context),{},fixed);
 assert.equal(state.annual.sales,0);
 assert.equal(state.annual.receivable,0);
 assert.equal(state.annual.received,290);
 assert.equal(state.annual.fees,10);
 assert.deepEqual(state.archivedItems.map(row=>row.id),['split','debt']);
 assert.equal(state.revenue[0].statusLabel,'Cancelado');
 assert.equal(saved.data.sale,500);
});

test('a forecast transferred to a linked ledger preserves one sale and only already confirmed credit slices',()=>{
 const saved=root({receiptForecastLedgerId:'ledger'});
 const state=buildFinanceState(projectFinancialItems([saved],{patients:[patient],procedures:[procedure]}),{},fixed);
 assert.equal(state.annual.sales,900);
 assert.equal(state.annual.receivable,0);
 assert.equal(state.annual.received,290);
 assert.deepEqual(state.receipts.map(row=>row.number),[1]);
 assert.equal(saved.data.receiptPlan.installments,3);
});

test('card settlements keep an approved purchase active apart from the cancelled visit and patient debt',()=>{
 const ledger={id:'card-ledger',kind:'installment',data:{personId,chartProcedureId:procId,cardSettlementRootId:'card-root',total:540,downPayment:0,installments:2,paidCount:1}};
 const purchase={id:'card-root',kind:'revenue',data:{personId,date:'2026-09-18',sale:540,gross:540,net:518.18,status:'A receber',paymentMethod:'Crédito',cardSettlementLedgerId:ledger.id,
  receiptPlan:{version:1,mode:'monthly',installments:2,confirmations:{1:'2026-09-29'},calendar:[{dueOn:'2026-09-29',expectedNet:259.09,receivedNet:259.09,advance:true},{dueOn:'2026-11-17',expectedNet:259.09}]}}};
 const projected=projectFinancialItems([root({receiptForecastLedgerId:ledger.id,receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}}),ledger,purchase],{patients:[patient],procedures:[{...procedure,status:'cancelled'}]});
 const state=buildFinanceState(projected,{reportMonth:11},{year:2026,month:11,today:'2026-11-30'});
 assert.equal(state.annual.sales,540);
 assert.equal(state.annual.received,259.09);
 assert.equal(state.totals.received,0);
 assert.equal(state.report.received,0);
 assert.equal(state.installmentTotals.overdue,0);
 assert.equal(state.insights.installment.year.overdueCount,0);
 assert.equal(state.installments[0].status,'acquirer_pending');
 assert.equal(state.installments[0].cardSettlement.receipts[1].receivedOn,null);
});

test('canceling a formal sale withdraws the customer debt but keeps approved operator settlements to reconcile',()=>{
 const id='99999999-9999-4999-a999-999999999999';
 const contract={id,person_id:personId,kind:'contract',data:{status:'cancelled',amount:900,title:'Contrato'}};
 const ledger={id:'ledger',kind:'installment',data:{personId,chartContractId:id,total:900}};
 const receipt={id,kind:'revenue',archived:false,data:{personId,chartContractId:id,date:'2026-10-01',sale:900,gross:900,net:870,status:'A receber',paymentMethod:'Crédito',receiptPlan:{mode:'monthly',version:1,installments:3,confirmations:{1:'2026-10-02'}}}};
 const projected=projectFinancialItems([ledger,receipt],{patients:[patient],contracts:[contract]});
 assert.equal(projected[0].archived,true);
 assert.equal(projected[1].data.sale,0);
 assert.equal(projected[1].integration.contractCancelled,true);
 assert.equal(projected[1].archived,false);
 const result=buildFinanceState(projected,{},fixed);
 assert.equal(result.annual.sales,0);
 assert.equal(result.annual.received,290);
 assert.equal(result.receipts.filter(row=>!row.receivedOn).length,2);
});

test('the same catalog club labels its procedure, installments and receipts without adding another sale',()=>{
 const label='Clube da Pele em Dia',club={...procedure,procedure_key:'other'};
 const detail={id:'detail',kind:'procedure-detail',person_id:personId,data:{procedureId:procId,catalogId:'club-skin',groupName:label,protocol:{type:'annual-club',clubKind:'skin'}}};
 const ledger={id:'ledger',kind:'installment',data:{personId,chartProcedureId:procId,context:{type:'club',id:detail.id},contextLabel:'Clube da pele',total:900,installments:3,paidCount:1}};
 const main=root({receiptForecastLedgerId:ledger.id});
 const child=root({crmProcedureId:undefined,installmentId:ledger.id,procedure:'Pele em dia',receiptPlan:null,gross:300},'payment');
 const [sale,installments,receipt]=projectFinancialItems([main,ledger,child],{patients:[patient],procedures:[club],contextEntries:[detail]});
 assert.deepEqual([sale.data.procedure,installments.contextDisplay.label,receipt.data.procedure],[label,label,label]);
 assert.equal(sale.data.sale,900);
 assert.equal(receipt.data.sale,0);
 assert.equal(receipt.data.gross,300);
 assert.equal(ledger.data.contextLabel,'Clube da pele');
});

test('CRM quotes and performed procedures have a distinct monthly commercial summary without adding cash',()=>{
 const quotes=[{presented_on:'2026-10-01',amount:'1000.10',status:'closed'},{presented_on:'2026-10-15',amount:200,status:'open'},{presented_on:'2026-11-01',amount:900,status:'closed'}],procedures=[procedure,{...procedure,amount:500,status:'cancelled'},{...procedure,performed_on:'2026-11-01',amount:700}];
 const summary=crmFinancialSummary({quotes,procedures,...fixed});assert.deepEqual(summary,{quotesCount:2,quotedAmount:1200.1,closedQuotesCount:1,closedQuotesAmount:1000.1,proceduresCount:1,procedureAmount:900});
 const state=buildFinanceState([],{},fixed);assert.equal(state.totals.sales,0);assert.equal(state.totals.received,0);assert.equal(state.totals.receivable,0);
});

test('mixed procedure payment parts retain current patient identity and never duplicate a sale or quote',()=>{
 const extra=root({crmProcedureId:undefined,chartProcedureId:procId,chartPaymentSplit:true,sale:900,quoted:900,gross:300,net:285},'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'),saved=structuredClone(extra);
 const [part]=projectFinancialItems([extra],{patients:[patient],procedures:[procedure]});assert.equal(part.data.sale,0);assert.equal(part.data.quoted,0);assert.equal(part.data.personId,personId);assert.equal(part.data.patient,patient.name);assert.equal(part.data.procedure,'Botox');assert.equal(part.integration.type,'crm-procedure-receipt');assert(part.integration.lockedFields.includes('gross'));assert(part.integration.archiveLocked);assert.deepEqual(extra,saved);
 const pending={...extra,data:{...extra.data,receiptPlan:{version:1,mode:'monthly',installments:3,confirmations:{}}}};assert.equal(projectFinancialItems([pending],{patients:[patient],procedures:[{...procedure,status:'cancelled'}]})[0].integration.archiveLocked,false);assert(projectFinancialItems([extra],{patients:[patient],procedures:[]})[0].integration.archiveLocked);
});

test('deleting a linked budget does not synthesize another quote from the surviving records',async()=>{
 const {financeCommercialRows}=await import('../lib/integration.js');
 const patient='patient-01',contract={id:'contract-a',person_id:patient,kind:'contract',data:{status:'active',title:'Teste',contractedOn:'2026-12-01',amount:300}};
 const procedure={id:'procedure-a',person_id:patient,procedure_key:'botox',status:'performed',performed_on:'2026-12-01',amount:200};
 const context={today:'2026-12-03',contracts:[contract],procedures:[procedure]};
 assert.equal(financeCommercialRows([],context).length,2);
 const tombstone={person_id:patient,contractIds:[contract.id],procedureIds:[procedure.id]};
 assert.deepEqual(financeCommercialRows([],{...context,deletedBudgetLinks:[tombstone]}),[]);
 assert.equal(financeCommercialRows([],{...context,deletedBudgetLinks:[{...tombstone,person_id:'wrong-patient'}]}).length,2);
});

test('card settlement without an operator calendar is recognized by the reciprocal monthly/advance link (regressão Ingrid)',()=>{
 // Compra fictícia de 2640 no cartão, líquido 2533,34 da operadora,
 // sem calendar gravado: vínculo recíproco root <-> ledger, mesma
 // paciente e receiptPlan monthly/advance bastam para o ledger ser
 // repasse da operadora, não dívida da paciente.
 for(const mode of ['monthly','advance']){
  const ledger={id:'card-ledger',kind:'installment',version:1,data:{personId,chartContractId:'contract',cardSettlementRootId:'card-root',patient:'Pessoa fictícia',description:'Clube fictício',saleDate:'2026-12-03',total:2640,downPayment:0,installments:12,paidCount:0,firstDueOn:'2027-01-03'}};
  const purchase={id:'card-root',kind:'revenue',version:1,data:{personId,date:'2026-12-03',sale:0,gross:2640,net:2533.34,status:'A receber',paymentMethod:'Cartão de crédito',cardSettlementLedgerId:ledger.id,receiptPlan:{version:1,mode,installments:12,confirmations:{}}}};
  const projected=projectFinancialItems([ledger,purchase],{patients:[patient]});
  assert.equal(projected[0].cardSettlement?.id,'card-root',mode);
  const state=buildFinanceState(projected,{},{today:'2026-12-16',year:2026,month:12});
  assert.equal(state.installments[0].cardSettlement.receipts.length,mode==='monthly'?12:1,mode);
  assert.equal(state.installments[0].balance,2640,mode);
  assert.equal(state.installments[0].totalReceived,0,mode);
  assert.equal(state.installmentTotals.balance,0,mode);
 }
 // Sem reciprocidade, de outra paciente, forecast ou modo que não é
 // compra aprovada: não vira repasse.
 const ledger={id:'card-ledger',kind:'installment',version:1,data:{personId,cardSettlementRootId:'card-root',total:2640,downPayment:0,installments:12,paidCount:0,firstDueOn:'2027-01-03'}};
 const purchase={id:'card-root',kind:'revenue',version:1,data:{personId,date:'2026-12-03',sale:0,gross:2640,net:2533.34,status:'A receber',paymentMethod:'Cartão de crédito',cardSettlementLedgerId:ledger.id,receiptPlan:{version:1,mode:'monthly',installments:12,confirmations:{}}}};
 const variants=[
  [{...ledger,data:{...ledger.data,cardSettlementRootId:'outro-root'}},purchase],
  [ledger,{...purchase,data:{...purchase.data,personId:'outra-paciente'}}],
  [ledger,{...purchase,data:{...purchase.data,receiptForecastLedgerId:ledger.id}}],
  [ledger,{...purchase,data:{...purchase.data,duplicateOf:'outro-root'}}],
  [ledger,{...purchase,data:{...purchase.data,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}}}],
 ];
 for(const items of variants)assert.equal(projectFinancialItems(items,{patients:[patient]})[0].cardSettlement,undefined);
});
