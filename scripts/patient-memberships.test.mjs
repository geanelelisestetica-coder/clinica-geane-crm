import test from 'node:test';
import assert from 'node:assert/strict';
import {patientClubMemberships,buildRelationshipState} from '../lib/relationship-engine.js';
import {validateChartData} from '../lib/patient-chart.js';
import {randomUUID} from 'node:crypto';
const today='2026-11-07',protocol={type:'annual-club',clubKind:'botox',startOn:'2026-11-01',endOn:'2027-11-01'},entry=(kind,data,id=kind)=>({id,kind,data,person_id:'p'});
test('progresso do clube: Botox 2/3 (3 aplicações) e contrato anual 1/3; sem plano, sem progresso inventado',()=>{
 const botoxPlan=entry('planning',{mode:'botox-club',plan:'4-month',startOn:'2026-08-08',endOn:'2027-08-08',status:'in_progress'});
 const appointments=[1,2].map(cycle=>entry('appointment',{botoxClubId:'botox-plan',botoxClubCycle:cycle,status:'completed',scheduledOn:'2026-09-0'+cycle},'appt-'+cycle));
 const botox=patientClubMemberships({},[{...botoxPlan,id:'botox-plan'},...appointments],[],today);
 assert.equal(botox.length,1);
 assert.equal(botox[0].planLabel,'3 aplicações');
 assert.equal(botox[0].sessionsDone,2);
 assert.equal(botox[0].sessionsTotal,3);
 const contractId='contract-skin',itemId='item-skin';
 const contract=entry('contract',{title:'Clube da Pele em Dia',status:'active',contractedOn:'2026-06-01',chartData:{protocol:{type:'annual-club',clubKind:'skin',startOn:'2026-06-01',endOn:'2027-06-01'}},terms:{type:'package',items:[{id:itemId,name:'Sessão do Clube da Pele',quantity:3}],release:'immediate',paymentMethod:'Pix'}},contractId);
 const link=entry('planning',{mode:'contract-use',targetType:'contract',targetId:contractId,itemId,procedureId:'procedure',quantity:1,linked:true},'link-1');
 const skin=patientClubMemberships({},[contract,link],[{id:'procedure',status:'active'}],today);
 assert.equal(skin.length,1);
 assert.equal(skin[0].sessionsDone,1);
 assert.equal(skin[0].sessionsTotal,3);
 assert.equal(skin[0].planLabel,'Clube da Pele em Dia');
 const flagOnly=patientClubMemberships({club_botox:true},[],[],today);
 assert.equal(flagOnly[0].sessionsDone,null);
 assert.equal(flagOnly[0].sessionsTotal,null);
});

test('club membership derives from agreements, clinical annual metadata and Botox plans without manual profile writes',()=>{
 const entries=[entry('contract',{title:'Clube do Botox',status:'active',contractedOn:'2026-11-01',chartData:{protocol}}),entry('procedure-detail',{procedureId:'procedure',name:'Clube do Botox',protocol}),entry('planning',{mode:'botox-club',startOn:'2026-11-01',status:'in_progress'})],copy=structuredClone(entries),memberships=patientClubMemberships({},entries,[{id:'procedure',status:'active'}],today);assert.equal(memberships.length,1);assert.equal(memberships[0].id,'botox');assert.equal(memberships[0].automatic,true);assert.deepEqual(entries,copy);
});
test('custom annual names are visible and expired cancelled future and finite combos do not produce membership',()=>{
 const custom=entry('contract',{title:'Clube personalizado de manutenção',status:'active',contractedOn:'2026-11-01',chartData:{pricing:{catalogId:'custom'},protocol:{...protocol,clubKind:undefined}}}),members=patientClubMemberships({},[custom],[],today);assert.equal(members[0].label,'Membro Clube personalizado de manutenção');for(const patch of [{archived:true},{data:{...custom.data,status:'cancelled'}},{data:{...custom.data,chartData:{protocol:{...protocol,startOn:'2027-01-01'}}}},{data:{...custom.data,chartData:{protocol:{...protocol,endOn:'2026-11-01'}}}},{data:{...custom.data,chartData:{protocol:{...protocol,type:'combo'}}}}])assert.equal(patientClubMemberships({},[{...custom,...patch}],[],today).length,0);
});
test('a ledger with an exact annual catalogue context gains membership but never proves an attendance or payment',()=>{
 const ledger={id:'ledger',kind:'installment',data:{personId:'p',saleDate:'2026-11-01',total:450,paidCount:0,context:{type:'catalog',id:'club'},contextSnapshot:{type:'catalog',id:'club',label:'Clube da Pele em Dia',catalogType:'annual-club',clubKind:'skin'}}},state=buildRelationshipState({people:[{id:'p',name:'Paciente'}],installments:[ledger]},today);assert(state.patients[0].badges.some(badge=>badge.id==='skin'));assert.equal(state.patients[0].procedures.length,0);assert.equal(state.patients[0].total_spent_calculated,0);assert.equal(ledger.data.paidCount,0);
});
test('an individual protocol accepts a blank draft and validates its own planned sessions and materials',()=>{
 const draft=validateChartData('planning',{mode:'custom-protocol',title:'Protocolo personalizado',status:'draft',items:[]});assert.deepEqual(draft.items,[]);assert.equal(draft.procedureKey,'other');const item={id:randomUUID(),name:'Etapa individual',procedureKey:'other',quantity:2,sessionCount:3,product:'Material planejado',scheduledOn:'2026-12-01',frequencyDays:15},saved=validateChartData('planning',{...draft,status:'planned',sessionCount:3,items:[item]});assert.equal(saved.items[0].product,item.product);assert.equal(saved.items[0].frequencyDays,15);assert.equal(saved.items[0].performedOn,undefined);for(const bad of [{quantity:0},{sessionCount:2.5},{frequencyDays:-1},{scheduledOn:'2026-02-30'}])assert.throws(()=>validateChartData('planning',{...draft,items:[{...item,...bad}]}));assert.throws(()=>validateChartData('planning',{...draft,status:'planned'}));
});

