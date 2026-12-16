import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFinanceState,recordFinancePayment,replanFinanceInstallment} from '../lib/finance-engine.js';
import {patientFinancialState} from '../lib/integration.js';
await import('../public/patient-chart-financial.js');
const build=globalThis.GeaneChartFinancialSummary.build;
const proc=(id,amount,extra={})=>({id,person_id:'p',procedure_key:'filler',amount,status:'active',version:1,performed_on:'2026-10-31',...extra});
const meta=(id,extra={})=>({id:'meta-'+id,person_id:'p',kind:'procedure-detail',version:1,archived:false,data:{procedureId:id,...extra}});
const root=(id,procedureId,gross,extra={})=>({id,kind:'revenue',archived:false,data:{personId:'p',crmProcedureId:procedureId,gross,net:gross,status:'A receber',...extra}});
const detail=(procedures,items=[],receipts=[])=>({patient:{id:'p'},procedures,financial:{items,receipts}});

test('summary counts each real procedure once and never counts a combo wrapper, quote or plan',()=>{
 const p=proc('a','1100.00'),q=proc('b',1890),cancelled=proc('c',900,{status:'cancelled'}),other=proc('d',800,{person_id:'other'}),d=detail([p,q,p,cancelled,other]);
 d.quotes=[{amount:8000}];const result=build(d,[meta('a',{groupId:'g',groupName:'Combo',patientPaidAmount:1100}),meta('b',{groupId:'g',patientPaidAmount:1890}),{kind:'planning',data:{total:9999}}]);
 assert.equal(result.count,2);assert.equal(result.total,2990);assert.equal(result.paid,2990);assert.equal(result.balance,0);assert.equal(result.paidPercentage,100);
});
test('the patient can have paid credit in full while bank settlement is still pending',()=>{
 const r=root('receipt','a',1000,{paymentMethod:'Cartão de crédito',receiptPlan:{mode:'monthly',installments:5,confirmations:{}}}),result=build(detail([proc('a',1000,{financeReceipt:r})],[r],[{rootId:r.id,id:'part1',number:1,gross:200,net:190,receivedOn:null}]),[meta('a',{patientPaidAmount:1000})]);
 assert.equal(result.paid,1000);assert.equal(result.balance,0);assert.equal(result.cashReceived,0);assert.equal(result.rows[0].paymentSource,'declared');assert.match(result.rows[0].paymentLabel,/5x/);
});
test('mixed payments, duplicate roots and duplicate cash slices are counted once using gross',()=>{
 const a=root('r1','a',400,{paymentMethod:'Pix',status:'Recebido'}),b=root('r2',null,600,{crmProcedureId:undefined,chartProcedureId:'a',sale:0,quoted:0,paymentMethod:'Cartão de crédito',receiptPlan:{mode:'monthly',installments:3,confirmations:{1:'2026-10-31'}}});
 const slice={id:'part',rootId:'r2',number:1,gross:200,net:180,receivedOn:'2026-10-31'},result=build(detail([proc('a',1000,{financeReceipt:a})],[a,a,b],[slice,slice]));
 assert.equal(result.paid,600);assert.equal(result.cashReceived,580);assert.equal(result.balance,400);assert.match(result.rows[0].paymentLabel,/Pix/);assert.match(result.rows[0].paymentLabel,/3x/);
});
test('planned receipt status never substitutes for an actual bank confirmation',()=>{
 const r=root('r','a',100,{status:'Recebido',receiptPlan:{mode:'immediate',installments:1,confirmations:{}}});
 const result=build(detail([proc('a',100,{financeReceipt:r})],[r]));assert.equal(result.cashReceived,0);assert.equal(result.paid,0);assert.equal(result.balance,100);
});
test('partial and unknown totals are explicit and missing receipts do not invent a zero debt',()=>{
 const result=build(detail([proc('a',null),proc('b',100),proc('c',0)]));
 assert.equal(result.count,3);assert.equal(result.unknownTotalCount,1);assert.equal(result.unknownPaidCount,2);assert.equal(result.unknownBalanceCount,2);assert.equal(result.rows.find(row=>row.id==='b').paid,null);assert.equal(result.rows.find(row=>row.id==='c').balance,0);assert.equal(result.paidPercentage,null);
});
test('explicit zero overrides legacy confirmations without changing recorded bank cash',()=>{
 const r=root('r','a',100,{status:'Recebido'}),result=build(detail([proc('a',100,{financeReceipt:r})],[r]),[meta('a',{patientPaidAmount:0})]);
 assert.equal(result.paid,0);assert.equal(result.cashReceived,100);assert.equal(result.balance,100);
});
test('a credit on one treatment does not erase another treatment debt',()=>{
 const result=build(detail([proc('a',100),proc('b',100)]),[meta('a',{patientPaidAmount:150}),meta('b',{patientPaidAmount:0})]);assert.equal(result.paid,150);assert.equal(result.balance,100);
});
test('money is summed in cents and stale/foreign metadata and archived receipts are ignored',()=>{
 const r=root('r','a',0.1,{status:'Recebido'});r.archived=true;const entries=[meta('a',{patientPaidAmount:0.1}),{...meta('a',{patientPaidAmount:100}),version:0},{...meta('b',{patientPaidAmount:100}),person_id:'other'}];
 const result=build(detail([proc('a',0.1,{financeReceipt:r}),proc('b',0.2)]),entries);assert.equal(result.total,0.3);assert.equal(result.paid,0.1);assert.equal(result.cashReceived,0);assert.equal(result.unknownPaidCount,1);
});
test('confirmed installment residual cents can be read from exact plan confirmations',()=>{
 const r=root('r','a',100,{receiptPlan:{mode:'monthly',installments:3,confirmations:{1:'2026-10-31',3:'2026-11-01'}}});const result=build(detail([proc('a',100,{financeReceipt:r})],[r]));assert.equal(result.cashReceived,66.67);assert.equal(result.balance,33.33);
});
test('bank cash uses net credits while the patient payment uses gross amounts',()=>{
 const r=root('r','a',400,{net:390,status:'Recebido'}),result=build(detail([proc('a',400,{financeReceipt:r})],[r]));assert.equal(result.paid,400);assert.equal(result.cashReceived,390);assert.equal(result.balance,0);
 const credit=root('card','a',100,{net:97,receiptPlan:{mode:'monthly',installments:3,confirmations:{1:'2026-10-31'}}});const settled=build(detail([proc('a',100,{financeReceipt:credit})],[credit]));assert.equal(settled.paid,33.34);assert.equal(settled.cashReceived,32.34);
});
test('unknown historical net value is not replaced by the gross amount',()=>{
 const r=root('r','a',400,{net:null,status:'Recebido'}),result=build(detail([proc('a',400,{financeReceipt:r})],[r]));assert.equal(result.paid,400);assert.equal(result.rows[0].cashReceived,null);assert.equal(result.unknownCashCount,1);
});
test('a settlement is counted once by its root and installment number even when aliases differ',()=>{
 const r=root('r','a',100,{receiptPlan:{mode:'monthly',installments:2,confirmations:{1:'2026-10-31'}}});
 const pending={id:'pending-alias',rootId:'r',number:1,gross:50,net:45,receivedOn:null},paid={...pending,id:'canonical',receivedOn:'2026-10-31'},alias={...paid,id:'different-alias'};
 const result=build(detail([proc('a',100,{financeReceipt:r})],[r],[pending,paid,alias]));assert.equal(result.paid,50);assert.equal(result.cashReceived,45);assert.equal(result.balance,50);
 const replay=build(detail([proc('a',100,{financeReceipt:{...r,data:{...r.data,receiptPlan:{...r.data.receiptPlan,confirmations:{1:'2026-10-31','01':'2026-10-31'}}}}})]));assert.equal(replay.paid,50);
});
test('legacy net precision reconciles with Financeiro and is rounded only for display',()=>{
 const roots=['a','b','c'].map(id=>root('r-'+id,id,500,{status:'Recebido',net:479.2675,date:'2026-10-31',sale:500})),procedures=roots.map((r,index)=>proc(['a','b','c'][index],500,{financeReceipt:r}));
 const finance=patientFinancialState(buildFinanceState(roots,{}, {today:'2026-10-31',year:2026,month:10}),'p'),summary=build({...detail(procedures,roots),financial:finance});assert.equal(summary.cashReceived,finance.summary.netReceived);assert.equal(summary.cashReceived,1437.8025);assert.equal(summary.rows[0].cashReceived,479.2675);assert.equal(summary.paid,1500);
 const tiny=[root('t1','a',0.01,{status:'Recebido',net:0.004}),root('t2','b',0.01,{status:'Recebido',net:0.004})];assert.equal(build(detail([proc('a',0.01,{financeReceipt:tiny[0]}),proc('b',0.01,{financeReceipt:tiny[1]})],tiny)).cashReceived,0.008);
});

