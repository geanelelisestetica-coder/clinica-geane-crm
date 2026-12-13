import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {buildContractControl,validateContractControl,validateContractSession} from '../lib/contract-control.js';
import {recordFinancePayment,adjustFinanceInstallment} from '../lib/finance-engine.js';

const today='2026-11-10';
function ledger(club,total,{paidCount=0,downPayment=0,installments=12}={}){
 return {id:randomUUID(),kind:'installment',data:{contextSnapshot:{label:club==='botox'?'Clube do Botox':'Pele em Dia',clubKind:club},saleDate:'2026-01-15',firstDueOn:'2026-02-15',total,downPayment,installments,paidCount}};
}
test('two clubs keep separate entitlement counts and known prior usages reduce only their linked plan',()=>{
 const botox=ledger('botox',1740,{paidCount:10}),skin=ledger('skin',3240,{paidCount:1,downPayment:270,installments:11});
 const procedure={id:randomUUID(),status:'active',procedure_key:'botox',performed_on:'2026-09-16'};
 const evidence={id:randomUUID(),kind:'planning',version:1,data:{mode:'contract-use',targetType:'ledger',targetId:botox.id,procedureId:procedure.id,itemId:'primary',quantity:1}};
 const result=buildContractControl({installments:[botox,skin],procedures:[procedure],entries:[evidence],today});
 const [b,s]=result.contracts;
 assert.deepEqual([b.every,b.paidInstallments,b.unlocked,b.used,b.available,b.next],[6,10,1,1,0,2]);
 assert.deepEqual([s.every,s.paidInstallments,s.unlocked,s.used,s.available],[1,2,2,0,2]);
 assert.equal(s.historyReviewed,false);
 assert.equal(s.overdue,true);
 assert.equal(result.unlinkedVisits.length,0);
});

test('partial payments count only after closing a monthly entitlement',()=>{
 const plan=ledger('skin',3240);
 const after1=recordFinancePayment(plan.data,{amount:100,paidOn:'2026-09-20',paymentId:randomUUID(),receiptId:randomUUID()},today);
 const after2=recordFinancePayment(after1,{amount:170,paidOn:'2026-09-25',paymentId:randomUUID(),receiptId:randomUUID()},today);
 for(const [value,expected] of [[after1,0],[after2,1]]){
  const [row]=buildContractControl({installments:[{...plan,data:value}],today}).contracts;
  assert.equal(row.paidInstallments,expected);
  assert.equal(row.available,expected);
 }
});

test('undated historical uses stay attached to the chosen item and leave unknown quantities unset',()=>{
 const installment=ledger(null,1600,{installments:4,downPayment:400,paidCount:1});
 const history={id:randomUUID(),kind:'planning',version:1,data:{mode:'contract-history',targetType:'ledger',targetId:installment.id,itemId:'primary',quantity:5}};
 const [contract]=buildContractControl({installments:[installment],entries:[history],today}).contracts;
 assert.deepEqual([contract.count,contract.unlocked,contract.available,contract.used,contract.historyReviewed],[null,null,null,5,false]);
 assert.deepEqual(contract.uses,[{historical:true,on:null,quantity:5,itemId:'primary'}]);
 assert.equal(contract.items[0].historyId,history.id);
 assert.equal(contract.balance,900);
 const agreement={id:randomUUID(),kind:'contract',data:{title:'Capilar',amount:1600,chartData:{sessionCount:8}}};
 const linked={...installment,data:{...installment.data,chartContractId:agreement.id}};
 const [afterLink]=buildContractControl({installments:[linked],entries:[agreement,history],today}).contracts;
 assert.equal(afterLink.used,5);
 assert.equal(afterLink.items[0].historyTargetId,installment.id);
 const corrected={...history,version:2,data:{...history.data,quantity:0}};
 const [afterCorrection]=buildContractControl({installments:[installment],entries:[corrected],today}).contracts;
 assert.equal(afterCorrection.used,0);
 assert.equal(afterCorrection.items[0].historyVersion,2);
 assert.equal(validateContractControl(corrected.data).quantity,0);
 assert.throws(()=>validateContractControl({...history.data,quantity:-1}),/quantidade/);
});

