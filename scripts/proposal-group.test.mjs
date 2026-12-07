import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalGroup,validateProposal} from '../lib/proposals.js';
import {validateChartRequest} from '../lib/patient-chart.js';
import {prepareContractPayment} from '../lib/patient-chart-contract-payment.js';
const rows=[300,500,700].map((unitPrice,i)=>({id:randomUUID(),name:'Procedimento '+(i+1),procedureKey:'other',quantity:1,unitPrice,status:'pending'}));
const entry={id:randomUUID(),kind:'budget',version:1,data:validateProposal({mode:'proposal',title:'Orçamento teste',items:rows})};
const body={personId:randomUUID(),requestId:randomUUID(),id:entry.id,version:1,itemIds:[rows[0].id,rows[2].id]};
const date='2026-11-01';
test('selection totals only approved proposals and preserves the other item',()=>{
 const group=proposalGroup(entry,body.itemIds);
 assert.deepEqual(group.items.map(x=>x.id),body.itemIds);
 assert.equal(group.amount,1000);
 assert.equal(proposalGroup(entry,rows.map(x=>x.id)).amount,1500);
 assert.equal(entry.data.items[1].status,'pending');
 const discounted={...entry,data:validateProposal({...entry.data,discountType:'percent',discountValue:10})};
 assert.equal(proposalGroup(discounted,body.itemIds).amount,900);
});
test('rejects duplicate, unknown or already approved items',()=>{
 for(const ids of [[rows[0].id,rows[0].id],[rows[0].id,randomUUID()]])assert.throws(()=>proposalGroup(entry,ids));
 const changed={...entry,data:{...entry.data,items:entry.data.items.map((x,i)=>i?x:{...x,contractId:randomUUID()})}};
 assert.throws(()=>proposalGroup(changed,body.itemIds));
});
test('selected procedures share one R$400 receipt, leaving R$600 due',async()=>{
 const group=proposalGroup(entry,body.itemIds);
 const terms={type:'package',items:group.items,release:'immediate',paymentMethod:'Pix'};
 const data={title:'Procedimentos aprovados',procedureKey:'other',contractedOn:date,amount:group.amount,chartData:{},terms,status:'active'};
 assert.equal(validateChartRequest('patient-chart-proposal-group',{...body,data}).data.terms.items.length,2);
 const payment=await prepareContractPayment({body:{...body,data,receiptData:{date,paymentMethod:'Pix',gross:400,net:400,status:'Recebido',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{'1':date}}}},contractId:randomUUID(),personId:body.personId,patient:'Pessoa teste'});
 assert.equal(payment.receipt.data.sale,1000);assert.equal(payment.receipt.data.gross,400);assert.equal(payment.customerPaid,400);assert.equal(payment.balance,600);
 assert.equal(payment.additionalReceipts.length,0);
});