test('registered net is visible before settlement without converting a pending credit into cash',()=>{
 const r=root('pending','a',1000,{net:970,paymentMethod:'Cartão de crédito',receiptPlan:{mode:'monthly',installments:5,confirmations:{}}}),result=build(detail([proc('a',1000,{financeReceipt:r})],[r]));assert.equal(result.registeredNet,970);assert.equal(result.rows[0].registeredNet,970);assert.equal(result.cashReceived,0);assert.equal(result.unknownRegisteredNetCount,0);assert.equal(result.paid,0);
});
test('registered net sums canonical payment roots once, keeps precision and never infers a net for a debt ledger',()=>{
 const a=root('a1','a',100,{net:95,status:'Recebido'}),b=root('b1','b',100,{net:94.2675,status:'Recebido'}),summary=build(detail([proc('a',100,{financeReceipt:a}),proc('b',100,{financeReceipt:b})],[a,a,b,b]));assert.equal(summary.registeredNet,189.2675);assert.equal(summary.rows.find(row=>row.id==='b').registeredNet,94.2675);
 const ledger={id:'debt',kind:'installment',data:{personId:'p',total:1000,downPayment:0,installments:10,paidCount:1}},unknown=build({...detail([]),financial:{installments:[ledger]}});assert.equal(unknown.rows[0].registeredNet,null);assert.equal(unknown.unknownRegisteredNetCount,1);assert.equal(unknown.cashReceived,0);assert.equal(unknown.total,1000);
});
test('a newer or archived financial root controls the displayed net, with missing values kept unknown',()=>{
 const stale={...root('r','a',100,{net:98}),version:1},current={...root('r','a',100,{net:95}),version:2},p=proc('a',100,{financeReceipt:stale});assert.equal(build(detail([p],[stale]),[],{revenue:[current]}).registeredNet,95);
 const archived={...current,version:3,archived:true},result=build(detail([p],[stale]),[],{revenue:[],archivedItems:[archived]});assert.equal(result.rows[0].registeredNet,null);assert.equal(result.unknownRegisteredNetCount,1);
 const missing=root('missing','a',100,{net:null,status:'Recebido'}),unknown=build(detail([proc('a',100,{financeReceipt:missing})],[missing]));assert.equal(unknown.rows[0].registeredNet,null);assert.equal(unknown.unknownRegisteredNetCount,1);
});