test('fully approved card uses the customized quantity and tracks cash on its own dates',()=>{
 const id=randomUUID(),agreement={id,kind:'contract',data:{title:'Plano personalizado',amount:3240,contractedOn:'2026-08-10',chartData:{sessionCount:3}}};
 const receipt={id,kind:'revenue',data:{chartContractId:id,date:'2026-08-10',paymentMethod:'Crédito',gross:3240,net:3000,receiptPlan:{version:1,mode:'monthly',installments:12,confirmations:{}}}};
 const [contract]=buildContractControl({entries:[agreement],revenue:[receipt],today}).contracts;
 assert.equal(contract.unlocked,3);
 assert.equal(contract.balance,0);
 assert.equal(contract.cash,0);
 assert.equal(contract.receipts.length,12);
 assert.equal(contract.overdue,false);
 assert.equal(contract.purchaseOn,'2026-08-10');
 assert.equal(contract.startOn,null);
});

test('editing contract terms preserves blank historic dates and requires an explicit item quantity',()=>{
 const config={mode:'contract-control',targetType:'ledger',targetId:randomUUID(),items:[{id:'primary',name:'Capilar',quantity:8}],release:'full-payment',historyReviewed:false};
 const normalized=validateContractControl(config);
 assert.equal(normalized.startOn,null);
 assert.equal(normalized.endOn,null);
 assert.equal(normalized.items[0].quantity,8);
 assert.throws(()=>validateContractControl({...config,items:[{...config.items[0],quantity:null}]}),/quantidade/);
});


test('a dated session separates applied volume from its count and rejects future dates or money',()=>{
 const body={personId:randomUUID(),requestId:randomUUID(),mode:'record',targetType:'ledger',targetId:randomUUID(),targetVersion:1,controlVersion:0,itemId:'filler',procedureKey:'filler',performedOn:'2026-08-24',notes:'Preenchimento com12mL.',volumeMl:12,product:'Ácido hialurônico',lot:'LOTE-1',executor:'Dra. Geane Lelis',guidanceDelivered:'Folha de cuidados entregue.'};
 const session=validateContractSession(body,{today});assert.equal(session.volumeMl,12);assert.equal(session.performedOn,'2026-08-24');assert.equal(session.product,'Ácido hialurônico');assert.equal(session.lot,'LOTE-1');assert.equal(session.executor,'Dra. Geane Lelis');assert.equal(session.guidanceDelivered,'Folha de cuidados entregue.');assert.throws(()=>validateContractSession({...body,executor:'x'.repeat(241)},{today}),/executor/);
 assert.throws(()=>validateContractSession({...body,performedOn:'2026-12-01'},{today}),/data real/);
 assert.throws(()=>validateContractSession({...body,notes:''},{today}),/descrição/);
 for(const volumeMl of [-1,0,Infinity,'12'])assert.throws(()=>validateContractSession({...body,volumeMl},{today}),/volume/);
 assert.throws(()=>validateContractSession({...body,receiptData:{}},{today}),/venda ou recebimento/);
 assert.equal(validateContractSession({...body,mode:'link',procedureId:randomUUID()},{today}).mode,'link');
 // A confirmação do aviso de mensalidade em aberto chega ao servidor.
 assert.equal(validateContractSession({...body,confirmOpenInstallment:true},{today}).confirmOpenInstallment,true);
 assert.equal(validateContractSession({...body,confirmOpenInstallment:false},{today}).confirmOpenInstallment,undefined);
 assert.equal(validateContractSession({...body,mode:'link',procedureId:randomUUID(),confirmOpenInstallment:true},{today}).confirmOpenInstallment,true);
});

