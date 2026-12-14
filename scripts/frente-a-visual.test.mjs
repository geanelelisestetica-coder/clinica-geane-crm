/* Frente A (13/12/2026) — Terroso Acolhedor, Início enxuto e Gestão
   Financeiro/Métricas/Precificação com período e gráficos estilo C.
   Dados 100% fictícios, só na prévia isolada. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const dashboardScript=await readFile('public/dashboard-ui.js','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const patient=(id,fields={})=>({id,person_id:id,name:'Paciente '+id,phone:'31999990001',archived:false,category_id:'active',intake:{origin:'Instagram',city:'Viçosa'},appointments:[],procedures:[],contracts:[],...fields});
const procedure=(on,key,amount=0)=>({id:'proc-'+on+'-'+key,performed_on:on,procedure_key:key,procedure_name:key,amount,status:'performed'});
const commercial=(personId,sale,date)=>({id:'sale-'+personId+'-'+date,source:'contract',personId,patient:'Paciente '+personId,date,title:'Contratação',quoted:sale,sale});

async function setup(t){
 const dom=new JSDOM('<body class="dense-workspace"><main class="main"><div id="banner"></div><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span><button id="alerts-bell"></button></body>',{runScripts:'outside-only',url:'https://previa.local/'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(metricsScript);w.eval(dashboardScript);
 const clinical={today:'2026-12-14',patients:[
  patient('aniversariante',{name:'Camila Rodrigues Ferreira',birthDate:'1990-12-14',phone:'31999990002'}),
  patient('pos',{name:'Larissa Martins Oliveira',procedures:[procedure('2026-12-13','botox',900)]}),
  patient('confirmar',{name:'Ana Helena Costa'}),
  patient('amanha',{name:'Gabrielly Ferreira Lima'}),
  patient('antiga',{name:'Paciente Antiga',procedures:[procedure('2026-10-05','botox',900)]}),
 ],agenda:[
  {id:'a1',personId:'confirmar',patient:'Ana Helena Costa',title:'Microagulhamento',on:'2026-12-14',time:'15:00',status:'scheduled',kind:'appointment'},
  {id:'a2',personId:'aniversariante',patient:'Camila Rodrigues Ferreira',title:'Preenchimento',on:'2026-12-14',time:'10:00',status:'confirmed',kind:'appointment'},
  {id:'a3',personId:'amanha',patient:'Gabrielly Ferreira Lima',title:'Lábios e botox',on:'2026-12-15',time:'14:00',status:'scheduled',kind:'appointment'},
  {id:'a4',personId:'pos',patient:'Larissa Martins Oliveira',title:'Retorno',on:'2026-12-15',time:'09:00',status:'confirmed',kind:'appointment'},
 ],tasks:[
  {id:'t1',person_id:'antiga',patient_name:'Paciente Antiga',phone:'31999990003',status:'pending',kind:'procedure',step_key:'D7',scheduled_on:'2026-12-14',display_name:'Botox · 7 dias depois · perguntar como está',can_message:true},
 ],procedure_catalog:[{id:'botox',label:'Botox'},{id:'peeling',label:'Peeling'}]};
 const finance={commercialRows:[commercial('pos',1200,'2026-12-10'),commercial('antiga',5000,'2026-10-20')],
  receipts:[{rootId:'r1',paymentMethod:'Pix',receivedOn:'2026-12-14',net:1990},{rootId:'r2',paymentMethod:'Pix',receivedOn:'2026-12-10',net:1200}],
  receivables:[
   {id:'rec1',status:'received',receivedOn:'2026-12-14',receivedNet:1990,gross:1990},
   {id:'rec2',status:'open',dueOn:'2026-12-14',origin:'patient',gross:850},
  ],revenue:[],expenses:[],installments:[],totals:{}};
 const controller=w.GeaneDashboardUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:name=>'<svg data-icon="'+name+'"></svg>',state:()=>({workflow:{today:'2026-12-14'}}),
  api:async action=>{if(action==='relationship-state')return plain(clinical);if(action.startsWith('finance-state'))return plain(finance);throw new Error('unknown '+action);},
  canWrite:()=>true,toast:()=>{},
 });
 t.after(()=>dom.window.close());
 return {w,d,controller,settle:()=>new Promise(resolve=>setTimeout(resolve,20))};
}

test('início enxuto: atendimentos, lembretes agrupados e faturamento do dia, sem resumo/KPIs',async t=>{
 const x=await setup(t);x.controller.render('dashboard');await x.settle();
 const d=x.d,home=d.querySelector('#routine-today');
 assert.ok(home);
 assert.equal(d.querySelector('#eh-kpis'),null);
 assert.equal(d.querySelector('#eh-attention-panel'),null);
 assert.equal(d.querySelector('#eh-mgmt-panel'),null);
 assert.doesNotMatch(home.textContent,/Resumo da gestão|Precisa da sua atenção|sessões pagas a executar/i);
 const order=[...home.children].map(node=>node.id||node.className);
 assert.ok(order.indexOf('day-agenda-panel')<order.indexOf('eh-reminders-panel'));
 assert.ok(order.indexOf('eh-reminders-panel')<order.indexOf('eh-day-total'));
 // Atendimentos de hoje com nome inteiro e status só pela cor.
 assert.match(d.querySelector('#day-agenda-panel').textContent,/2 atendimentos · primeiro às 10:00, último às 15:00/);
 const rows=[...d.querySelectorAll('.eh-agenda-row')];
 assert.equal(rows.length,2);
 assert.equal(rows[0].dataset.tone,'success');
 assert.equal(rows[1].dataset.tone,'warning');
 assert.doesNotMatch(rows[0].textContent,/Confirmado/);
 assert.match(rows[0].getAttribute('aria-label'),/Confirmado/);
 // Lembretes agrupados, derivados dos dados carregados.
 const groups=[...d.querySelectorAll('.eh-reminder-group')];
 assert.deepEqual(groups.map(group=>group.querySelector('h3').textContent.replace(/\d+$/,'')),['Aniversário','Pós-procedimento','Confirmação de agenda']);
 assert.match(groups[0].textContent,/Camila Rodrigues Ferreira/);
 assert.match(groups[0].textContent,/Aniversário hoje/);
 assert.match(groups[1].textContent,/Larissa Martins Oliveira/);
 assert.match(groups[1].textContent,/D\+1 · Botox/);
 assert.match(groups[1].textContent,/Paciente Antiga/);
 assert.match(groups[2].textContent,/Ana Helena Costa/);
 assert.match(groups[2].textContent,/Confirmar hoje às 15:00/);
 assert.match(groups[2].textContent,/Gabrielly Ferreira Lima/);
 assert.match(groups[2].textContent,/Confirmar amanhã às 14:00/);
 assert.doesNotMatch(groups[2].textContent,/Retorno/);
 const wa=[...d.querySelectorAll('.eh-reminder-row a.btn-wa')];
 assert.ok(wa.length>=4);
 assert.ok(wa.every(link=>link.href.startsWith('https://wa.me/55')));
 // Faturamento do dia = recebido hoje + a receber hoje.
 const total=d.querySelector('#eh-day-total').textContent;
 assert.match(total,/Faturamento do dia/);
 assert.match(total,/2\.840,00/);
 assert.match(total,/Recebido hoje: R\$\s*1\.990,00/);
 assert.match(total,/a receber hoje: R\$\s*850,00/);
});

test('métricas: seletor este mês/3 meses/6 meses/ano/personalizado afeta KPIs e gráficos estilo C',async t=>{
 const x=await setup(t);x.controller.render('metrics');await x.settle();
 const d=x.d;
 const tabs=[...d.querySelectorAll('[data-metrics-period]')];
 assert.deepEqual(tabs.map(tab=>tab.textContent),['Este mês','Últimos 3 meses','Últimos 6 meses','Este ano','Personalizado']);
 assert.equal(d.querySelector('[data-metrics-period="month"]').getAttribute('aria-pressed'),'true');
 // Mês atual: só a venda de dezembro entra no KPI.
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/vendas em dezembro de 2026/);
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/1\.200,00/);
 assert.doesNotMatch(d.querySelector('.eh-metrics-kpis').textContent,/6\.200,00/);
 // Gráficos estilo C: barra horizontal com valor e percentual à direita.
 const lines=[...d.querySelectorAll('.eh-rank-line')];
 assert.ok(lines.length>0);
 assert.ok(lines.some(line=>/dez\/26/.test(line.textContent)&&/%/.test(line.textContent)));
 assert.ok(d.querySelector('.eh-rank-fill[data-bar-width]'));
 assert.equal(d.querySelector('.lux-chart'),null);
 assert.equal(d.querySelector('.lux-funnel'),null);
 // Ano: a venda de outubro entra.
 d.querySelector('[data-metrics-period="year"]').click();await x.settle();
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/em 2026 \(de janeiro até hoje\)/);
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/6\.200,00/);
 // Últimos 3 meses: outubro e dezembro entram, com o período escrito.
 d.querySelector('[data-metrics-period="3m"]').click();await x.settle();
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/últimos 3 meses/);
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/6\.200,00/);
 // Personalizado: de/até aparecem e recortam outubro.
 d.querySelector('[data-metrics-period="custom"]').click();await x.settle();
 const from=d.querySelector('#metrics-from'),to=d.querySelector('#metrics-to');
 assert.ok(from&&to);
 from.value='2026-10-01';from.dispatchEvent(new x.w.Event('change',{bubbles:true}));await x.settle();
 d.querySelector('#metrics-to').value='2026-10-31';
 d.querySelector('#metrics-to').dispatchEvent(new x.w.Event('change',{bubbles:true}));await x.settle();
 assert.match(d.querySelector('.eh-metrics-kpis').textContent,/5\.000,00/);
 assert.match(d.querySelector('#routine-metrics').textContent,/Procedimentos mais feitos/);
});

test('gestão abre no Financeiro, nesta ordem: Financeiro, Métricas, Precificação',async()=>{
 const app=await readFile('public/app.js','utf8');
 assert.ok(app.includes("[['financeiro','Financeiro'],['metricas','Métricas'],['precificacao','Precificação']]"));
 assert.ok(app.includes("return 'financeiro'"));
});

test('visual Terroso Acolhedor: identidade, botões, alertas, toast, loading e orçamento compacto',async()=>{
 const css=await readFile('public/estetikhub.css','utf8');
 assert.match(css,/--brown:#51463C/);
 assert.match(css,/#D4AF72/);
 assert.match(css,/\.btn\.btn-wa[^}]*background:var\(--wa\)/);
 assert.match(css,/--wa:#1FA855/);
 assert.match(css,/\.toast\{background:var\(--ok\)/);
 assert.match(css,/eh-lotus-pulse/);
 assert.match(css,/eh-skeleton/);
 assert.match(css,/\.eh-rank-track\{[^}]*background:#F3EAD9/);
 assert.match(css,/\.gestao-tabs button\[aria-pressed="true"\]\{background:var\(--brown\)/);
 assert.match(css,/chart-proposal-form \.btn/);
 assert.match(css,/overflow-wrap:anywhere/);
});
