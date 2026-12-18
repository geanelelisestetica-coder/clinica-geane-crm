// Frente B (13/12/2026) — kanban com vários cartões/contador, aba
// Aniversariantes do mês com crédito do Clube do Botox e Planos de
// Recorrência com número de pacientes em destaque. Só dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildRelationshipState} from '../lib/relationship-engine.js';

const libScript=await readFile('public/relationship-lib.js','utf8');
const uiScript=await readFile('public/relationship-ui.js','utf8');
const css=await readFile('public/relationship.css','utf8');
const libDom=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'});
libDom.window.eval(libScript);
const Lib=libDom.window.GeaneRelationshipLib;
const plain=value=>JSON.parse(JSON.stringify(value)); // arrays do jsdom são de outro realm

const catalog=[
 {id:'club-botox-2x',data:{name:'Glow 365 · 2 aplicações no ano',type:'annual-club',clubKind:'botox',sessions:2,price:1740,monthlyPrice:145,
  benefits:{birthdayCredit:{amount:200,validity:'birthday-month',excludedProcedures:['limpeza de pele']}}}},
 {id:'club-botox-3x',data:{name:'Glow 365 · 3 aplicações no ano',classification:'plano-recorrencia',clubKind:'botox',sessions:3,price:2520,monthlyPrice:210}},
 {id:'club-skin',data:{name:'Pele em Dia · 12 sessões',classification:'plano-de-recorrencia',clubKind:'skin',sessions:12,price:3240,monthlyPrice:270}},
 {id:'limpeza',data:{name:'Limpeza de pele',classification:'avulso',price:210}},
];
const member=(kind,sessionsTotal,planLabel)=>({id:kind,kind,name:kind==='botox'?'Clube do Botox':'Clube da Pele em Dia',sessionsTotal,sessionsDone:1,planLabel,startOn:'2026-01-10',endOn:'2027-01-10',entryId:'contrato-1'});
const patients=[
 {id:'p-ana',name:'Ana Helena Costa Fictícia',phone:'31987650001',birth_date:'1990-12-14',club_memberships:[member('botox',2,'2 aplicações')]},
 {id:'p-bia',name:'Beatriz Almeida Costa Fictícia',phone:'31987650002',birth_date:'1985-12-03',club_memberships:[]},
 {id:'p-camila',name:'Camila Ribeiro Fictícia',phone:'31987650003',birth_date:'1992-01-20',club_memberships:[member('skin',12,'12 sessões')]},
 {id:'p-duda',name:'Duda Sem Nascimento Fictícia',phone:'31987650004',birth_date:null,club_memberships:[member('skin',12,'12 sessões')]},
 {id:'p-elisa',name:'Elisa Martins Fictícia',phone:'',birth_date:'1988-12-27',club_memberships:[member('botox',3,'3 aplicações')]},
 {id:'p-arq',name:'Arquivada Fictícia',phone:'31987650006',birth_date:'1991-12-14',archived:true,club_memberships:[]},
];

test('regra do crédito: padrão R$ 200/mês do aniversário/menos limpeza, e leitura dos Benefícios do plano',()=>{
 assert.deepEqual(plain(Lib.birthdayCreditRule([])),{amount:200,validity:'birthday-month',excluded:['limpeza de pele'],source:'default'});
 assert.equal(Lib.birthdayCreditRule(catalog).amount,200);
 assert.equal(Lib.birthdayCreditRule(catalog).source,'plan-benefits');
 const custom=[{id:'glow',data:{name:'Glow 365',classification:'plano-recorrencia',clubKind:'botox',
  beneficios:{creditoAniversario:{valor:250,validade:'mes-do-aniversario',procedimentosExcluidos:[]}}}}];
 assert.deepEqual(plain(Lib.birthdayCreditRule(custom)),{amount:250,validity:'mes-do-aniversario',excluded:[],source:'plan-benefits'});
 // Procedimento avulso nunca vira plano nem define a regra.
 assert.equal(Lib.isRecurrencePlanItem(catalog[3]),false);
 assert.equal(Lib.isRecurrencePlanItem(catalog[1]),true);
});