test('a performed visit linked both to its contract and its appointment counts only once',()=>{
 const ledgerId=randomUUID(),procedureId=randomUUID(),itemId='cleaning',plan={id:randomUUID(),kind:'planning',data:{mode:'contract-control',targetType:'ledger',targetId:ledgerId,items:[{id:itemId,name:'Limpeza',quantity:3}],release:'immediate',historyReviewed:true}};
 const link={id:randomUUID(),kind:'planning',data:{mode:'contract-use',targetType:'ledger',targetId:ledgerId,itemId,procedureId,quantity:1}};
 const appointment={id:randomUUID(),kind:'appointment',data:{status:'completed',scheduledOn:'2026-09-15',procedureId,contractSession:{targetType:'ledger',targetId:ledgerId,itemId}}};
 const result=buildContractControl({entries:[plan,link,appointment],installments:[{id:ledgerId,kind:'installment',data:{total:300,downPayment:0,paidCount:0,installments:3,firstDueOn:'2026-09-01'}}],procedures:[{id:procedureId,status:'active',procedure_key:'cleansing',performed_on:'2026-09-15'}],today});
 assert.equal(result.contracts[0].used,1);assert.equal(result.contracts[0].items[0].used,1);assert.equal(result.unlinkedVisits.length,0);
});


test('C4: cobrança recorrente recusada não conta como saldo em aberto nem deixa o contrato atrasado',()=>{
 const ledgerId=randomUUID();
 let data={saleDate:'2026-10-01',total:1000,downPayment:0,installments:10,paidCount:0,firstDueOn:'2026-10-01'};
 data=recordFinancePayment(data,{amount:450,paidOn:'2026-10-05',paymentId:randomUUID(),receiptId:randomUUID()},today);
 data=adjustFinanceInstallment(data,{...data,total:1000},today);
 const recurring=(secondStatus,secondOn)=>({id:randomUUID(),kind:'revenue',data:{installmentId:ledgerId,date:'2026-10-01',paymentMethod:'Cartão de crédito',gross:290,net:286,status:'A receber',receiptPlan:{version:1,mode:'recurring',installments:2,confirmations:{},calendar:[{chargeOn:'2026-11-01',chargeStatus:'declined',approvedOn:null,dueOn:null,expectedNet:143},{chargeOn:secondOn,chargeStatus:secondStatus,approvedOn:null,dueOn:null,expectedNet:143}]}}});
 const [row]=buildContractControl({installments:[{id:ledgerId,kind:'installment',version:3,data}],revenue:[recurring('scheduled','2026-12-01')],today}).contracts;
 assert.equal(row.balance,695);
 assert.equal(row.overdue,false);
 assert.equal(row.recurringCharges.length,1);
 assert.equal(row.recurringDeclinedCharges.length,1);
 assert.equal(row.recurringDeclinedCharges[0].gross,145);
 const [late]=buildContractControl({installments:[{id:ledgerId,kind:'installment',version:3,data}],revenue:[recurring('scheduled','2026-11-05')],today}).contracts;
 assert.equal(late.balance,695);
 assert.equal(late.overdue,true);
});

test('I2: intervalo de liberação do clube vem da tabela por plano, não do preço no código',()=>{
 const botox210=ledger('botox',2520,{paidCount:0});
 const [row]=buildContractControl({installments:[botox210],today}).contracts;
 assert.equal(row.every,4);
 const unknown=ledger('botox',1800,{paidCount:0});
 const [noPlan]=buildContractControl({installments:[unknown],today}).contracts;
 assert.equal(noPlan.every,null);
 assert.equal(noPlan.release,'unconfirmed');
});

