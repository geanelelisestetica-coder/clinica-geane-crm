import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {buildContractControl,validateContractControl,validateContractSession} from '../lib/contract-control.js';
import {recordFinancePayment} from '../lib/finance-engine.js';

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
 const body={personId:randomUUID(),requestId:randomUUID(),mode:'record',targetType:'ledger',targetId:randomUUID(),targetVersion:1,controlVersion:0,itemId:'filler',procedureKey:'filler',performedOn:'2026-08-24',notes:'Preenchimento com12mL.',volumeMl:12};
 const session=validateContractSession(body,{today});assert.equal(session.volumeMl,12);assert.equal(session.performedOn,'2026-08-24');
 assert.throws(()=>validateContractSession({...body,performedOn:'2026-12-01'},{today}),/data real/);
 assert.throws(()=>validateContractSession({...body,notes:''},{today}),/descrição/);
 for(const volumeMl of [-1,0,Infinity,'12'])assert.throws(()=>validateContractSession({...body,volumeMl},{today}),/volume/);
 assert.throws(()=>validateContractSession({...body,receiptData:{}},{today}),/venda ou recebimento/);
 assert.equal(validateContractSession({...body,mode:'link',procedureId:randomUUID()},{today}).mode,'link');
});

test('a performed visit linked both to its contract and its appointment counts only once',()=>{
 const ledgerId=randomUUID(),procedureId=randomUUID(),itemId='cleaning',plan={id:randomUUID(),kind:'planning',data:{mode:'contract-control',targetType:'ledger',targetId:ledgerId,items:[{id:itemId,name:'Limpeza',quantity:3}],release:'immediate',historyReviewed:true}};
 const link={id:randomUUID(),kind:'planning',data:{mode:'contract-use',targetType:'ledger',targetId:ledgerId,itemId,procedureId,quantity:1}};
 const appointment={id:randomUUID(),kind:'appointment',data:{status:'completed',scheduledOn:'2026-09-15',procedureId,contractSession:{targetType:'ledger',targetId:ledgerId,itemId}}};
 const result=buildContractControl({entries:[plan,link,appointment],installments:[{id:ledgerId,kind:'installment',data:{total:300,downPayment:0,paidCount:0,installments:3,firstDueOn:'2026-09-01'}}],procedures:[{id:procedureId,status:'active',procedure_key:'cleansing',performed_on:'2026-09-15'}],today});
 assert.equal(result.contracts[0].used,1);assert.equal(result.contracts[0].items[0].used,1);assert.equal(result.unlinkedVisits.length,0);
});