const agreement=(extra={})=>({id:'contract',person_id:'p',kind:'contract',version:1,data:{title:'Serviço contratado',procedureKey:'botox',contractedOn:'2026-10-31',amount:450,status:'active',chartData:{name:'Serviço contratado'},...extra}});
test('a sold service and its later clinical delivery are one450 obligation with the same300 payment and150 debt',()=>{
 const data=recordFinancePayment({personId:'p',chartContractId:'contract',patient:'Paciente',description:'Serviço contratado',saleDate:'2026-10-31',total:450,downPayment:0,installments:1,paidCount:0,firstDueOn:'2026-10-31'}, {amount:300,paidOn:'2026-10-31',paymentId:'paid',receiptId:'sale'},'2026-10-31'),ledger={id:'ledger',kind:'installment',version:1,data},sale={id:'sale',kind:'revenue',version:1,data:{personId:'p',chartContractId:'contract',chartContractInstallmentId:'ledger',gross:300,net:300,sale:450,paymentMethod:'Pix',receiptPlan:{mode:'immediate',installments:1,confirmations:{1:'2026-10-31'}}}},before=build(detail([], [sale]),[agreement()],{installments:[ledger],revenue:[sale]});
 assert.equal(before.count,1);assert.equal(before.contractCount,1);assert.equal(before.procedureCount,0);assert.equal(before.total,450);assert.equal(before.paid,300);assert.equal(before.balance,150);assert.equal(before.cashReceived,300);
 const after=build(detail([proc('clinical',450)],[sale]),[agreement({status:'performed',procedureId:'clinical',performedOn:'2026-10-31'}),meta('clinical',{contractId:'contract',contractAmount:450})],{installments:[ledger],revenue:[sale]});assert.equal(after.count,1);assert.equal(after.procedureCount,1);assert.equal(after.total,450);assert.equal(after.paid,300);assert.equal(after.balance,150);assert.equal(after.cashReceived,300);assert.equal(after.rows[0].procedureId,'clinical');assert.deepEqual(after.rows[0].installmentIds,['ledger']);
});
test('card authorization pays the contract in full while its future bank settlement stays zero',()=>{
 const card={id:'card',kind:'revenue',version:1,data:{personId:'p',chartContractId:'contract',sale:450,gross:450,net:430,paymentMethod:'Opção do banco',paymentSnapshot:{type:'credit'},receiptPlan:{mode:'monthly',installments:3,confirmations:{}}}},result=build(detail([],[card]),[agreement()]);assert.equal(result.count,1);assert.equal(result.total,450);assert.equal(result.paid,450);assert.equal(result.balance,0);assert.equal(result.cashReceived,0);assert.equal(result.registeredNet,430);assert.equal(result.rows[0].paymentSource,'contract');
});
test('a pending contract records its debt and does not invent future net or paid cash',()=>{
 const sale={id:'sale',kind:'revenue',version:1,data:{personId:'p',chartContractId:'contract',sale:450,gross:0,net:0,paymentMethod:'Outro',receiptPlan:{mode:'immediate',installments:1,confirmations:{}}}},ledger={id:'ledger',kind:'installment',version:1,data:{personId:'p',chartContractId:'contract',total:450,downPayment:0,installments:1,paidCount:0,firstDueOn:'2026-10-31'}},result=build(detail([],[sale]),[agreement()],{installments:[ledger]});assert.equal(result.count,1);assert.equal(result.total,450);assert.equal(result.paid,0);assert.equal(result.balance,450);assert.equal(result.cashReceived,0);assert.equal(result.rows[0].registeredNet,null);assert.equal(result.unknownRegisteredNetCount,1);
});
test('replanning preserves the actual partial history and linked receipts are counted once',()=>{
 const old={personId:'p',chartContractId:'contract',patient:'Paciente',description:'Serviço contratado',saleDate:'2026-10-31',total:450,downPayment:0,installments:1,paidCount:0,firstDueOn:'2026-10-31'},paid=recordFinancePayment(old,{amount:300,paidOn:'2026-10-31',paymentId:'paid',receiptId:'payment'},'2026-10-31'),data=replanFinanceInstallment(paid,{installments:2,firstDueOn:'2026-11-30',schedule:'monthly'},'2026-10-31'),ledger={id:'ledger',kind:'installment',version:2,data},payment={id:'payment',kind:'revenue',version:1,data:{personId:'p',chartContractId:'contract',installmentId:'ledger',sale:0,gross:300,net:290,paymentMethod:'Pix',receiptPlan:{mode:'immediate',installments:1,confirmations:{1:'2026-10-31'}}}},result=build(detail([],[payment,payment]),[agreement()],{installments:[ledger,ledger],revenue:[payment]});assert.equal(result.total,450);assert.equal(result.paid,300);assert.equal(result.balance,150);assert.equal(result.cashReceived,290);assert.equal(result.registeredNet,290);assert.equal(result.count,1);
});
test('reversed collections stop paying the debt and no longer contribute cash or registered net',()=>{
 const original={personId:'p',chartContractId:'contract',patient:'Paciente',description:'Serviço contratado',saleDate:'2026-10-31',total:450,downPayment:0,installments:1,paidCount:0,firstDueOn:'2026-10-31'},data=recordFinancePayment(original,{amount:300,paidOn:'2026-10-31',paymentId:'pay',receiptId:'sale'},'2026-10-31');data.collectionPlan.payments[0].reversedOn='2026-11-07';const ledger={id:'ledger',kind:'installment',version:2,data},sale={id:'sale',kind:'revenue',version:2,data:{personId:'p',chartContractId:'contract',gross:300,net:290,sale:450,paymentMethod:'Cartão de crédito',paymentReversal:{reason:'Correção'},receiptPlan:{mode:'monthly',installments:3,confirmations:{1:'2026-10-31'}}}},result=build(detail([],[sale]),[agreement()],{installments:[ledger],revenue:[sale]});assert.equal(result.total,450);assert.equal(result.paid,0);assert.equal(result.balance,450);assert.equal(result.cashReceived,0);assert.equal(result.rows[0].registeredNet,null);
});


