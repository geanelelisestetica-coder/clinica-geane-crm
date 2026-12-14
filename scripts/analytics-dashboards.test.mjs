/* Frente C (2026-12-08) — dashboards: dicionário único, drill-down,
   oportunidades, filtros, gráficos, gestão, Luxury, ambientes,
   personalização, tema escuro e IA analítica. Dados fictícios. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {INDICATOR_DICTIONARY,answerAnalyticsQuestion,buildManagementIndicators,buildMonthlySeries,buildOpportunities,indicatorById,unifiedReceived,unifiedSales} from '../lib/indicator-dictionary.js';
import {analyticsRoute} from '../lib/analytics-route.js';

const plain=value=>JSON.parse(JSON.stringify(value));
const patient=(id,fields)=>({id,person_id:id,name:'Paciente '+id,archived:false,category_id:'active',intake:{origin:'Instagram',city:'Viçosa'},appointments:[],procedures:[],contracts:[],...fields});
const appointment=(on,status='attended')=>({id:'appt-'+on+'-'+status,scheduled_on:on,status});
const procedure=(on,key,amount=0,extra={})=>({id:'proc-'+on+'-'+key,performed_on:on,procedure_key:key,procedure_name:key,amount,status:'performed',...extra});
const commercial=(personId,sale,date='2026-11-01',extra={})=>({id:'sale-'+personId,source:'contract',personId,patient:'Paciente '+personId,date,title:'Contratação',quoted:sale,sale,...extra});
const catalog=[{id:'botox',label:'Botox'},{id:'peeling',label:'Peeling'}];

test('dicionario unico: vendas (valor) e fecharam (pessoas) tem definicoes distintas e mesma origem de venda',()=>{
 assert.equal(new Set(INDICATOR_DICTIONARY.map(row=>row.id)).size,INDICATOR_DICTIONARY.length);
 assert.equal(indicatorById('vendas').source,'financeiro');
 assert.equal(indicatorById('fecharam').source,'metricas');
 assert.notEqual(indicatorById('vendas').definition,indicatorById('fecharam').definition);
 assert.ok(indicatorById('vendas').definition.includes('commercialRows'));
 const sales=unifiedSales([commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25'),commercial('e',500,'2026-09-15')]);
 assert.deepEqual([sales.total,sales.count],[2900,3]);
 const received=unifiedReceived([{receivedOn:'2026-11-02',net:900},{receivedOn:'2026-11-03',net:null},{dueOn:'2026-11-04',net:100}]);
 assert.deepEqual([received.total,received.count],[900,2]);
});

test('oportunidades somam orcamentos em aberto, adiados e manutencoes sem contar como receita',()=>{
 const rows=[commercial('a',1200,'2026-11-01',{quoted:2000}),commercial('b',0,'2026-11-02',{quoted:800,sale:0})];
 const patients=[patient('c',{procedures:[procedure('2026-11-05','botox',500,{status:'adiado'})]})];
 const tasks=[{id:'t1',person_id:'a',patient_name:'Paciente a',status:'pending',step_key:'maintenance',scheduled_on:'2026-11-20',reason:'Manutenção'}];
 const opp=buildOpportunities({commercialRows:rows,patients,tasks});
 assert.equal(opp.openBudgets.length,2);
 assert.equal(opp.openBudgets[0].open,800);
 assert.equal(opp.postponed.length,1);
 assert.equal(opp.upcomingMaintenance.length,1);
 assert.equal(opp.total,800+800+500);
 assert.match(opp.note,/não é receita/i);
 assert.equal(unifiedSales(rows).total,1200);
});

test('gestao: retencao, churn, recorrencia e valor executado no servidor',()=>{
 const patients=[
  patient('a',{appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900),procedure('2026-11-02','peeling',300)]}),
  patient('d',{appointments:[appointment('2026-10-20')]}),
  patient('e',{category_id:'lost',appointments:[appointment('2026-09-12'),appointment('2026-10-30')],procedures:[procedure('2026-09-12','botox',500)]}),
 ];
 const rows=[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25'),commercial('e',500,'2026-09-15')];
 const mgmt=buildManagementIndicators({patients,commercialRows:rows,tasks:[{status:'sent',campaign:true,response_on:'2026-11-02'},{status:'sent',campaign:true}],cadences:[{payload:{campaign:true}}],memberships:[{status:'active',end_on:'2026-12-01'}],today:'2026-11-10'});
 assert.deepEqual([mgmt.retention.closed,mgmt.retention.returned],[3,2]);
 assert.equal(mgmt.retention.rate,2/3);
 assert.equal(mgmt.churn.rate,1/3);
 assert.equal(mgmt.recurrence.averagePerAttended,1.5);
 assert.equal(mgmt.executedValue.executed,1700);
 assert.equal(mgmt.executedValue.contracted,2900);
 assert.equal(mgmt.campaign.responseRate,1/2);
 assert.deepEqual([mgmt.clubs.active,mgmt.clubs.renewalSoon],[1,1]);
});

test('serie mensal separa vendas de recebido por mes',()=>{
 const series=buildMonthlySeries({commercialRows:[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25')],receipts:[{receivedOn:'2026-11-02',net:900},{receivedOn:'2026-10-26',net:1000}]});
 assert.deepEqual(series,[{month:'2026-10',sales:1200,received:1000},{month:'2026-11',sales:1200,received:900}]);
});

test('IA analitica responde com origem e recusa o que nao esta no dicionario; nada vai a provedor externo',async()=>{
 const context={indicators:{sales:{total:2900,count:3,rows:[{patient:'Paciente a',sale:1200,date:'2026-11-01'}]},received:{total:900,count:1},management:{retention:{rate:1/3,returned:1,closed:3},churn:{rate:0,lost:0,contacts:3},executedValue:{executed:1700,contracted:2900,ratio:1700/2900},campaign:{responseRate:0.5,responded:1,sent:2},clubs:{active:1,renewalSoon:0}},opportunities:{total:2100,openBudgets:[{patient:'Paciente a',title:'Orçamento',open:800}],postponed:[],upcomingMaintenance:[]},ticket:966.67},monthLabel:'em novembro de 2026'};
 const answer=answerAnalyticsQuestion('quanto vendemos?',context);
 assert.equal(answer.ok,true);
 assert.match(answer.answer,/2\.900/);
 assert.equal(answer.sources[0].id,'vendas');
 assert.equal(answer.table[0].Paciente,'Paciente a');
 const refused=answerAnalyticsQuestion('qual a previsão do tempo amanhã?',context);
 assert.equal(refused.ok,false);
 assert.match(refused.error,/vendas/);
 const routeSrc=await readFile('lib/analytics-route.js','utf8'),dictSrc=await readFile('lib/indicator-dictionary.js','utf8');
 for(const src of [routeSrc,dictSrc])assert.doesNotMatch(src,/fetch\(|GEMINI|generativelanguage|api\.openai|ANTHROPIC_API_KEY/);
 assert.match(await readFile('lib/relationship-ai.js','utf8'),/escolhe abertura|abertura/);
});

test('rota analytics exige login com leitura e devolve o dicionario sem banco',async()=>{
 const session={user:{id:'u1',username:'geane',name:'Geane',forcePasswordChange:false},permissions:{read:true,write:false,export:false,manage:false}};
 await assert.rejects(()=>analyticsRoute(null,'analytics-dictionary',{method:'GET'},null),/Entre com seu usuário/);
 const result=await analyticsRoute(null,'analytics-dictionary',{method:'GET'},session);
 assert.equal(result.dictionary.length,INDICATOR_DICTIONARY.length);
 assert.ok((await readFile('api/data.js','utf8')).includes("startsWith('analytics-')"));
});

const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const dashboardScript=await readFile('public/dashboard-ui.js','utf8');
function metricsSetup(){
 const dom=new JSDOM('<body></body>',{runScripts:'outside-only'}),w=dom.window;
 w.eval(metricsScript);
 return {w,metrics:w.GeaneClinicMetrics,close:()=>dom.window.close()};
}

test('metricas no navegador: membros por etapa, periodo livre e filtros derivados do estado',async t=>{
 const {metrics,close}=metricsSetup();t.after(close);
 const patients=[
  patient('a',{appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900),procedure('2026-11-02','peeling',300)]}),
  patient('b',{intake:{origin:'Indicação',city:'Viçosa'},appointments:[appointment('2026-11-08','scheduled')]}),
  patient('c',{intake:{origin:'WhatsApp',city:'São Miguel do Anta'}}),
  patient('d',{appointments:[appointment('2026-10-20')]}),
  patient('e',{intake:{origin:'',city:'São Miguel do Anta'},appointments:[appointment('2026-09-12'),appointment('2026-10-30')],procedures:[procedure('2026-09-12','botox',500)]}),
 ];
 const rows=[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25'),commercial('e',500,'2026-09-15')];
 const base={patients,commercialRows:rows,procedureCatalog:catalog,today:'2026-11-10'};
 const result=plain(metrics.buildClinicMetrics(base));
 assert.deepEqual(result.stages.map(s=>s.count),[5,4,3,3,2]);
 assert.deepEqual(result.stages[3].members.map(m=>m.personId).sort(),['a','d','e']);
 assert.deepEqual(result.topProcedures[0].members.map(m=>m.personId).sort(),['a','e']);
 assert.equal(result.management.retention.rate,2/3);
 assert.equal(result.management.executedValue.executed,1700);
 assert.equal(result.management.churn.rate,0);
 assert.equal(result.opportunities.total,0);
 assert.deepEqual(result.monthlySeries.map(r=>[r.month,r.sales]),[['2026-09',500],['2026-10',1200],['2026-11',1200]]);
 // Período livre (outubro): cada etapa pela data do evento dela —
 // sem data de cadastro ninguém entra em contatos; agendaram a/d,
 // primeiras consultas a/d, fechou d (a fechou em novembro), retorno e.
 const ranged=plain(metrics.buildClinicMetrics({...base,from:'2026-10-01',to:'2026-10-31'}));
 assert.deepEqual(ranged.stages.map(s=>s.count),[0,2,2,1,1]);
 assert.equal(ranged.stages[0].undated,5);
 // Filtro por origem e por procedimento.
 assert.deepEqual(plain(metrics.buildClinicMetrics({...base,origin:'Instagram'})).stages.map(s=>s.count),[2,2,2,2,1]);
 assert.deepEqual(plain(metrics.buildClinicMetrics({...base,procedure:'peeling'})).topProcedures.map(r=>[r.label,r.count]),[['Peeling',1]]);
 // Forma de pagamento vem dos recebimentos do financeiro.
 const receipts=[{rootId:'rev-a',paymentMethod:'Pix',receivedOn:'2026-11-02',net:1200},{rootId:'rev-d',paymentMethod:'Cartão de crédito',receivedOn:'2026-10-26',net:1200}];
 const withPay=plain(metrics.buildClinicMetrics({...base,commercialRows:[commercial('a',1200,'2026-11-01',{financeIds:['rev-a']}),commercial('d',1200,'2026-10-25',{financeIds:['rev-d']})],receipts,paymentMethod:'Pix'}));
 assert.deepEqual(withPay.topSpenders.map(r=>r.name),['Paciente a']);
 assert.deepEqual(withPay.distributions.paymentMethods.map(r=>[r.label,r.count]),[['Pix',1],['Cartão de crédito',1]]);
});

async function dashboardSetup(t){
 const dom=new JSDOM('<body><main class="main"><div id="banner"></div><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(metricsScript);w.eval(dashboardScript);
 // Fixture antigo: início da contagem semeado (padrão da tela: 14/12/2026).
 w.localStorage.setItem('geane-dashboard-prefs:geane',JSON.stringify({metricsCountingFrom:'2026-01-01'}));
 const clinical={today:'2026-11-10',patients:[
  patient('a',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900),procedure('2026-11-02','peeling',300)]}),
  patient('b',{intake:{origin:'Indicação',city:'Viçosa'},appointments:[appointment('2026-11-08','scheduled')]}),
  patient('d',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-20')]}),
 ],agenda:[],tasks:[{id:'t1',person_id:'a',patient_name:'Paciente a',status:'pending',kind:'procedure',step_key:'D7',scheduled_on:'2026-11-09',reason:'Pós Botox',can_message:true},{id:'t2',person_id:'d',patient_name:'Paciente d',status:'pending',kind:'manual',commercial:true,scheduled_on:'2026-11-10',reason:'Follow-up',can_message:true}],cadences:[],procedure_catalog:catalog};
 const finance={commercialRows:[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25')],receipts:[{rootId:'x',paymentMethod:'Pix',receivedOn:'2026-11-02',net:900}],revenue:[],expenses:[],totals:{goal:2000,sales:1200}};
 const controller=w.GeaneDashboardUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:()=>'',state:()=>({workflow:{today:'2026-11-10'},session:{user:{username:'geane',name:'Geane'}}}),
  session:()=>({user:{username:'geane',name:'Geane'}}),
  api:async action=>{if(action==='relationship-state')return plain(clinical);if(action.startsWith('finance-state'))return plain(finance);if(action==='analytics-dictionary')return {dictionary:INDICATOR_DICTIONARY};throw new Error('unknown '+action);},
  canWrite:()=>true,toast:()=>{},
 });
 t.after(()=>dom.window.close());
 return {w,d,controller,settle:()=>new Promise(r=>setTimeout(r,20))};
}

test('dashboard: funil e rankings com drill-down, graficos, gestao, oportunidades e filtros',async t=>{
 const x=await dashboardSetup(t);
 x.controller.render('metrics');
 await x.settle();
 const d=x.d;
 assert.ok(d.querySelector('[data-drill="stage:closed"]'),'funil clicavel');
 assert.ok(d.querySelector('.eh-rank'),'grafico estilo C de evolucao');
 assert.ok(d.querySelector('.eh-rank-fill[data-bar-width]'),'funil em grafico estilo C');
 assert.ok(d.querySelector('[data-metrics-period="custom"]'),'seletor de periodo');
 d.querySelector('[data-metrics-period="custom"]').click();
 assert.ok(d.querySelector('#metrics-from'),'periodo livre');
 assert.ok(d.querySelector('#metrics-procedure'),'filtro por procedimento');
 assert.ok(d.querySelector('#metrics-origin'),'filtro por origem');
 assert.ok(d.querySelector('#metrics-payment'),'filtro por forma de pagamento');
 assert.ok(d.querySelector('#analytics-question'),'pergunte aos dados');
 assert.match(d.body.textContent,/Gestão/);
 assert.match(d.body.textContent,/Oportunidades em aberto/);
 assert.match(d.body.textContent,/não é receita/);
 // Fecharam em novembro (período padrão): só a 'a' — a 'd' fechou em
 // outubro e não entra mais no número do mês.
 d.querySelector('[data-drill="stage:closed"]').click();
 assert.match(d.querySelector('.drill-panel').textContent,/Paciente a/);
 assert.doesNotMatch(d.querySelector('.drill-panel').textContent,/Paciente d/);
 d.querySelector('[data-drill="procedure:peeling"]').click();
 assert.match(d.querySelector('.drill-panel').textContent,/Peeling/);
});

test('dashboard: barra de meta no Meu dia e drill-down dos contadores',async t=>{
 const x=await dashboardSetup(t);
 x.controller.render('dashboard');
 await x.settle();
 const d=x.d;
 assert.ok(d.querySelector('.goal-progress'),'barra de progresso da meta');
 assert.ok(d.querySelector('[data-env="sistema"]'),'ambientes');
 assert.ok(d.querySelector('[data-theme-toggle]'),'tema luxury dark');
 assert.ok(d.querySelector('#day-drafts-panel'),'rascunhos genericos');
 d.querySelector('[data-day-drill="overdue"]').click();
 const panel=d.querySelector('#day-drill-panel');
 assert.equal(panel.classList.contains('hidden'),false);
 assert.match(panel.textContent,/Paciente a/);
 assert.doesNotMatch(panel.textContent,/Paciente d/);
});

test('luxury: champagne como acento, azul-marinho principal, tema escuro e ambientes',async()=>{
 const css=await readFile('public/luxury.css','utf8');
 assert.match(css,/--champagne:#c9a96a/);
 assert.match(css,/--navy:#273454/);
 assert.match(css,/luxury-dark/);
 // Tema escuro: a paleta inteira vira, não só --ink/--muted. Sem isso,
 // fundo claro + texto claro ficam invisíveis (valores do Financeiro do
 // dia, selo "Agendado" neutro, descrição das tarefas, rótulos dos
 // contadores do Meu dia).
 assert.match(css,/body\.luxury-dark\{[^}]*--surface:#1b2340/);
 assert.match(css,/body\.luxury-dark\{[^}]*--surface-muted:#10162a/);
 assert.match(css,/body\.luxury-dark\{[^}]*--wash:#10162a/);
 assert.match(css,/body\.luxury-dark\{[^}]*--navy:#f2ede3/);
 assert.match(css,/body\.luxury-dark\{[^}]*--navy-soft:#2a3352/);
 assert.match(css,/body\.luxury-dark\{[^}]*--brand-soft:#2a3352/);
 assert.match(css,/body\.luxury-dark\{[^}]*--routine-neutral-bg:#2a3352/);
 // Textos com cor fixa escura ganham versão clara no escuro.
 assert.match(css,/body\.luxury-dark \.rel-task-date/);
 assert.match(css,/body\.luxury-dark \.rel-detail-tabs \.active/);
 assert.match(css,/body\.luxury-dark \.rel-list-head \.selected/);
 // Financeiro: cartões com fundo branco fixo também viram escuros.
 assert.match(css,/body\.luxury-dark \.finance-metric/);
 assert.match(css,/body\.luxury-dark \.finance-card/);
 assert.match(css,/body\.luxury-dark \.finance-table th/);
 // Kanban no escuro: os selos de prazo têm cor escura fixa; sem versão
 // clara, o texto some sobre o fundo escuro do selo (contraste 1,6:1).
 assert.match(css,/body\.luxury-dark \.rel-board-badge\.today\{color:#6fc79a\}/);
 assert.match(css,/body\.luxury-dark \.rel-board-badge\.late\{color:#e08ba0\}/);
 assert.match(css,/body\.luxury-dark \.rel-board-badge\.upcoming\{color:#e0a458\}/);
 // Campanhas no escuro: a coluna tem fundo claro fixo com seletor de ID
 // (#campaign-section .campaign-column) e o h3 fixo do topo tem fundo
 // próprio — as regras do tema escuro precisam vencer os dois.
 assert.match(css,/body\.luxury-dark #campaign-section \.campaign-column\{background:#1b2340/);
 assert.match(css,/body\.luxury-dark \.campaign-column>h3\{background:#1b2340\}/);
 // Financeiro escuro, recebimentos: o valor de "Vencidos" usa uma cor
 // escura fixa e o botão "Registrar pagamento" usa --receivable-navy,
 // que vira claro no escuro enquanto o texto continua branco.
 assert.match(css,/body\.luxury-dark \.finance-receivable-stat\.overdue dd strong\{color:#e59aab\}/);
 assert.match(css,/body\.luxury-dark\.dense-workspace \.finance-section\.finance-receivables-view \.finance-receivable-primary\{background:#c9a96a/);
 assert.match(css,/data-dashboard-env="sistema"/);
 assert.match(css,/data-dashboard-env="crm"/);
 assert.match(css,/goal-progress/);
 assert.doesNotMatch(css,/--rose:#8e4e69/);
 const index=await readFile('public/index.html','utf8');
 assert.match(index,/luxury\.css/);
 const financeUi=await readFile('public/finance-ui.js','utf8');
 assert.match(financeUi,/finance-period-from/);
 assert.match(financeUi,/finance-period-to/);
 const deployed=await readFile('scripts/deployment-files.mjs','utf8');
 assert.match(deployed,/lib\/indicator-dictionary\.js/);
 assert.match(deployed,/lib\/analytics-route\.js/);
 assert.match(deployed,/public\/luxury\.css/);
});
