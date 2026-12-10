import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validateChartData} from '../lib/patient-chart.js';
import {validateBotoxClub,botoxLinkedPaid,botoxClubSummary,validateBotoxClubReferences,clubRenewal} from '../lib/botox-club.js';
import {recordFinancePayment,replanFinanceInstallment} from '../lib/finance-engine.js';
const personId=randomUUID(),clubId=randomUUID(),installmentId=randomUUID();
const plan=(paid=0,period='4-month')=>validateBotoxClub({mode:'botox-club',plan:period,startOn:'2026-01-31',paidBaseline:paid,linkedPaidBaseline:0});
const row=data=>({id:clubId,person_id:personId,kind:'planning',version:1,data});
test('four-month and six-month plans grant one visit per four or six paid installments',()=>{
 for(const [period,threshold,visits]of [['4-month',4,3],['6-month',6,2]])for(let paid=0;paid<=12;paid++){
  const s=botoxClubSummary([row(plan(paid,period))]);assert.equal(s.unlocked,Math.floor(paid/threshold));assert.equal(s.cycles.length,visits);assert.equal(s.available,s.unlocked);
 }
 assert.equal(plan().endOn,'2027-01-31');for(const patch of [{plan:'monthly'},{paidBaseline:-1},{paidBaseline:13},{paidBaseline:4.5},{startOn:'2026-02-30'},{installmentId:'bad'}])assert.throws(()=>validateBotoxClub({...plan(),...patch}));
});
test('historical paid counts are enrollment metadata and future linked payments add only their new delta',()=>{
 const ledger={id:installmentId,kind:'installment',data:{personId,paidCount:3,installmentNumberOffset:1}},data={...plan(4),installmentId,linkedPaidBaseline:4};
 assert.equal(botoxLinkedPaid(ledger),4);assert.equal(botoxClubSummary([row(data)],[ledger]).paidCount,4);
 const progressed={...ledger,data:{...ledger.data,paidCount:7}};assert.equal(botoxClubSummary([row(data)],[progressed]).paidCount,8);
 const edit={...data,paidBaseline:8,linkedPaidBaseline:8};assert.equal(botoxClubSummary([row(edit)],[progressed]).paidCount,8);
 assert.equal(botoxClubSummary([row(data)],[]).available,0);assert.equal(botoxClubSummary([row(data)],[{...ledger,archived:true}]).available,0);
 assert(!Object.hasOwn(data,'receiptData'));assert(!Object.hasOwn(data,'gross'));
});
test('used visits cannot be booked twice; cancellation releases the same right and dates remain free',()=>{
 const entries=[row(plan(4))],data=validateChartData('appointment',{title:'Botox do clube',scheduledOn:'2027-07-15',scheduledTime:'10:00',status:'scheduled',botoxClubId:clubId,botoxClubCycle:1});
 assert(validateBotoxClubReferences(data,{entries,personId}));
 const appointment={id:randomUUID(),kind:'appointment',data},used=[...entries,appointment];assert.throws(()=>validateBotoxClubReferences(data,{entries:used,personId}),e=>e.status===409);assert(validateBotoxClubReferences(data,{entries:used,personId,currentId:appointment.id}));
 assert(validateBotoxClubReferences(data,{entries:[...entries,{...appointment,data:{...data,status:'cancelled'}}],personId}));
 assert.throws(()=>validateBotoxClubReferences({...data,botoxClubCycle:2},{entries,personId}));
 for(const botoxClubCycle of [0,4,1.2,'1'])assert.throws(()=>validateChartData('appointment',{...data,botoxClubCycle}));
});
test('editing the plan preserves booked rights and requires a fresh explicitly linked patient payment source',()=>{
 const data=plan(4),appointment={id:randomUUID(),kind:'appointment',data:{botoxClubId:clubId,botoxClubCycle:1,status:'confirmed'}};
 assert.throws(()=>validateBotoxClubReferences({...data,paidBaseline:3},{entries:[row(data),appointment],personId,currentId:clubId}));
 assert.throws(()=>validateBotoxClubReferences({...data,plan:'6-month'},{entries:[row(data),appointment],personId,currentId:clubId}));
 const source={id:installmentId,kind:'installment',data:{personId,paidCount:4}},linked={...data,installmentId,linkedPaidBaseline:4};
 assert(validateBotoxClubReferences(linked,{entries:[row(data)],installments:[source],personId,currentId:clubId}));
 assert.throws(()=>validateBotoxClubReferences({...linked,linkedPaidBaseline:3},{entries:[row(data)],installments:[source],personId,currentId:clubId}),e=>e.status===409);
 assert.throws(()=>validateBotoxClubReferences(linked,{entries:[],installments:[{...source,data:{...source.data,personId:randomUUID()}}],personId}));
});

test('partial and renegotiated installments unlock Botox only when the original paid value is covered',()=>{
 const today='2026-11-07',pay=(data,amount)=>recordFinancePayment(data,{amount,paidOn:today,paymentId:randomUUID(),receiptId:randomUUID()},today);
 let data=pay({personId,saleDate:today,total:5400,downPayment:0,installments:12,paidCount:0,firstDueOn:today},300);
 assert.equal(botoxLinkedPaid({id:installmentId,kind:'installment',data}),0);
 data=replanFinanceInstallment(data,{installments:20,firstDueOn:today,schedule:'monthly'},today);for(let index=0;index<4;index++)data=pay(data,255);
 assert.equal(data.paidCount,4);assert.equal(botoxLinkedPaid({id:installmentId,kind:'installment',data}),2);
 const club={...plan(),installmentId,linkedPaidBaseline:0};assert.equal(botoxClubSummary([row(club)],[{id:installmentId,kind:'installment',data}]).unlocked,0);
 data=pay(data,480);assert.equal(botoxLinkedPaid({id:installmentId,kind:'installment',data}),4);assert.equal(botoxClubSummary([row(club)],[{id:installmentId,kind:'installment',data}]).unlocked,1);
});