test('a reversed payment clears its old declared patient-paid amount while keeping the clinical sale',()=>{
 const reversed={...root('r','a',300,{net:290,status:'Recebido',sale:450,paymentReversal:{id:'correction',on:'2026-11-07',reason:'Valor lançado por engano'}}),version:2,computed:{gross:0,net:0},gross:0,net:0},result=build(detail([proc('a',450,{financeReceipt:reversed})],[reversed]),[meta('a',{patientPaidAmount:300})]);
 assert.equal(result.total,450);assert.equal(result.paid,0);assert.equal(result.balance,450);assert.equal(result.cashReceived,0);assert.equal(result.rows[0].registeredNet,null);assert.equal(result.procedureCount,1);
});

test('reversal subtracts only the exact original receipt once and retains other historical declared payments',()=>{
 const stale={...root('r','a',300,{status:'Recebido'}),version:1},reversed={...root('r','a',300,{status:'Recebido',paymentReversal:{id:'correction'}}),version:2,archived:true},foreign=root('foreign','a',100,{personId:'other',paymentReversal:{id:'foreign-correction'}}),other=root('other','b',150,{paymentReversal:{id:'other-correction'}}),result=build(detail([proc('a',900,{financeReceipt:stale}),proc('b',200)],[reversed,reversed,foreign,other]),[meta('a',{patientPaidAmount:600}),meta('b',{patientPaidAmount:150})],{archivedItems:[reversed]});
 assert.equal(result.rows.find(row=>row.id==='a').paid,300);assert.equal(result.rows.find(row=>row.id==='a').balance,600);assert.equal(result.rows.find(row=>row.id==='b').paid,0);assert.equal(result.total,1100);assert.equal(result.paid,300);assert.equal(result.cashReceived,0);
});

