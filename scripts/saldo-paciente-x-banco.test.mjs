import assert from 'node:assert/strict';
import {patientFinancialState} from '../lib/integration.js';

// Geane 30/12/2026: paciente quitou no cartão, só falta o banco repassar.
// Isso não é saldo em aberto da paciente. Pix/dinheiro/boleto não pago é.
const personId='p1';
const state={
 revenue:[
  {id:'r1',data:{personId,paymentMethod:'Cartão de crédito',receiptPlan:{mode:'monthly'}},sale:9324.93,gross:10000,net:9324.93},
  {id:'r2',data:{personId,paymentMethod:'Pix',receiptPlan:{mode:'immediate'}},sale:500,gross:500,net:500},
  {id:'r3',data:{personId,paymentMethod:'Boleto',receiptPlan:{mode:'immediate'}},sale:300,gross:300,net:300},
  {id:'r4',data:{personId,paymentMethod:'Cartão recorrente',receiptPlan:{mode:'recurring'}},sale:210,gross:210,net:200},
  {id:'r5',data:{personId,paymentMethod:'Cartão recorrente',receiptPlan:{mode:'recurring'}},sale:210,gross:210,net:200},
  {id:'r6',data:{personId,paymentMethod:'Dinheiro',status:'A receber'},sale:150,gross:150,net:150},
 ],
 receipts:[
  {rootId:'r1',number:1,net:9324.93,receivedOn:null,mode:'monthly',paymentMethod:'Cartão de crédito'},
  {rootId:'r2',number:1,net:500,receivedOn:null,mode:'immediate',paymentMethod:'Pix'},
  {rootId:'r3',number:1,net:300,receivedOn:null,mode:'immediate',paymentMethod:'Boleto'},
  {rootId:'r4',number:1,net:200,receivedOn:null,mode:'recurring',chargeStatus:'approved',paymentMethod:'Cartão recorrente'},
  {rootId:'r5',number:1,net:200,receivedOn:null,mode:'recurring',chargeStatus:'pending',paymentMethod:'Cartão recorrente'},
 ],
 installments:[],archivedItems:[],today:'2026-12-30',
};
const summary=patientFinancialState(state,personId).summary;
assert.equal(summary.bankPending,9524.93,'cartão quitado + recorrente aprovado = aguardando banco');
assert.equal(summary.patientPending,1150,'pix + boleto + recorrente não aprovado + dinheiro legado = falta paciente');
assert.equal(summary.netPending,10674.93,'total pendente continua somando os dois');
console.log('saldo-paciente-x-banco ok');
