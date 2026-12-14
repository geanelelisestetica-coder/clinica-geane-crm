// Frente B (13/12/2026, noite) — itens 3 e 4 do lote:
// 3) Planos de Recorrência: contagem por variante bate com as pacientes
//    reais (foto: variante de 11 sessões com contratos de 12/8 mostrava
//    "0 pacientes" com 4 pacientes listadas) e "Abrir ficha" sempre no
//    mesmo lugar do cartão.
// 4) Métricas: seletor de período claro, funil pela data do evento de
//    cada etapa, período escrito em todos os números, gráficos depois
//    dos números. Só dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const plain=value=>JSON.parse(JSON.stringify(value));
const libScript=await readFile('public/relationship-lib.js','utf8');
const relUiScript=await readFile('public/relationship-ui.js','utf8');
const relCss=await readFile('public/relationship.css','utf8');
const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const dashboardScript=await readFile('public/dashboard-ui.js','utf8');

const libDom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'});
libDom.window.eval(libScript);
const Lib=libDom.window.GeaneRelationshipLib;

// ---- Item 3: contagem por variante ----
const skinCatalog=[{id:'club-skin',data:{name:'Clube da Pele em Dia',classification:'plano-de-recorrencia',clubKind:'skin',sessions:11,price:3240}}];
const skinMember=sessionsTotal=>({id:'skin',kind:'skin',name:'Clube da Pele em Dia',planLabel:'Clube da Pele em Dia',sessionsTotal,sessionsDone:1,startOn:'2026-09-01',endOn:'2027-09-01',entryId:'contrato-x'});
const skinPatients=[
 {id:'p1',name:'Ana Fictícia',club_memberships:[skinMember(12)]},
 {id:'p2',name:'Camila Fictícia',club_memberships:[skinMember(8)]},
 {id:'p3',name:'Iaritycia Fictícia',club_memberships:[skinMember(12)]},
 {id:'p4',name:'Talita Fictícia',club_memberships:[skinMember(12)]},
];

test('variante de 11 sessões conta as 4 pacientes dos contratos de 12/8, nunca 0 com lista',()=>{
 const plans=Lib.recurrencePlans(skinCatalog,skinPatients);
 assert.equal(plans.length,1);
 assert.equal(plans[0].patients,4);
 assert.deepEqual(plain(plans[0].variants.map(v=>[v.name,v.sessions,v.patients])),
  [['Clube da Pele em Dia',11,4]]);
 // Soma das variantes = total do plano; nenhuma paciente órfã.
 assert.equal(plans[0].variants.reduce((sum,v)=>sum+v.patients,0),plans[0].patients);
});

test('várias variantes: casamento por sessões/nome e órfã vai para linha própria, soma bate',()=>{
 const catalog=[
  {id:'club-botox-2x',data:{name:'Glow 365 · 2 aplicações no ano',type:'annual-club',clubKind:'botox',sessions:2,price:1740}},
  {id:'club-botox-3x',data:{name:'Glow 365 · 3 aplicações no ano',classification:'plano-recorrencia',clubKind:'botox',sessions:3,price:2520}},
 ];
 const member=(sessionsTotal,planLabel)=>({id:'botox',kind:'botox',name:'Clube do Botox',planLabel,sessionsTotal,sessionsDone:1,startOn:'2026-01-10',endOn:'2027-01-10',entryId:'c'});
 const patients=[
  {id:'a',name:'A Fictícia',club_memberships:[member(2,'2 aplicações')]},
  {id:'b',name:'B Fictícia',club_memberships:[member(3,'3 aplicações')]},
  {id:'c',name:'C Fictícia',club_memberships:[member(3,'3 aplicações')]},
  // Sem casamento nenhum (sessões e rótulo fora do catálogo): não some
  // nem infla uma variante errada — entra na linha de não identificada.
  {id:'d',name:'D Fictícia',club_memberships:[member(9,'Plano antigo da clínica')]},
 ];
 const plans=Lib.recurrencePlans(catalog,patients);
 assert.equal(plans[0].patients,4);
 assert.deepEqual(plain(plans[0].variants.map(v=>[v.name,v.patients])),[
  ['Glow 365 · 2 aplicações no ano',1],
  ['Glow 365 · 3 aplicações no ano',2],
  ['Variante não identificada no catálogo',1],
 ]);
 assert.equal(plans[0].variants.reduce((sum,v)=>sum+v.patients,0),4);
});