test('mensalidade em aberto: a sessão do clube só é registrada com confirmação',()=>{
 const entries=[row(plan(4))];
 const locked=validateChartData('appointment',{title:'Botox do clube',scheduledOn:'2026-12-09',scheduledTime:'10:00',status:'completed',botoxClubId:clubId,botoxClubCycle:2});
 assert.throws(()=>validateBotoxClubReferences(locked,{entries,personId}),/liberado quando completar/);
 assert(validateBotoxClubReferences({...locked,confirmOpenInstallment:true},{entries,personId}));
 // A confirmação não vale para ciclo inexistente nem sem vínculo do parcelamento.
 assert.throws(()=>validateBotoxClubReferences({botoxClubId:clubId,botoxClubCycle:4,confirmOpenInstallment:true},{entries,personId}));
 const linked={...plan(4),installmentId,linkedPaidBaseline:0};
 assert.throws(()=>validateBotoxClubReferences({...locked,confirmOpenInstallment:true},{entries:[row(linked)],installments:[],personId}));
 // A confirmação não marca pagamento: o resumo continua com 4 pagas.
 assert.equal(botoxClubSummary([row(plan(4))]).paidCount,4);
 // O sinal passa pela validação do agendamento e só vale como booleano.
 const confirmed=validateChartData('appointment',{title:'Botox do clube',scheduledOn:'2026-12-09',scheduledTime:'10:00',status:'completed',botoxClubId:clubId,botoxClubCycle:2,confirmOpenInstallment:true});
 assert.equal(confirmed.confirmOpenInstallment,true);
 assert.equal(validateChartData('appointment',{title:'Botox do clube',scheduledOn:'2026-12-09',scheduledTime:'10:00',status:'completed',botoxClubId:clubId,botoxClubCycle:2}).confirmOpenInstallment,undefined);
 assert.equal(validateChartData('appointment',{title:'Botox do clube',scheduledOn:'2026-12-09',scheduledTime:'10:00',status:'completed',botoxClubId:clubId,botoxClubCycle:2,confirmOpenInstallment:'sim'}).confirmOpenInstallment,undefined);
});

test('M6: o teto de 12 é o horizonte anual do clube, mesmo com parcelamento maior',()=>{
 const installmentId=randomUUID(),personId=randomUUID();
 const data={...plan(0),installmentId,linkedPaidBaseline:0};
 const source={id:installmentId,kind:'installment',data:{personId,paidCount:15}};
 assert.equal(botoxClubSummary([row(data)],[source]).paidCount,12);
 assert.equal(botoxClubSummary([row(data)],[source]).unlocked,3);
});

test('unlinking a botox-club plan from its ledger keeps the paid count and the attended sessions',()=>{
 // Caso Marcia: plano de 3 aplicações com 12 pagas informadas, vinculado ao
 // parcelamento anual (4 pagas). Desvincular (installmentId nulo, 12 pagas
 // informadas manualmente) não pode mudar o que já foi pago nem feito.
 const annual={id:installmentId,kind:'installment',data:{personId,paidCount:4}};
 const linked={...plan(12),installmentId,linkedPaidBaseline:4};
 const appointments=[1,2].map(cycle=>({id:randomUUID(),kind:'appointment',data:{botoxClubId:clubId,botoxClubCycle:cycle,scheduledOn:cycle===1?'2026-11-10':'2026-12-09',status:'completed'}}));
 const entries=[row(linked),...appointments];
 const before=botoxClubSummary(entries,[annual]);
 assert.deepEqual([before.paidCount,before.used,before.available],[12,2,1]);
 assert.equal(before.startOn,'2026-01-31');
 const unlinked={...plan(12),installmentId:null,linkedPaidBaseline:0};
 const after=botoxClubSummary([row(unlinked),...appointments],[annual]);
 assert.deepEqual([after.paidCount,after.used,after.available],[12,2,1]);
 assert.equal(after.cycles.filter(c=>c.attended).length,2);
 assert.equal(after.cycles[2].status,'available');
});

test('fim da vigência explícito substitui o padrão de 12 meses; em branco, o cálculo continua',()=>{
 const explicit=validateBotoxClub({mode:'botox-club',plan:'4-month',startOn:'2026-08-03',endOn:'2026-12-31',paidBaseline:12,linkedPaidBaseline:0});
 assert.equal(explicit.endOn,'2026-12-31');
 assert.equal(explicit.endOnExplicit,true);
 assert.equal(botoxClubSummary([row(explicit)]).endOn,'2026-12-31');
 assert.equal(clubRenewal({startOn:explicit.startOn,endOn:explicit.endOn},'2026-12-10').daysLeft,21);
 const fallback=validateBotoxClub({mode:'botox-club',plan:'4-month',startOn:'2026-08-03',paidBaseline:0,linkedPaidBaseline:0});
 assert.equal(fallback.endOn,'2027-08-03');
 assert.equal(fallback.endOnExplicit,false);
 assert.equal(validateBotoxClub({...fallback,endOn:''}).endOn,'2027-08-03');
 assert.equal(validateBotoxClub({...fallback,endOn:'2026-08-03'}).endOn,'2026-08-03');
 for(const badEndOn of ['2026-08-02','2026-02-30','31/12/2026'])assert.throws(()=>validateBotoxClub({mode:'botox-club',plan:'4-month',startOn:'2026-08-03',endOn:badEndOn,paidBaseline:0,linkedPaidBaseline:0}),/fim da vigência/i);
});