test('I3: fração de centavo no recebido não rouba uma parcela paga na contagem',()=>{
 const ledgerId=randomUUID();
 const plan={version:1,baselineReceived:289.99,paidCountAtPlanStart:0,allocationStart:0,payments:[],entries:[{id:'last',dueOn:'2026-12-01',amount:0.01}],entitlementAmounts:[0.01],entitlementPaidBaseline:0,entitlementPaidCount:0};
 const data={contextSnapshot:{label:'Pele em Dia',clubKind:'skin'},saleDate:'2026-10-01',firstDueOn:'2026-11-01',total:290,downPayment:0,installments:1,paidCount:0,collectionPlan:plan};
 const recurring={id:randomUUID(),kind:'revenue',data:{installmentId:ledgerId,date:'2026-10-01',paymentMethod:'Cartão de crédito',gross:145,net:143,status:'A receber',receiptPlan:{version:1,mode:'recurring',installments:1,confirmations:{},calendar:[{chargeOn:'2026-11-01',chargeStatus:'scheduled',approvedOn:null,dueOn:null,expectedNet:143}]}}};
 const [row]=buildContractControl({installments:[{id:ledgerId,kind:'installment',version:3,data}],revenue:[recurring],today}).contracts;
 assert.equal(row.paidInstallments,2);
});