async function plansSetup(t){
 const dom=new JSDOM('<!doctype html><body><div id="records-section"></div><button id="new-record"></button><button id="export"></button><h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p><div id="toast" class="hidden"></div></body>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false});
 w.eval(libScript);w.eval(relUiScript);
 const patients=skinPatients.map(p=>({...p,phone:'',badges:[],next_task:null,interest:'Pele',
  crm_stage:{id:'active',label:'Pacientes ativos',reason:'Fictício'}}));
 const state={today:'2026-12-13',stages:[{id:'active',label:'Pacientes ativos'}],patients,tasks:[],groups:{},counts:{},
  categories:[],procedure_catalog:[],clinic_catalog:skinCatalog};
 const ui=w.GeaneRelationshipUI.install({
  esc:value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),
  icon:()=>'',toast:()=>{},canWrite:()=>true,state:()=>({users:[]}),load:async()=>{},
  api:async action=>{
   if(action==='relationship-state')return structuredClone(state);
   if(action==='finance-state')return {installments:[]};
   throw Error(action);
  },
 });
 t.after(()=>{ui.clear();w.close();});
 return {w,d,ui};
}

test('tela de planos: variante mostra 4 pacientes e Abrir ficha padronizado no cartão',async t=>{
 const {d,ui}=await plansSetup(t);
 ui.render('relationship-clubs');await ui.refresh();
 await new Promise(resolve=>setTimeout(resolve,0));
 const section=d.querySelector('.rel-plan-section');
 assert.match(section.textContent,/4\s*pacientes fazem parte/);
 assert.equal(section.querySelector('.rel-plan-variant-count').textContent,'4 pacientes');
 assert.doesNotMatch(section.textContent,/0 pacientes/);
 const cards=[...section.querySelectorAll('.rel-club-card')];
 assert.equal(cards.length,4);
 for(const card of cards){
  const open=card.querySelector(':scope > .rel-club-open');
  assert.ok(open,'botão Abrir ficha como filho direto do cartão');
  assert.equal(open.textContent,'Abrir ficha');
  // Mesmo lugar em todos: último elemento do cartão, depois do bloco
  // de informações (a grade do CSS o fixa no canto superior direito).
  assert.equal(card.lastElementChild,open);
  assert.ok(card.querySelector(':scope > .rel-club-card-main'));
 }
 assert.match(relCss,/\.rel-plan-members \.rel-club-card[^{]*\{display:grid;grid-template-columns:minmax\(0,1fr\) auto/);
 assert.match(relCss,/\.rel-club-card \.rel-club-open[^{]*\{justify-self:end;align-self:start/);
});

// ---- Item 4: funil por período ----
function metricsSetup(){
 const dom=new JSDOM('<body></body>',{runScripts:'outside-only'}),w=dom.window;
 w.eval(metricsScript);
 return {metrics:w.GeaneClinicMetrics,close:()=>dom.window.close()};
}
const patient=(id,fields)=>({id,name:'Paciente '+id,archived:false,intake:{origin:'Instagram',city:'Viçosa'},appointments:[],procedures:[],contracts:[],...fields});
const appt=(on,status='attended',extra={})=>({id:'appt-'+on+'-'+status,scheduled_on:on,status,...extra});
const proc=(on,amount=0)=>({id:'proc-'+on,performed_on:on,procedure_key:'botox',procedure_name:'Botox',amount,status:'performed'});
const sale=(personId,date)=>({id:'sale-'+personId,personId,patient:'Paciente '+personId,date,title:'Contratação',quoted:900,sale:900});
const funnelPatients=[
 // Tudo em dezembro.
 patient('p1',{created_at:'2026-12-02T10:00:00Z',appointments:[appt('2026-12-05')],procedures:[proc('2026-12-05',900),proc('2026-12-10')]}),
 // Cadastro/agendamento em outubro, consulta e fechamento em novembro, retorno em dezembro.
 patient('p2',{created_at:'2026-10-03T10:00:00Z',appointments:[appt('2026-10-10','scheduled'),appt('2026-11-02')],procedures:[proc('2026-12-01')]}),
 // Cadastro em julho, agendamento criado em agosto para setembro, contrato sem data.
 patient('p3',{created_at:'2026-07-15T10:00:00Z',appointments:[appt('2026-09-01','attended',{created_at:'2026-08-01T10:00:00Z'})],contracts:[{id:'ct-p3',data:{status:'active'}}]}),
 // Sem data de cadastro; só agendamento futuro em dezembro.
 patient('p4',{appointments:[appt('2026-12-20','scheduled',{created_at:'2026-12-03T10:00:00Z'})]}),
 // Cadastro em maio, nenhum evento depois.
 patient('p5',{created_at:'2026-05-01T10:00:00Z'}),
];
const funnelRows=[sale('p1','2026-12-05'),sale('p2','2026-11-03')];
const funnelBase={patients:funnelPatients,commercialRows:funnelRows,procedureCatalog:[{id:'botox',label:'Botox'}],today:'2026-12-13'};

test('funil do mês conta cada etapa pela data do evento dela',t=>{
 const {metrics,close}=metricsSetup();t.after(close);
 const dez=plain(metrics.buildClinicMetrics({...funnelBase,month:'2026-12'}));
 assert.deepEqual(dez.stages.map(s=>s.count),[1,2,1,1,2]);
 assert.deepEqual(dez.period,{from:'2026-12-01',to:'2026-12-31',hasPeriod:true,countingFrom:null});
 // Sem data confiável: fora do recorte, explicado em undated, com acumulado.
 assert.equal(dez.stages[0].undated,1); // p4 sem data de cadastro
 assert.equal(dez.stages[0].accumulated,5);
 assert.equal(dez.stages[3].undated,1); // p3 contrato sem data
 assert.equal(dez.stages[3].accumulated,3);
 // Base escrita por etapa e membros com a data do evento.
 assert.match(dez.stages[0].basis,/data de cadastro/);
 assert.match(dez.stages[3].basis,/primeiro fechamento/);
 assert.deepEqual(dez.stages[4].members.map(m=>[m.personId,m.on]).sort(),
  [['p1','2026-12-10'],['p2','2026-12-01']]);
});

test('funil últimos 3 e 6 meses e acumulado batem com os eventos fictícios',t=>{
 const {metrics,close}=metricsSetup();t.after(close);
 const tres=plain(metrics.buildClinicMetrics({...funnelBase,from:'2026-10-01',to:'2026-12-13'}));
 assert.deepEqual(tres.stages.map(s=>s.count),[2,3,2,2,2]);
 const seis=plain(metrics.buildClinicMetrics({...funnelBase,from:'2026-07-01',to:'2026-12-13'}));
 assert.deepEqual(seis.stages.map(s=>s.count),[3,4,3,2,2]);
 const vida=plain(metrics.buildClinicMetrics(funnelBase));
 assert.deepEqual(vida.stages.map(s=>s.count),[5,4,3,3,2]);
 assert.equal(vida.period.hasPeriod,false);
 assert.equal(vida.stages[0].undated,0);
});

async function dashboardSetup(t){
 const dom=new JSDOM('<body><main class="main"><div id="banner"></div><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(metricsScript);w.eval(dashboardScript);
 // Fixture antigo: início da contagem semeado antes dos eventos fictícios
 // (o padrão da tela é 14/12/2026 — ver metricas-inicio-contagem.test).
 w.localStorage.setItem('geane-dashboard-prefs:default',JSON.stringify({metricsCountingFrom:'2026-01-01'}));
 const clinical={today:'2026-12-13',patients:funnelPatients.map(p=>({person_id:p.id,category_id:'active',...p})),
  agenda:[],tasks:[],cadences:[],procedure_catalog:[{id:'botox',label:'Botox'}]};
 const finance={commercialRows:funnelRows,receipts:[],receivables:[],totals:{}};
 const controller=w.GeaneDashboardUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:()=>'',state:()=>({workflow:{today:'2026-12-13'}}),
  api:async action=>{if(action==='relationship-state')return plain(clinical);if(action.startsWith('finance-state'))return plain(finance);throw new Error('unknown '+action);},
  canWrite:()=>true,toast:()=>{},
 });
 controller.render('metrics');
 await new Promise(resolve=>setTimeout(resolve,20));
 t.after(()=>dom.window.close());
 return {w,d,settle:()=>new Promise(resolve=>setTimeout(resolve,0))};
}
const funnelNumbers=d=>[...d.querySelectorAll('.metrics-funnel .day-metric strong')].map(node=>node.textContent);

test('tela de métricas: seletor claro, período escrito, números antes dos gráficos',async t=>{
 const {d,settle}=await dashboardSetup(t);
 const tabs=[...d.querySelectorAll('[data-metrics-period]')].map(b=>b.textContent);
 assert.deepEqual(tabs,['Este mês','Últimos 3 meses','Últimos 6 meses','Este ano','Personalizado']);
 const text=()=>d.querySelector('#routine-metrics').textContent;
 assert.match(text(),/Mostrando em dezembro de 2026/);
 assert.match(text(),/Funil completo · em dezembro de 2026/);
 assert.match(text(),/Cada etapa conta pela data do evento dela em dezembro de 2026/);
 assert.match(text(),/sem data confiável/);
 assert.deepEqual(funnelNumbers(d),['1','2','1','1','2']);
 // Gestão é acumulada e diz isso; não finge ser do período.
 assert.match(text(),/Gestão · contando a partir de 01\/01\/2026/);
 // Números primeiro: funil antes da seção de gráficos no documento.
 const funnelSection=d.querySelector('[aria-label^="Funil completo"]');
 const chartsSection=d.querySelector('[aria-label^="Gráficos"]');
 assert.ok(funnelSection&&chartsSection);
 assert.ok(funnelSection.compareDocumentPosition(chartsSection)&4,'gráficos depois dos números');
 // Últimos 3 meses: rótulo e números mudam juntos.
 d.querySelector('[data-metrics-period="3m"]').click();await settle();
 assert.match(text(),/Funil completo · nos últimos 3 meses/);
 assert.deepEqual(funnelNumbers(d),['2','3','2','2','2']);
 // Últimos 6 meses e Este ano.
 d.querySelector('[data-metrics-period="6m"]').click();await settle();
 assert.match(text(),/Funil completo · nos últimos 6 meses/);
 assert.deepEqual(funnelNumbers(d),['3','4','3','2','2']);
 d.querySelector('[data-metrics-period="year"]').click();await settle();
 assert.match(text(),/Funil completo · em 2026 \(de janeiro até hoje\)/);
 assert.deepEqual(funnelNumbers(d),['4','4','3','2','2']);
 // Personalizado abre com de/até preenchidos e período escrito.
 d.querySelector('[data-metrics-period="custom"]').click();await settle();
 assert.equal(d.querySelector('#metrics-from').value,'2026-12-01');
 assert.equal(d.querySelector('#metrics-to').value,'2026-12-13');
 assert.match(text(),/Funil completo · de 01\/12\/2026 a 13\/12\/2026/);
});
