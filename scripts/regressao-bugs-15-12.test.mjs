import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
// Regressões dos bugs que a Geane achou em 15/12/2026 — prevenir repetição.
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const relUi=read('../public/relationship-ui.js');
const settingsUi=read('../public/settings-ui.js');

test('catálogo clube: item de clube abre como Clube anual e sessões/tipo salvam',()=>{
 // Causa: item salvo como Procedimento anulava sessões e tipo de clube.
 assert.match(settingsUi,/classification==='plano-recorrencia'\|\|row\.clubKind\?'annual-club':row\.type/);
 assert.match(settingsUi,/sessions:kind==='procedure'\|\|value\.get\('sessions'\)==='' \?null:Number\(value\.get\('sessions'\)\)|sessions:kind==='procedure'/);
 assert.match(settingsUi,/clubKind:kind==='annual-club'\?value\.get\('clubKind'\):null/);
 assert.match(settingsUi,/form\.elements\.sessions\.required=annual\|\|combo/);
});

test('quantidade não vira sessão e percentual nunca passa de 100%',()=>{
 assert.match(relUi,/clampPercent=\(done,total\)=>total>0\?Math\.max\(0,Math\.min\(100,Math\.round\(done\/total\*100\)\)\):0/);
 assert.match(relUi,/total:balance\.contracted>=balance\.executed\?balance\.contracted:null/);
 assert.ok(relUi.includes("key==='botox'||/botox|terço superior|full face/i.test(name)?'U':'sessões'"));
 const clamp=(d,t)=>t>0?Math.max(0,Math.min(100,Math.round(d/t*100))):0;
 assert.equal(clamp(48,1),100); // nunca 4800%
 assert.equal(clamp(1,3),33);
});