test('aniversariantes derivam da data de nascimento, por dia, sem inventar quem não tem data',()=>{
 const dez=Lib.birthdaysForMonth(patients,2026,12,'2026-12-14');
 assert.deepEqual(plain(dez.rows.map(row=>[row.day,row.patient.id,row.diffDays,row.botoxClub])),[
  [3,'p-bia',-11,false],[14,'p-ana',0,true],[27,'p-elisa',13,true],
 ]);
 assert.equal(dez.withoutBirthDate,1);
 assert.equal(dez.withBirthDate,4); // arquivada fora
 const jan=Lib.birthdaysForMonth(patients,2027,1,'2026-12-14');
 assert.deepEqual(plain(jan.rows.map(row=>row.patient.id)),['p-camila']);
 const bissexto=Lib.birthdaysForMonth([{id:'p29',name:'Nove Fictícia',birth_date:'2000-02-29'}],2027,2,'2027-02-01');
 assert.equal(bissexto.rows[0].day,28);
 assert.equal(bissexto.rows[0].adjusted,true);
 const invalida=Lib.birthdaysForMonth([{id:'px',name:'X Fictícia',birth_date:'1990-02-30'}],2026,2,'2026-02-01');
 assert.equal(invalida.rows.length,0);
 assert.equal(invalida.withoutBirthDate,1);
});

test('planos puxam do catálogo classificado e contam pacientes dos clubes atuais',()=>{
 const plans=Lib.recurrencePlans(catalog,patients);
 assert.deepEqual(plain(plans.map(plan=>[plan.kind,plan.title,plan.patients])),[
  ['botox','Glow 365 · Clube do Botox',2],
  ['skin','Clube da Pele em Dia',2],
 ]);
 assert.deepEqual(plain(plans[0].variants.map(v=>[v.name,v.patients])),[
  ['Glow 365 · 2 aplicações no ano',1],
  ['Glow 365 · 3 aplicações no ano',1],
 ]);
 assert.deepEqual(plain(plans[1].variants.map(v=>[v.name,v.patients])),[['Pele em Dia · 12 sessões',2]]);
 // Sem catálogo classificado, a contagem continua real pelas memberships.
 const semCatalogo=Lib.recurrencePlans([],patients);
 assert.deepEqual(plain(semCatalogo.map(plan=>[plan.kind,plan.patients])),[['botox',2],['skin',2]]);
 assert.equal(semCatalogo[0].fromCatalog,false);
});

test('motor expõe birth_date da ficha (identity) e null sem cadastro',()=>{
 const state=buildRelationshipState({
  people:[{id:'p1',name:'Ana Fictícia'},{id:'p2',name:'Bia Fictícia'}],
  records:[],profiles:[],procedures:[],quotes:[],cadences:[],tasks:[],events:[],appointments:[],
  chartActivities:[
   {id:'i1',person_id:'p1',kind:'identity',data:{birthDate:'1990-12-14'}},
   {id:'i2',person_id:'p1',kind:'identity',archived:true,data:{birthDate:'1980-01-01'}},
  ],
  installments:[],clinicCatalog:catalog,
 },'2026-12-14');
 assert.equal(state.patients.find(p=>p.id==='p1').birth_date,'1990-12-14');
 assert.equal(state.patients.find(p=>p.id==='p2').birth_date,null);
});

