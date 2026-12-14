import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

// Início da contagem das métricas (Geane, 13/12/2026, 23:45): padrão
// 14/12/2026, editável na tela. Recorte de exibição — nenhum evento
// anterior entra nos números, qualquer que seja o período, e nenhum
// dado histórico é apagado ou alterado.
const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const dashboardScript=await readFile('public/dashboard-ui.js','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const patient=(id,fields)=>({id,person_id:id,name:'Paciente '+id,archived:false,category_id:'active',intake:{origin:'',city:''},appointments:[],procedures:[],contracts:[],...fields});
const appt=(on,status='attended')=>({id:'appt-'+on+'-'+status,scheduled_on:on,status});
const proc=(on,key,amount=0,extra={})=>({id:'proc-'+on+'-'+key,performed_on:on,procedure_key:key,procedure_name:key,amount,status:'performed',...extra});
const sale=(personId,value,date,extra={})=>({id:'sale-'+personId+'-'+date,source:'contract',personId,patient:'Paciente '+personId,date,title:'Contratação',quoted:value,sale:value,financeIds:['rev-'+personId],...extra});

const patients=[
 // Tudo antes de 14/12: não pode entrar em nenhum número.
 patient('antiga',{created_at:'2026-11-01T10:00:00Z',intake:{origin:'Google',city:'Viçosa'},appointments:[appt('2026-11-05')],procedures:[proc('2026-11-05','botox',900),proc('2026-12-10','peeling',300)]}),
 // Fronteira: primeira consulta 13/12 (fora), procedimento 18/12 (dentro).
 patient('fronteira',{created_at:'2026-12-13T10:00:00Z',intake:{origin:'Instagram',city:'Viçosa'},appointments:[appt('2026-12-13')],procedures:[proc('2026-12-13','botox',800),proc('2026-12-18','botox',500),proc('2026-12-19','peeling',0,{status:'postponed'})]}),
 // Nova completa depois de 14/12, com retorno.
 patient('nova1',{created_at:'2026-12-14T10:00:00Z',intake:{origin:'Instagram',city:'Viçosa'},appointments:[appt('2026-12-15'),appt('2026-12-20')],procedures:[proc('2026-12-15','botox',1000),proc('2026-12-20','peeling',0)]}),
 // Nova só agendada, com orçamento em aberto (fechou a venda em 16/12).
 patient('nova2',{created_at:'2026-12-16T10:00:00Z',intake:{origin:'Indicação',city:'Viçosa'},appointments:[appt('2026-12-17','scheduled')]}),
 // Perdida cadastrada depois de 14/12 (churn da contagem).
 patient('perdida',{created_at:'2026-12-15T10:00:00Z',category_id:'lost',intake:{origin:'WhatsApp',city:'Viçosa'}}),
 // Sem data de cadastro e contrato sem data: não entra no recorte.
 patient('semdata',{intake:{origin:'Google',city:'Viçosa'},contracts:[{id:'ct-semdata',data:{status:'active'}}]}),
];
const commercialRows=[
 sale('antiga',900,'2026-11-05',{quoted:2000}),
 sale('fronteira',800,'2026-12-13'),
 sale('nova1',1000,'2026-12-15'),
 sale('nova2',100,'2026-12-16',{quoted:1500}),
];
const receipts=[
 {rootId:'rev-antiga',receivedOn:'2026-12-10',net:900,paymentMethod:'Pix'},
 {rootId:'rev-nova1',receivedOn:'2026-12-15',net:1000,paymentMethod:'Pix'},
];
const tasks=[
 {status:'sent',campaign:true,scheduled_on:'2026-12-10',response_on:'2026-12-11'},
 {status:'sent',campaign:true,scheduled_on:'2026-12-16',response_on:'2026-12-17'},
 {status:'sent',campaign:true,scheduled_on:'2026-12-17'},
];
const base={patients,commercialRows,receipts,tasks,procedureCatalog:[{id:'botox',label:'Botox'},{id:'peeling',label:'Peeling'}],today:'2026-12-20',countingFrom:'2026-12-14'};

function metricsSetup(){
 const dom=new JSDOM('<body></body>',{runScripts:'outside-only'}),w=dom.window;
 w.eval(metricsScript);
 return {metrics:w.GeaneClinicMetrics,close:()=>dom.window.close()};
}

test('contando a partir de 14/12/2026: funil, rankings e origens ignoram o histórico',async t=>{
 const {metrics,close}=metricsSetup();t.after(close);
 const r=plain(metrics.buildClinicMetrics({...base,month:'2026-12'}));
 assert.deepEqual(r.period,{from:'2026-12-14',to:'2026-12-31',hasPeriod:true,countingFrom:'2026-12-14'});
 // Contatos nova1/nova2/perdida; consultas nova1/nova2; primeira
 // consulta e fechamento só nova1; retornos nova1 e fronteira (18/12).
 assert.deepEqual(r.stages.map(s=>s.count),[3,2,1,2,2]);
 assert.deepEqual(r.stages.map(s=>s.accumulated),[3,2,1,2,2]);
 assert.equal(r.stages[3].undated,1); // contrato sem data fora do recorte
 assert.deepEqual(r.topProcedures.map(row=>[row.label,row.count]),[['Botox',2],['Peeling',2]]);
 assert.deepEqual(r.topSpenders.map(row=>[row.name,row.total]),[['Paciente nova1',1000],['Paciente nova2',100]]);
 assert.deepEqual(r.origins.map(row=>[row.origin,row.count]),[['Instagram',2],['Indicação',1],['WhatsApp',1]]);
 assert.deepEqual(r.months,['2026-12']);
 assert.equal(r.totals.attendedPatients,2);
});

test('revisão do mês, gestão, gráficos e oportunidades respeitam o início',async t=>{
 const {metrics,close}=metricsSetup();t.after(close);
 const r=plain(metrics.buildClinicMetrics({...base,month:'2026-12'}));
 assert.deepEqual(
  [r.month.firstConsultations,r.month.closed,r.month.returned,r.month.attendedInMonth,r.month.proceduresInMonth,r.month.salesInMonth],
  [1,1,1,2,4,1100]);
 // Novembro inteiro fora da contagem: comparação zerada, sem vazar antiga.
 assert.deepEqual(
  [r.month.previous.firstConsultations,r.month.previous.attendedInMonth,r.month.previous.salesInMonth],
  [0,0,0]);
 assert.deepEqual(r.management.retention,{closed:1,returned:1,rate:1});
 assert.equal(r.management.churn.lost,1);
 assert.equal(r.management.churn.contacts,3);
 assert.equal(r.management.recurrence.proceduresDone,4);
 assert.equal(r.management.recurrence.attended,2);
 assert.equal(r.management.executedValue.executed,1500);
 assert.equal(r.management.executedValue.contracted,1100);
 assert.deepEqual(r.management.campaign,{sent:2,responded:1,responseRate:0.5,campaignCadences:0});
 assert.deepEqual(r.monthlySeries,[{month:'2026-12',sales:1100,received:1000}]);
 assert.deepEqual(r.distributions.paymentMethods,[{label:'Pix',count:1,total:1000}]);
 assert.deepEqual(r.opportunities.openBudgets.map(row=>row.patient),['Paciente nova2']);
 assert.deepEqual(r.opportunities.postponed.map(row=>row.patient),['Paciente fronteira']);
});

test('período maior que o recorte nunca começa antes de 14/12/2026',async t=>{
 const {metrics,close}=metricsSetup();t.after(close);
 for(const extra of [
  {from:'2026-10-01',to:'2026-12-20'},   // últimos 3 meses
  {from:'2026-07-01',to:'2026-12-20'},   // últimos 6 meses
  {from:'2026-01-01',to:'2026-12-20'},   // este ano / personalizado antigo
  {},                                    // sem período: só o início manda
 ]){
  const r=plain(metrics.buildClinicMetrics({...base,...extra}));
  assert.equal(r.period.from,'2026-12-14');
  assert.deepEqual(r.stages.map(s=>s.count),[3,2,1,2,2]);
  assert.deepEqual(r.topSpenders.map(row=>row.name),['Paciente nova1','Paciente nova2']);
 }
 // Mês anterior ao início: zeros, sem vazar novembro.
 const nov=plain(metrics.buildClinicMetrics({...base,month:'2026-11'}));
 assert.deepEqual(nov.stages.map(s=>s.count),[0,0,0,0,0]);
 assert.equal(nov.month.salesInMonth,0);
 // Sem countingFrom, o histórico continua lá (nada foi apagado).
 const vida=plain(metrics.buildClinicMetrics({...base,countingFrom:null,month:'2026-12'}));
 assert.equal(vida.period.countingFrom,null);
 assert.ok(vida.stages[0].count>3);
 assert.ok(vida.topSpenders.some(row=>row.name==='Paciente fronteira'));
});

async function dashboardSetup(t){
 const dom=new JSDOM('<body><main class="main"><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(metricsScript);w.eval(dashboardScript);
 const clinical={today:'2026-12-20',patients:plain(patients),agenda:[],tasks:plain(tasks),procedure_catalog:base.procedureCatalog};
 const finance={commercialRows:plain(commercialRows),receipts:plain(receipts),receivables:[],totals:{}};
 const controller=w.GeaneDashboardUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:()=>'',state:()=>({workflow:{today:'2026-12-20'}}),
  api:async action=>{if(action==='relationship-state')return plain(clinical);if(action.startsWith('finance-state'))return plain(finance);throw new Error('unknown '+action);},
  canWrite:()=>true,toast:()=>{},
 });
 controller.render('metrics');
 await new Promise(resolve=>setTimeout(resolve,20));
 t.after(()=>dom.window.close());
 return {w,d,controller,settle:()=>new Promise(resolve=>setTimeout(resolve,0))};
}
const funnelNumbers=d=>[...d.querySelectorAll('.metrics-funnel .day-metric strong')].map(node=>node.textContent);