test('a corrected ledger is authoritative and the receipt reversal is not subtracted twice',()=>{
 const base={personId:'p',chartProcedureId:'a',patient:'Paciente',description:'Procedimento',saleDate:'2026-10-31',total:450,downPayment:0,installments:1,paidCount:0,firstDueOn:'2026-10-31'},first=recordFinancePayment(base,{amount:300,paidOn:'2026-10-31',paymentId:'pay1',receiptId:'r1'},'2026-10-31'),second=recordFinancePayment(first,{amount:150,paidOn:'2026-11-01',paymentId:'pay2',receiptId:'r2'},'2026-11-01');second.collectionPlan.payments[0].reversedOn='2026-11-07';
 const ledger={id:'debt',kind:'installment',data:second},reversed=root('r1','a',300,{installmentId:'debt',status:'Recebido',paymentReversal:{id:'correction'}}),active=root('r2','a',150,{installmentId:'debt',status:'Recebido'}),result=build(detail([proc('a',450)],[reversed,active]),[meta('a',{patientPaidAmount:450})],{installments:[ledger]});
 assert.equal(result.count,1);assert.equal(result.paid,150);assert.equal(result.balance,300);assert.equal(result.cashReceived,150);assert.equal(result.rows[0].paymentSource,'installment');
});

