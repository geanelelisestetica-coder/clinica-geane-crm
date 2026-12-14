import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const dashboardScript=await readFile('public/dashboard-ui.js','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const patient=(id,fields)=>({id,person_id:id,name:'Paciente '+id,archived:false,category_id:'active',intake:{origin:'',city:''},appointments:[],procedures:[],contracts:[],...fields});
const appointment=(on,status='attended')=>({id:'appt-'+on+'-'+status,scheduled_on:on,status});
const procedure=(on,key,amount=0)=>({id:'proc-'+on+'-'+key,performed_on:on,procedure_key:key,procedure_name:key,amount,status:'performed'});
const commercial=(personId,sale,date)=>({id:'sale-'+personId,source:'contract',personId,patient:'Paciente '+personId,date,title:'Contratação',quoted:sale,sale});

async function setup(t){
 const dom=new JSDOM('<body><main class="main"><div id="banner"></div><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span></body>',{runScripts:'outside-only',url:'https://clinica-geane.vercel.app/'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(metricsScript);w.eval(dashboardScript);
 // Fixture antigo: início da contagem semeado antes dos eventos fictícios
 // (o padrão da tela é 14/12/2026 — ver metricas-inicio-contagem.test).
 w.localStorage.setItem('geane-dashboard-prefs:default',JSON.stringify({metricsCountingFrom:'2026-01-01'}));
 const clinical={today:'2026-11-10',patients:[
  patient('a',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-05')],procedures:[procedure('2026-10-05','botox',900),procedure('2026-11-02','peeling',300)]}),
  patient('b',{intake:{origin:'Indicação',city:'Viçosa'},appointments:[appointment('2026-11-08','scheduled')]}),
  patient('c',{intake:{origin:'WhatsApp',city:'São Miguel do Anta'}}),
  patient('d',{intake:{origin:'Instagram',city:'Viçosa'},appointments:[appointment('2026-10-20')]}),
  patient('e',{intake:{origin:'',city:'São Miguel do Anta'},appointments:[appointment('2026-09-12'),appointment('2026-10-30')],procedures:[procedure('2026-09-12','botox',500)]}),
  patient('g',{intake:{origin:'Google',city:'Viçosa'},appointments:[appointment('2026-11-03')],procedures:[procedure('2026-11-03','botox',1500)]}),
 ],agenda:[],tasks:[],procedure_catalog:[{id:'botox',label:'Botox'},{id:'peeling',label:'Peeling'}]};
 const finance={commercialRows:[commercial('a',1200,'2026-11-01'),commercial('d',1200,'2026-10-25'),commercial('e',500,'2026-09-15'),commercial('g',1500,'2026-11-04')],totals:{}};
 const controller=w.GeaneDashboardUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:()=>'',state:()=>({workflow:{today:'2026-11-10'}}),
  api:async action=>{if(action==='relationship-state')return plain(clinical);if(action.startsWith('finance-state'))return plain(finance);throw new Error('unknown '+action);},
  canWrite:()=>true,
 });
 controller.render('metrics');
 await new Promise(resolve=>setTimeout(resolve,20));
 t.after(()=>dom.window.close());
 return {w,d,controller,settle:()=>new Promise(resolve=>setTimeout(resolve,0))};
}

test('tela de metricas mostra funil, revisao do mes e listas do periodo',async t=>{
 const x=await setup(t);
 assert.equal(x.d.querySelector('#page-title').textContent,'Métricas');
 // Funil de novembro pela data do evento de cada etapa (13/12/2026):
 // ninguém tem data de cadastro no fictício (contatos 0 + aviso de sem
 // data), agendaram b/g, primeira consulta g, fecharam a/g, retorno a.
 const funnel=[...x.d.querySelectorAll('.metrics-funnel .day-metric strong')].map(node=>node.textContent);
 assert.deepEqual(funnel,['0','2','1','2','1']);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Funil completo · em novembro de 2026/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Revisão de novembro de 2026/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Vendas no mês/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/2\.700,00/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Paciente g/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Google/);
 const selectMonth=()=>x.d.querySelector('#routine-metrics-month');
 const select=selectMonth();
 assert(select);
 assert.equal(select.value,'2026-11');
 select.value='2026-10';select.dispatchEvent(new x.w.Event('change',{bubbles:true}));await x.settle();
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Revisão de outubro de 2026/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/1\.200,00/);
 // Sem opção "Todo o período" escondida no seletor de mês: o período
 // é sempre um dos cinco botões, escrito na tela.
 assert.equal(x.d.querySelector('#routine-metrics-month option[value="all"]'),null);
 x.d.querySelector('[data-metrics-period="3m"]').click();await x.settle();
 assert.doesNotMatch(x.d.querySelector('#routine-metrics').textContent,/Revisão de/);
 assert.match(x.d.querySelector('#routine-metrics').textContent,/Funil completo · nos últimos 3 meses/);
});

test('tela de metricas sem dados mostra zeros e nao quebra',async t=>{
 const dom=new JSDOM('<body><main class="main"><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span></body>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 w.eval(metricsScript);w.eval(dashboardScript);
 const controller=w.GeaneDashboardUI.install({esc:value=>String(value??''),icon:()=>'',state:()=>({workflow:{today:'2026-11-10'}}),api:async action=>{if(action==='relationship-state')return {today:'2026-11-10',patients:[],agenda:[],tasks:[],procedure_catalog:[]};if(action.startsWith('finance-state'))return {commercialRows:[],totals:{}};throw new Error('unknown');},canWrite:()=>true});
 controller.render('metrics');
 await new Promise(resolve=>setTimeout(resolve,20));
 t.after(()=>dom.window.close());
 assert.match(d.querySelector('#routine-metrics').textContent,/Funil completo/);
 assert.match(d.querySelector('#routine-metrics').textContent,/Nenhum procedimento realizado em novembro de 2026/);
});