async function setup(t){
 const dom=new JSDOM('<!doctype html><body><div id="records-section"></div><button id="new-record"></button><button id="export"></button><h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p><div id="toast" class="hidden"></div></body>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 w.confirm=()=>true;
 w.eval(libScript);w.eval(uiScript);
 const stages=[
  {id:'new',label:'Novo lead',action:'Responder em até 1 hora'},
  {id:'active',label:'Pacientes ativos',action:'Cuidar do retorno e do clube'},
 ];
 const boardPatients=patients.filter(p=>!p.archived).map((p,index)=>({
  ...p,badges:[],next_task:null,interest:'Botox',
  crm_stage:{...(index<3?stages[0]:stages[1]),reason:'Fictício'},
 }));
 const state={today:'2026-12-14',stages,patients:boardPatients,tasks:[],groups:{},counts:{},
  categories:[],procedure_catalog:[],clinic_catalog:catalog};
 let ui;
 d.addEventListener('click',event=>{const b=event.target.closest('[data-view]');if(b)ui.render(b.dataset.view);});
 ui=w.GeaneRelationshipUI.install({
  esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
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

test('kanban: vários cartões por coluna, contador de pacientes e aba de aniversariantes ao lado',async t=>{
 const {d,ui}=await setup(t);
 ui.render('relationship-board');await ui.refresh();
 const columns=[...d.querySelectorAll('.rel-crm-column')];
 assert.equal(columns.length,2);
 assert.equal(columns[0].querySelectorAll('.rel-board-card').length,3);
 assert.equal(columns[1].querySelectorAll('.rel-board-card').length,2);
 assert.match(columns[0].querySelector('.rel-board-count').textContent,/3 pacientes/);
 assert.match(columns[1].querySelector('.rel-board-count').textContent,/2 pacientes/);
 const tabs=[...d.querySelectorAll('.routine-context-nav button')].map(b=>b.textContent);
 assert.deepEqual(tabs,['Contatos','Pós-procedimento','Kanban','Aniversariantes do mês','Campanhas','Regras']);
 // Rolagem própria por coluna continua no CSS.
 assert.match(css,/\.rel-crm-cards\{[^}]*overflow-y:auto/);
});

test('aba Aniversariantes: lista por dia, selo dourado do clube, WhatsApp verde e seletor de mês',async t=>{
 const {d,ui}=await setup(t);
 ui.render('relationship-board');await ui.refresh();
 d.querySelector('[data-view="relationship-birthdays"]').click();await ui.refresh();
 const rows=[...d.querySelectorAll('.rel-bday')];
 assert.equal(rows.length,3);
 assert.match(rows[0].textContent,/Beatriz Almeida Costa Fictícia/);
 assert.match(rows[0].textContent,/já passou/);
 assert.match(rows[1].textContent,/Ana Helena Costa Fictícia/);
 assert.match(rows[1].textContent,/Aniversário hoje, 14 de dezembro/);
 assert.match(rows[1].querySelector('.rel-seal-gold').textContent,/Clube do Botox · R\$\s200,00 de crédito · válido em dezembro/);
 assert.match(rows[1].textContent,/crédito válido até 31\/12, exceto limpeza de pele/);
 const wa=rows[1].querySelector('a.rel-wa-btn');
 assert.ok(wa);assert.match(wa.getAttribute('href'),/^https:\/\/wa\.me\/5531987650001\?text=/);
 assert.match(decodeURIComponent(wa.getAttribute('href')),/R\$\s200,00 de crédito/);
 assert.match(rows[2].textContent,/Sem telefone/);
 assert.match(d.querySelector('.rel-bday-rule').textContent,/menos limpeza de pele/);
 assert.match(d.body.textContent,/1 ficha ativa ainda não tem data de nascimento/);
 // Seletor de mês: próximo mês mostra a Camila (janeiro).
 d.querySelector('[data-rel-birthday-month="2027-01"]').click();
 const jan=[...d.querySelectorAll('.rel-bday')];
 assert.equal(jan.length,1);
 assert.match(jan[0].textContent,/Camila Ribeiro Fictícia/);
 assert.equal(jan[0].querySelector('.rel-seal-gold'),null);
});

test('Planos de Recorrência: pacientes em destaque, cuidado de 1 ano, sem sessões a executar nem atalho de Precificação',async t=>{
 const {d,ui}=await setup(t);
 ui.render('relationship-clubs');await ui.refresh();
 await new Promise(resolve=>setTimeout(resolve,0));
 const sections=[...d.querySelectorAll('.rel-plan-section')];
 assert.equal(sections.length,2);
 assert.match(sections[0].textContent,/Glow 365 · Clube do Botox/);
 assert.equal(sections[0].querySelector('.rel-plan-bigcount-n').textContent,'2');
 assert.match(sections[0].textContent,/pacientes fazem parte/);
 assert.match(sections[0].textContent,/Cuidado planejado por 1 ano: botox/);
 assert.match(sections[1].textContent,/Clube da Pele em Dia/);
 assert.match(sections[1].textContent,/Cuidado planejado por 1 ano: pele/);
 assert.match(sections[0].textContent,/Glow 365 · 2 aplicações no ano/);
 const text=d.querySelector('#relationship-section').textContent;
 assert.doesNotMatch(text,/sessões a executar|sessões realizadas|Precificação/);
 assert.equal(d.querySelector('#relationship-section [data-view="gestao"]'),null);
});
