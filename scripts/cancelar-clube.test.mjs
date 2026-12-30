import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateFinanceInstallment,cancelFinanceClubInstallment,recordFinancePayment} from '../lib/finance-engine.js';
import {patientClubMemberships} from '../lib/relationship-engine.js';

// Caso Jessiane (fictício, números do relato de 30/12/2026): Clube do
// Botox 2 aplicações, 12x de R$ 145, devolução de R$ 580 já registrada,
// clube ainda ativo com saldo e parcelas futuras em aberto.
const ledger=()=>({personId:'p1',description:'Clube do Botox — 2 aplicações',total:1740,downPayment:0,installments:12,paidCount:2,firstDueOn:'2027-01-10',saleDate:'2026-11-10',context:{type:'club',id:'club-botox-2x'},refunds:[{amount:580,method:'Pix',on:'2026-12-30',reason:'Paciente gestante, cancelou o clube.'}]});

test('cancelar clube encerra, cancela futuras e mantém devolução/histórico',()=>{
 const cancelled=cancelFinanceClubInstallment(ledger(),{reason:'Paciente gestante, cancelou o clube.'},'2026-12-30');
 const progress=calculateFinanceInstallment(cancelled,'2026-12-30');
 assert.equal(progress.status,'cancelled');
 assert.equal(progress.statusLabel,'Clube cancelado');
 assert.equal(progress.balance,0);
 assert.deepEqual(progress.remainingSchedule,[]);
 assert.equal(progress.nextDueOn,null);
 assert.equal(cancelled.clubCancellation.originalBalance,1450);
 assert.equal(cancelled.clubCancellation.cancelledInstallments.length,10);
 assert.equal(cancelled.clubCancellation.refundedTotal,580);
 assert.equal(cancelled.refunds.length,1);
 assert.equal(cancelled.refunds[0].amount,580);
 assert.equal(cancelled.total,1740);
 assert.throws(()=>cancelFinanceClubInstallment(cancelled,{reason:'de novo'},'2026-12-30'),/já foi cancelado/);
 assert.throws(()=>recordFinancePayment(cancelled,{amount:145,paidOn:'2026-12-30',paymentId:'x',receiptId:'y',method:'Pix'},'2026-12-30'),/saldo em aberto/);
});

test('clube cancelado sai das memberships (Planos de Recorrência)',()=>{
 const contract={id:'c1',kind:'contract',data:{title:'Clube do Botox — 2 aplicações',status:'cancelled',contractedOn:'2026-11-10',amount:1740,terms:{installments:12,items:[{name:'Clube do Botox',quantity:2}]},chartData:{protocol:{type:'annual-club',clubKind:'botox',startOn:'2026-11-10',endOn:'2027-11-10'}}}};
 assert.deepEqual(patientClubMemberships({},[contract],[],'2026-12-30'),[]);
});

test('botão Cancelar clube na ficha e em Planos, confirmação simples, distrato opcional',()=>{
 const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
 const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
 const repo=readFileSync(new URL('../lib/finance-repository.js',import.meta.url),'utf8');
 for(const src of [chart,rel]){
  assert.ok(src.includes('Cancelar clube'));
  assert.ok(src.includes('Confirmar cancelamento do clube'));
  assert.ok(src.includes('finance-club-cancel'));
  assert.ok(src.includes('distrato'));
  assert.ok(src.includes('Parcelas futuras canceladas'));
 }
 assert.ok(repo.includes("action==='finance-club-cancel'"));
 assert.ok(repo.includes('apply_patient_chart'));
});