test('liberação de sessões segue a forma de pagamento (Geane, 2026-12-07)',()=>{
 const agreement=({release='full-payment',paymentMethod='Boleto',every=null}={})=>{const id=randomUUID();return {id,kind:'contract',version:1,data:{title:'Plano sintético',amount:1000,contractedOn:'2026-10-01',chartData:{sessionCount:3},terms:{type:'package',items:[{id:'primary',name:'Plano sintético',quantity:3}],release,...(every?{every}:{}),paymentMethod}}};};
 const card=(id,mode)=>({id:randomUUID(),kind:'revenue',data:{chartContractId:id,date:'2026-10-01',paymentMethod:'Cartão de crédito',gross:1000,net:970,receiptPlan:{version:1,mode,installments:3,confirmations:{}}}});
 const recurring=(id,charges)=>({id:randomUUID(),kind:'revenue',data:{chartContractId:id,date:'2026-10-01',paymentMethod:'Cartão de crédito',gross:1000,net:970,status:'A receber',receiptPlan:{version:1,mode:'recurring',installments:3,confirmations:charges.reduce((acc,charge,index)=>charge.deposit?{...acc,[index+1]:charge.deposit}:acc,{}),calendar:charges.map((charge,index)=>({chargeOn:['2026-10-01','2026-11-01','2026-12-01'][index],chargeStatus:charge.status,approvedOn:charge.status==='approved'?['2026-10-01','2026-11-01','2026-11-10'][index]:null,dueOn:null,expectedNet:323.33}))}}});
 const approved={status:'approved'},scheduled={status:'scheduled'};
 // Cartão parcelado sem antecipação libera na aprovação: garantia da operadora.
 const monthly=agreement({paymentMethod:'Cartão de crédito'});const [byMonthly]=buildContractControl({entries:[monthly],revenue:[card(monthly.id,'monthly')],today}).contracts;
 assert.deepEqual([byMonthly.unlocked,byMonthly.releaseForm,byMonthly.releaseHold,byMonthly.paid,byMonthly.balance],[3,'card-installments',null,1000,0]);
 // Cartão com antecipação mantém o comportamento atual (operadora paga à vista).
 const advance=agreement({paymentMethod:'Cartão de crédito'});const [byAdvance]=buildContractControl({entries:[advance],revenue:[card(advance.id,'advance')],today}).contracts;
 assert.deepEqual([byAdvance.unlocked,byAdvance.releaseForm,byAdvance.releaseHold],[3,'card-installments',null]);
 // Boleto sem pagamento trava aguardando confirmação.
 const boleto=agreement();const [byBoleto]=buildContractControl({entries:[boleto],today}).contracts;
 assert.deepEqual([byBoleto.unlocked,byBoleto.releaseForm,byBoleto.releaseHold,byBoleto.paid,byBoleto.balance],[0,'patient','awaiting-payment',0,1000]);
 // Pix recebido libera; Pix a receber trava.
 const pixPaid=agreement({paymentMethod:'Pix'});const [byPixPaid]=buildContractControl({entries:[pixPaid],revenue:[{id:randomUUID(),kind:'revenue',data:{chartContractId:pixPaid.id,date:'2026-10-01',paymentMethod:'Pix',gross:1000,net:1000,status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{1:'2026-10-01'}}}}],today}).contracts;
 assert.deepEqual([byPixPaid.unlocked,byPixPaid.releaseForm,byPixPaid.releaseHold],[3,'patient',null]);
 const pixPending=agreement({paymentMethod:'Pix'});const [byPixPending]=buildContractControl({entries:[pixPending],revenue:[{id:randomUUID(),kind:'revenue',data:{chartContractId:pixPending.id,date:'2026-10-01',paymentMethod:'Pix',gross:1000,net:1000,status:'A receber',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}}}],today}).contracts;
 assert.deepEqual([byPixPending.unlocked,byPixPending.releaseHold],[0,'awaiting-payment']);
 // Recorrência: a cobrança aprovada é o pagamento da paciente — libera a
 // sessão mesmo com o repasse da operadora ainda pendente. O repasse fica
 // em "a receber da operadora" e não trava a sessão; só a cobrança
 // recusada ou agendada (não aprovada) mantém a sessão travada.
 const recurringFull=agreement({paymentMethod:'Cartão recorrente'});const [byRecurringFull]=buildContractControl({entries:[recurringFull],revenue:[recurring(recurringFull.id,[approved,approved,approved])],today}).contracts;
 assert.deepEqual([byRecurringFull.unlocked,byRecurringFull.releaseForm,byRecurringFull.releaseHold,byRecurringFull.paid,byRecurringFull.balance],[3,'card-recurring',null,1000,0]);
 // Recorrência por parcelas: cada cobrança aprovada libera 1 sessão; a
 // confirmação do depósito só afeta o caixa, não a liberação.
 const recurringPlan=agreement({release:'installments',every:1,paymentMethod:'Cartão recorrente'});
 const [oneApproved]=buildContractControl({entries:[recurringPlan],revenue:[recurring(recurringPlan.id,[approved,scheduled,scheduled])],today}).contracts;
 assert.deepEqual([oneApproved.unlocked,oneApproved.paidInstallments,oneApproved.releaseHold],[1,1,null]);
 const [released]=buildContractControl({entries:[recurringPlan],revenue:[recurring(recurringPlan.id,[{...approved,deposit:'2026-11-02'},scheduled,scheduled])],today}).contracts;
 assert.deepEqual([released.unlocked,released.releaseHold,released.next],[1,null,1]);
 // Dinheiro mensal: nada pago trava; 1 parcela paga libera 1 sessão.
 const cashLedgerId=randomUUID(),cashPlan={id:randomUUID(),kind:'planning',data:{mode:'contract-control',targetType:'ledger',targetId:cashLedgerId,items:[{id:'primary',name:'Plano sintético',quantity:3}],release:'installments',every:1,historyReviewed:true}};
 const cashLedger={id:cashLedgerId,kind:'installment',data:{saleDate:'2026-10-01',firstDueOn:'2026-10-10',total:1000,downPayment:0,installments:3,paidCount:0,plannedPaymentMethod:'Dinheiro'}};
 const [cashLocked]=buildContractControl({entries:[cashPlan],installments:[cashLedger],today}).contracts;
 assert.deepEqual([cashLocked.unlocked,cashLocked.releaseForm,cashLocked.releaseHold],[0,'patient','awaiting-payment']);
 const cashPaid=recordFinancePayment(cashLedger.data,{amount:333.34,paidOn:'2026-10-10',paymentId:randomUUID(),receiptId:randomUUID()},today);
 const [cashReleased]=buildContractControl({entries:[cashPlan],installments:[{...cashLedger,data:cashPaid}],today}).contracts;
 assert.deepEqual([cashReleased.unlocked,cashReleased.releaseHold],[1,null]);
});