test('an indirect receipt link still joins its ledger to the procedure after the receipt is reversed',()=>{
 const ledger={id:'debt',kind:'installment',data:{personId:'p',initialReceiptId:'r',total:450,downPayment:0,installments:1,paidCount:0,collectionPlan:{version:1,baselineReceived:0,payments:[{id:'pay',amount:300,reversedOn:'2026-11-07'}]}}},reversed=root('r','a',300,{paymentReversal:{id:'correction'}}),result=build(detail([proc('a',450)],[reversed]),[meta('a',{patientPaidAmount:300})],{installments:[ledger]});
 assert.equal(result.count,1);assert.equal(result.paid,0);assert.equal(result.balance,450);assert.deepEqual(result.rows[0].installmentIds,['debt']);
});


test('standalone debt uses the current protocol title while retaining its historical description',()=>{
 const original={id:'debt',kind:'installment',contextDisplay:{label:'Protocolo personalizado atualizado'},data:{personId:'p',description:'Full face antigo',contextSnapshot:{label:'Protocolo personalizado'},contextLabel:'Oferta vinculada',total:450,downPayment:0,installments:1,paidCount:0}},read=row=>build({...detail([]),financial:{installments:[row]}}).rows[0].name;
 assert.equal(read(original),'Protocolo personalizado atualizado');assert.equal(read({...original,contextDisplay:null}),'Protocolo personalizado');assert.equal(read({...original,contextDisplay:null,data:{...original.data,contextSnapshot:null}}),'Oferta vinculada');assert.equal(original.data.description,'Full face antigo');
});

test('reversing a fully paid contract without a ledger reopens its known debt instead of making the balance unknown',()=>{
 const agreement={id:'contract',person_id:'p',kind:'contract',version:1,data:{title:'Contratação',amount:450,contractedOn:'2026-10-31',status:'active',chartData:{}}},sale={id:'contract',kind:'revenue',version:2,data:{personId:'p',chartContractId:'contract',sale:450,gross:450,net:435,paymentMethod:'Cartão de crédito',receiptPlan:{mode:'monthly',installments:3,confirmations:{}},paymentReversal:{id:'correction',reason:'Autorização registrada por engano'}}},result=build(detail([],[sale]),[agreement]);
 assert.equal(result.rows[0].paid,0);assert.equal(result.rows[0].balance,450);assert.equal(result.balance,450);assert.equal(result.unknownPaidCount,0);assert.equal(result.unknownBalanceCount,0);assert.equal(result.cashReceived,0);
 const missing=build(detail([]),[agreement]);assert.equal(missing.rows[0].paid,null);assert.equal(missing.rows[0].balance,null);
});

test('a configured non-credit method cannot authorize a contract merely because its display name contains crédito',()=>{
 const agreement={id:'contract',person_id:'p',kind:'contract',version:1,data:{title:'Contratação',amount:450,contractedOn:'2026-10-31',status:'active',chartData:{}}},receipt={id:'contract',kind:'revenue',version:1,data:{personId:'p',chartContractId:'contract',sale:450,gross:450,net:450,paymentMethod:'Pix da conta crédito',paymentSnapshot:{type:'pix'},receiptPlan:{mode:'immediate',installments:1,confirmations:{}}}},pending=build(detail([],[receipt]),[agreement]);
 assert.equal(pending.paid,0);assert.equal(pending.balance,450);assert.equal(pending.cashReceived,0);
 const confirmed=build(detail([],[{...receipt,data:{...receipt.data,receiptPlan:{...receipt.data.receiptPlan,confirmations:{1:'2026-10-31'}}}}]),[agreement]);assert.equal(confirmed.paid,450);assert.equal(confirmed.balance,0);assert.equal(confirmed.cashReceived,450);
});