test('histórico: agendamento + registro clínico do mesmo atendimento = uma linha só',()=>{
 // Prontuário e linha do tempo deduplicam por data+título quando falta o vínculo.
 assert.match(relUi,/const sameVisit=\(a,b\)=>/);
 assert.match(relUi,/history\.find\(item=>item\.on===appt\.on&&sameVisit\(item\.title,appt\.title\)\)/);
 assert.match(relUi,/if\(match\)\{if\(!match\.time&&appt\.time\)match\.time=appt\.time;if\(!match\.appointmentId\)match\.appointmentId=appt\.id;continue;\}/);
 assert.match(relUi,/data\.visits\.some\(visit=>visit\.on===appointment\.on&&sameVisitTitle\(visit\.title,appointment\.title\)\)/);
 // Atendimentos diferentes no mesmo dia não somem: título precisa casar.
 const fold=v=>String(v||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 const same=(a,b)=>{const x=fold(a).replace(/\s*—.*$/,'').trim(),y=fold(b).replace(/\s*—.*$/,'').trim();return x&&y&&(x===y||(x.length>=8&&y.includes(x))||(y.length>=8&&x.includes(y)));};
 assert.ok(same('Botox terço superior','Botox terço superior'));
 assert.ok(!same('Botox terço superior','Preenchimento labial'));
});

test('clube completo: selo Encerrado visível em Planos, fora da contagem de ativos',()=>{
 const ctx={console};ctx.globalThis=ctx;vm.createContext(ctx);
 vm.runInContext(read('../public/relationship-lib.js'),ctx);
 const plans=ctx.GeaneRelationshipLib.recurrencePlans([],[
  {id:'p1',name:'Ativa',club_memberships:[{kind:'botox',name:'Clube do Botox',status:'active',sessionsDone:1,sessionsTotal:3}]},
  {id:'p2',name:'Completa',club_memberships:[{kind:'botox',name:'Clube do Botox',status:'encerrado',sessionsDone:3,sessionsTotal:3}]},
 ]);
 const botox=plans.find(p=>p.kind==='botox');
 assert.equal(botox.patients,1);
 assert.equal(botox.members.length,1);
 assert.equal(botox.closedMembers.length,1);
 assert.equal(botox.closedMembers[0].patient.name,'Completa');
 assert.match(relUi,/rel-club-closed-badge">Encerrado</);
 assert.match(relUi,/Clubes encerrados \(\$\{plan\.closedMembers\.length\}\)/);
});

test('Próximas ações: largura mínima do texto, sem quebra letra por letra',()=>{
 const css=read('../public/estetikhub.css');
 assert.match(css,/\.ficha-actions-list li strong\{flex:1 1 180px;min-width:180px;overflow-wrap:normal;word-break:normal\}/);
 assert.match(css,/\.ficha-actions-list li\{flex-wrap:wrap\}/);
});

test('Ingrid: vínculo genérico não vence variante 3x novos (sessões + total exato)',async()=>{
 const {patientClubMemberships}=await import('../lib/relationship-engine.js');
 const contract={id:'c-ingrid',kind:'contract',person_id:'p',data:{title:'Clube do Botox',status:'active',contractedOn:'2026-12-03',amount:2640,chartData:{catalogId:'club-botox-generico',protocol:{type:'annual-club',clubKind:'botox',startOn:'2026-12-03',endOn:'2027-12-03'}},terms:{type:'package',installments:12,items:[{id:'i1',name:'Sessão',quantity:3}]}}};
 const link={id:'link',kind:'planning',person_id:'p',data:{mode:'contract-use',targetType:'contract',targetId:'c-ingrid',itemId:'i1',quantity:1,linked:true}};
 const members=patientClubMemberships({},[contract,link],[],'2026-12-15');
 assert.equal(members[0].sessionsDone,1);assert.equal(members[0].sessionsTotal,3);
 assert.equal(members[0].total,2640);assert.equal(members[0].monthlyPrice,220);
 assert.equal(members[0].catalogId,'club-botox-generico');
 const ctx={console};ctx.globalThis=ctx;vm.createContext(ctx);
 vm.runInContext(read('../public/relationship-lib.js'),ctx);
 const catalog=[
  {id:'club-botox-generico',data:{name:'Clube do Botox',classification:'plano-recorrencia',clubKind:'botox',sessions:null,price:null}},
  {id:'club-botox-3x-renovacao',data:{name:'clube do botox 3x renovação',classification:'plano-recorrencia',clubKind:'botox',sessions:3,price:2520,monthlyPrice:210}},
  {id:'club-botox-3x-novos',data:{name:'clube do botox 3x novos',classification:'plano-recorrencia',clubKind:'botox',sessions:3,price:2640,monthlyPrice:220}},
 ];
 const plans=ctx.GeaneRelationshipLib.recurrencePlans(catalog,[{id:'p',name:'Ingrid Fictícia',club_memberships:members}]);
 const variants=Object.fromEntries(plans[0].variants.map(v=>[v.name,v.patients]));
 assert.equal(variants['clube do botox 3x novos'],1);
 assert.equal(variants['clube do botox 3x renovação'],0);
 assert.equal(variants['Clube do Botox'],0);
});

test('Ingrid real: contratação de clube sem type/clubKind no protocolo conta em Planos',async()=>{
 const {patientClubMemberships,buildRelationshipState}=await import('../lib/relationship-engine.js');
 // Ficha mostrava Clube do Botox 1/3 e R$ 2.640, mas Planos tinha 16
 // pacientes sem ela: o item genérico estava salvo como Procedimento
 // quando a contratação nasceu, então o protocolo não é annual-club
 // nem tem clubKind. As duas formas reais precisam contar.
 for(const protocol of [{type:'combo',startOn:'2026-12-03'}, {type:'annual-club',startOn:'2026-12-03',endOn:'2027-12-03'}, undefined]){
  const contract={id:'c-real',kind:'contract',person_id:'p',data:{title:'Clube do Botox',status:'active',contractedOn:'2026-12-03',amount:2640,chartData:{catalogId:'club-botox-generico',...(protocol?{protocol}:{})},terms:{type:'package',installments:12,items:[{id:'i1',name:'Botox terço superior',quantity:3}]}}};
  const link={id:'link-real',kind:'planning',person_id:'p',data:{mode:'contract-use',targetType:'contract',targetId:'c-real',itemId:'i1',quantity:1,linked:true}};
  const members=patientClubMemberships({},[contract,link],[],'2026-12-15');
  assert.equal(members.length,1,JSON.stringify(protocol));
  assert.equal(members[0].kind,'botox');
  assert.equal(members[0].sessionsDone,1);assert.equal(members[0].sessionsTotal,3);
  assert.equal(members[0].total,2640);assert.equal(members[0].monthlyPrice,220);
  const ctx={console};ctx.globalThis=ctx;vm.createContext(ctx);
  vm.runInContext(read('../public/relationship-lib.js'),ctx);
  const catalog=[
   {id:'club-botox-generico',data:{name:'Clube do Botox',classification:'plano-recorrencia',clubKind:'botox',sessions:null,price:null}},
   {id:'club-botox-3x-novos',data:{name:'clube do botox 3x novos',classification:'plano-recorrencia',clubKind:'botox',sessions:3,price:2640,monthlyPrice:220}},
  ];
  const plans=ctx.GeaneRelationshipLib.recurrencePlans(catalog,[{id:'p',name:'Ingrid Fictícia',club_memberships:members}]);
  assert.equal(plans[0].patients,1);
  assert.equal(plans[0].members[0].patient.name,'Ingrid Fictícia');
  assert.equal(Object.fromEntries(plans[0].variants.map(v=>[v.name,v.patients]))['clube do botox 3x novos'],1);
 }
 // Parcelamento sozinho, com snapshot de Procedimento, também conta.
 const ledger={id:'ledger-real',kind:'installment',data:{personId:'p',saleDate:'2026-12-03',total:2640,installments:12,paidCount:12,description:'Clube do Botox',context:{type:'catalog',id:'club-botox-generico'},contextSnapshot:{type:'catalog',id:'club-botox-generico',label:'Clube do Botox',catalogType:'procedure',clubKind:null}}};
 const state=buildRelationshipState({people:[{id:'p',name:'Ingrid Fictícia'}],installments:[ledger],clinicCatalog:[{id:'club-botox-generico',data:{name:'Clube do Botox',type:'procedure',classification:'plano-recorrencia',clubKind:'botox',sessions:null}}]},'2026-12-15');
 assert.equal(state.patients[0].club_memberships.length,1);
 assert.equal(state.patients[0].club_memberships[0].kind,'botox');
 assert.equal(state.patients[0].club_memberships[0].total,2640);
 assert.equal(state.patients[0].club_memberships[0].monthlyPrice,220);
});