test('Glow 365 é o Clube do Botox: contrato anual vira membro botox com plano pelo total de itens',()=>{
 const glow=entry('contract',{title:'Glow 365',status:'active',contractedOn:'2026-07-01',chartData:{protocol:{type:'annual-club',clubKind:'botox',startOn:'2026-07-01',endOn:'2027-07-01'}},terms:{type:'package',items:[{id:'item-glow',name:'Sessão Glow 365',quantity:3}],release:'immediate',paymentMethod:'Pix'}},'contract-glow');
 const link=entry('planning',{mode:'contract-use',targetType:'contract',targetId:'contract-glow',itemId:'item-glow',procedureId:'procedure',quantity:1,linked:true},'link-glow');
 const members=patientClubMemberships({},[glow,link],[{id:'procedure',status:'active'}],today);
 assert.equal(members.length,1);
 assert.equal(members[0].id,'botox');
 assert.equal(members[0].kind,'botox');
 assert.equal(members[0].sessionsDone,1);
 assert.equal(members[0].sessionsTotal,3);
 assert.equal(members[0].planLabel,'3 aplicações');
 const two=entry('contract',{title:'Glow 365',status:'active',contractedOn:'2026-07-01',chartData:{protocol:{type:'annual-club',clubKind:'botox',startOn:'2026-07-01',endOn:'2027-07-01'}},terms:{type:'package',items:[{id:'item-2',name:'Sessão',quantity:2}],release:'immediate',paymentMethod:'Pix'}},'contract-2');
 const members2=patientClubMemberships({},[two],[],today);
 assert.equal(members2[0].planLabel,'2 aplicações');
});

test('adesão do Clube do Botox usa o fim de vigência explícito do plano',()=>{
 const explicit=entry('planning',{mode:'botox-club',plan:'4-month',startOn:'2026-08-03',endOn:'2026-12-31',status:'in_progress'});
 const members=patientClubMemberships({},[explicit],[],'2026-12-10');
 assert.equal(members.length,1);
 assert.equal(members[0].startOn,'2026-08-03');
 assert.equal(members[0].endOn,'2026-12-31');
 const fallback=entry('planning',{mode:'botox-club',plan:'4-month',startOn:'2026-08-03',endOn:'2027-08-03',status:'in_progress'});
 assert.equal(patientClubMemberships({},[fallback],[],'2026-12-10')[0].endOn,'2027-08-03');
});

test('todas as sessões realizadas: clube encerrado (regra da Geane 15/12/2026)',()=>{
 const plan=entry('planning',{mode:'botox-club',plan:'4-month',startOn:'2026-08-08',endOn:'2027-08-08',status:'in_progress'});
 const appts=[1,2,3].map(cycle=>entry('appointment',{botoxClubId:'botox-plan',botoxClubCycle:cycle,status:'completed',scheduledOn:'2026-09-0'+cycle},'appt-'+cycle));
 const done=patientClubMemberships({},[{...plan,id:'botox-plan'},...appts],[],today);
 assert.equal(done[0].sessionsDone,3);assert.equal(done[0].sessionsTotal,3);
 assert.equal(done[0].status,'encerrado');assert.equal(done[0].closed,true);
 const partial=patientClubMemberships({},[{...plan,id:'botox-plan'},...appts.slice(0,2)],[],today);
 assert.notEqual(partial[0].status,'encerrado');
});