test('approved card purchase linked only by cardSettlementLedgerId pays the contract and registers the operator net (regressão Ingrid)',()=>{
 // Fictício: contrato 2640, compra aprovada no cartão 2640, líquido
 // 2533,34 da operadora, sem calendar e sem chartContractId na
 // receita — o vínculo é cardSettlementLedgerId para o parcelamento
 // do contrato. Paciente pagou 2640, saldo 0, operadora deve
 // 2533,34 e o caixa continua 0 até o repasse confirmar.
 for(const mode of ['monthly','advance']){
  const agreement={id:'contract',person_id:'p',kind:'contract',version:1,data:{title:'Clube fictício',amount:2640,contractedOn:'2026-12-03',status:'active',chartData:{}}};
  const ledger={id:'ledger',kind:'installment',version:1,data:{personId:'p',chartContractId:'contract',cardSettlementRootId:'card',total:2640,downPayment:0,installments:12,paidCount:0,firstDueOn:'2027-01-03'}};
  const card={id:'card',kind:'revenue',version:1,data:{personId:'p',date:'2026-12-03',sale:0,gross:2640,net:2533.34,status:'A receber',paymentMethod:'Cartão de crédito',cardSettlementLedgerId:'ledger',receiptPlan:{version:1,mode,installments:12,confirmations:{}}}};
  const result=build(detail([],[card]),[agreement],{installments:[ledger],revenue:[card]});
  assert.equal(result.total,2640,mode);
  assert.equal(result.paid,2640,mode);
  assert.equal(result.balance,0,mode);
  assert.equal(result.registeredNet,2533.34,mode);
  assert.equal(result.cashReceived,0,mode);
 }
 // O mesmo vínculo pelo parcelamento do protocolo também autoriza.
 const agreement={id:'contract',person_id:'p',kind:'contract',version:1,data:{title:'Clube fictício',amount:2640,contractedOn:'2026-12-03',status:'active',chartData:{}}};
 const ledger={id:'ledger',kind:'installment',version:1,data:{personId:'p',chartContractId:'contract',total:2640,downPayment:0,installments:12,paidCount:0,firstDueOn:'2027-01-03'}};
 const card={id:'card',kind:'revenue',version:1,data:{personId:'p',date:'2026-12-03',sale:0,gross:2640,net:2533.34,status:'A receber',paymentMethod:'Cartão de crédito',chartProtocolInstallmentId:'ledger',receiptPlan:{version:1,mode:'advance',installments:12,confirmations:{}}}};
 const result=build(detail([],[card]),[agreement],{installments:[ledger],revenue:[card]});
 assert.equal(result.paid,2640);
 assert.equal(result.balance,0);
 assert.equal(result.registeredNet,2533.34);
});

test('forecast, duplicate and zero-gross card roots never authorize the contract (regressão Ingrid)',()=>{
 const agreement={id:'contract',person_id:'p',kind:'contract',version:1,data:{title:'Clube fictício',amount:2640,contractedOn:'2026-12-03',status:'active',chartData:{}}};
 const ledger={id:'ledger',kind:'installment',version:1,data:{personId:'p',chartContractId:'contract',total:2640,downPayment:0,installments:12,paidCount:0,firstDueOn:'2027-01-03'}};
 const base={personId:'p',chartContractId:'contract',date:'2026-12-03',sale:2640,gross:2640,net:2533.34,status:'A receber',paymentMethod:'Cartão de crédito',receiptPlan:{version:1,mode:'monthly',installments:12,confirmations:{}}};
 // Forecast é previsão transferida ao parcelamento: não é compra
 // aprovada, a paciente continua devendo os 2640.
 const forecast={id:'forecast',kind:'revenue',version:1,data:{...base,receiptForecastLedgerId:'ledger'}};
 const forecastResult=build(detail([],[forecast]),[agreement],{installments:[ledger],revenue:[forecast]});
 assert.equal(forecastResult.paid,0);
 assert.equal(forecastResult.balance,2640);
 const duplicate={id:'duplicate',kind:'revenue',version:1,data:{...base,duplicateOf:'outra-receita'}};
 const duplicateResult=build(detail([],[duplicate]),[agreement],{installments:[ledger],revenue:[duplicate]});
 assert.equal(duplicateResult.paid,0);
 assert.equal(duplicateResult.balance,2640);
 // Placeholder de contratação (bruto zero) também não autoriza.
 const placeholder={id:'placeholder',kind:'revenue',version:1,data:{...base,gross:0,net:0}};
 const placeholderResult=build(detail([],[placeholder]),[agreement],{installments:[ledger],revenue:[placeholder]});
 assert.equal(placeholderResult.paid,0);
 assert.equal(placeholderResult.balance,2640);
});