test('unlinking the botox-club plan stops its sessions from counting as uses of the annual ledger, and archiving the ledger removes its row',()=>{
 // Caso Marcia: as 2 sessões do Glow contavam também no contrato anual
 // (2/2, liberado 1) porque o plano estava vinculado ao parcelamento.
 const annual=ledger('botox',1680,{paidCount:4,downPayment:840,installments:4});
 const planId=randomUUID();
 const plan={id:planId,kind:'planning',version:1,data:{mode:'botox-club',plan:'4-month',startOn:'2026-11-10',paidBaseline:12,installmentId:annual.id,linkedPaidBaseline:4}};
 const appointments=[1,2].map(cycle=>({id:randomUUID(),kind:'appointment',data:{botoxClubId:planId,botoxClubCycle:cycle,scheduledOn:cycle===1?'2026-11-10':'2026-12-09',status:'completed'}}));
 const linked=buildContractControl({entries:[plan,...appointments],installments:[annual],today});
 assert.equal(linked.contracts.length,1);
 assert.equal(linked.contracts[0].used,2);
 const unlinked=buildContractControl({entries:[{...plan,data:{...plan.data,installmentId:null,linkedPaidBaseline:0}},...appointments],installments:[annual],today});
 assert.equal(unlinked.contracts[0].used,0);
 const archived=buildContractControl({entries:[{...plan,data:{...plan.data,installmentId:null,linkedPaidBaseline:0}},...appointments],installments:[{...annual,archived:true}],today});
 assert.equal(archived.contracts.length,0);
});

test('contratar com "Pagar depois" libera as sessões na hora (caso Gislene, 12/12/2026)',()=>{
 // Pacote capilar de 6 sessões, R$ 900, contratado com "Pagar depois":
 // nada pago, mas o crédito nasce na contratação e o pacote aparece no
 // Prontuário com as 6 sessões disponíveis para registrar.
 const id=randomUUID();
 const agreement={id,kind:'contract',data:{title:'Capilar',amount:900,contractedOn:'2026-12-12',chartData:{sessionCount:6},terms:{type:'package',items:[{id:'primary',name:'Capilar',quantity:6}],release:'immediate',paymentMethod:'Pagar depois'}}};
 const ledger={id:randomUUID(),kind:'installment',data:{chartContractId:id,plannedPaymentMethod:'Pagar depois',saleDate:'2026-12-12',firstDueOn:'2026-12-21',total:900,downPayment:0,installments:1,paidCount:0}};
 const [contract]=buildContractControl({entries:[agreement],installments:[ledger],today}).contracts;
 assert.deepEqual([contract.count,contract.unlocked,contract.available],[6,6,6]);
 assert.equal(contract.balance,900);
 assert.equal(contract.releaseHold,null);
});

test('sem os termos da contratação o pacote fica com 0 sessões disponíveis',()=>{
 // Regressão do bug da Gislene: o contrato existia e estava ativo, mas
 // sem terms o release caía em "após quitação integral" e o Prontuário
 // mostrava "Nenhum protocolo ou contratação com saldo".
 const id=randomUUID();
 const agreement={id,kind:'contract',data:{title:'Capilar',amount:900,contractedOn:'2026-12-12',chartData:{sessionCount:6}}};
 const ledger={id:randomUUID(),kind:'installment',data:{chartContractId:id,plannedPaymentMethod:'Pagar depois',saleDate:'2026-12-12',firstDueOn:'2026-12-21',total:900,downPayment:0,installments:1,paidCount:0}};
 const [contract]=buildContractControl({entries:[agreement],installments:[ledger],today}).contracts;
 assert.deepEqual([contract.count,contract.unlocked,contract.available],[6,0,0]);
 assert.equal(contract.releaseHold,'awaiting-payment');
});