test('tela mostra contando a partir de 14/12/2026 por padrão e a data é editável com Salvo',async t=>{
 const x=await dashboardSetup(t),d=x.d;
 const text=()=>d.querySelector('#routine-metrics').textContent;
 assert.match(text(),/Contando a partir de 14\/12\/2026/);
 assert.equal(d.querySelector('#metrics-counting-from').value,'2026-12-14');
 assert.deepEqual(funnelNumbers(d),['3','2','1','2','2']);
 assert.match(text(),/Gestão · contando a partir de 14\/12\/2026/);
 assert.doesNotMatch(text(),/vida toda/);
 // Períodos maiores continuam dentro do recorte.
 d.querySelector('[data-metrics-period="year"]').click();await x.settle();
 assert.deepEqual(funnelNumbers(d),['3','2','1','2','2']);
 d.querySelector('[data-metrics-period="custom"]').click();await x.settle();
 const from=d.querySelector('#metrics-from');from.value='2026-01-01';
 from.dispatchEvent(new x.w.Event('change',{bubbles:true}));await x.settle();
 assert.deepEqual(funnelNumbers(d),['3','2','1','2','2']);
 assert.match(text(),/contando a partir de 14\/12\/2026/);
 // Editar a data: salva, mostra Salvo ✓ e os números acompanham.
 const input=d.querySelector('#metrics-counting-from');
 input.value='2026-12-01';
 input.dispatchEvent(new x.w.Event('change',{bubbles:true}));await x.settle();
 assert.match(text(),/Contando a partir de 01\/12\/2026/);
 assert.match(d.querySelector('#metrics-counting-saved').textContent,/Salvo ✓/);
 assert.ok(funnelNumbers(d).map(Number)[0]>3);
 const saved=JSON.parse(x.w.localStorage.getItem('geane-dashboard-prefs:default'));
 assert.equal(saved.metricsCountingFrom,'2026-12-01');
});
