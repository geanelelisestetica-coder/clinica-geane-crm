/* Lembretes de mensagens em dias úteis (decisão da Geane, 13/12/2026):
   confirmação e aniversário antecipam para o dia útil anterior;
   pós-procedimento empurra para o próximo dia útil; sábado, domingo e
   feriado não pedem envio. Dados 100% fictícios. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const metricsScript=await readFile('public/clinic-metrics.js','utf8');
const dashboardScript=await readFile('public/dashboard-ui.js','utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const patient=(id,fields={})=>({id,person_id:id,name:'Paciente '+id,phone:'31999990001',archived:false,category_id:'active',intake:{origin:'Instagram',city:'Viçosa'},appointments:[],procedures:[],contracts:[],...fields});
const procedure=(on,key='botox')=>({id:'proc-'+on+'-'+key,performed_on:on,procedure_key:key,procedure_name:key,amount:0,status:'performed'});
const appointment=(id,personId,name,on,time='10:00')=>({id,personId,patient:name,title:'Botox',on,time,status:'scheduled',kind:'appointment'});

async function remindersOn(t,today,{patients=[],agenda=[],tasks=[],settings=null}={}){
 const dom=new JSDOM('<body class="dense-workspace"><main class="main"><div id="banner"></div><section class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div></section><section id="records-section"></section></main><span id="breadcrumb"></span><button id="alerts-bell"></button></body>',{runScripts:'outside-only',url:'https://previa.local/'});
 const w=dom.window,d=w.document;w.structuredClone=structuredClone;
 if(settings)w.localStorage.setItem('geane-agenda-settings',JSON.stringify(settings));
 w.eval(metricsScript);w.eval(dashboardScript);
 const clinical={today,patients,agenda,tasks,procedure_catalog:[{id:'botox',label:'Botox'},{id:'peeling',label:'Peeling'}]};
 const finance={commercialRows:[],receipts:[],receivables:[],revenue:[],expenses:[],installments:[],totals:{}};
 const controller=w.GeaneDashboardUI.install({
  esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  icon:name=>'<svg data-icon="'+name+'"></svg>',state:()=>({workflow:{today}}),
  api:async action=>{if(action==='relationship-state')return plain(clinical);if(action.startsWith('finance-state'))return plain(finance);throw new Error('unknown '+action);},
  canWrite:()=>true,toast:()=>{},
 });
 t.after(()=>dom.window.close());
 controller.render('dashboard');
 await new Promise(resolve=>setTimeout(resolve,20));
 const groups=[...d.querySelectorAll('.eh-reminder-group')];
 return {aniversario:groups[0]?.textContent||'',pos:groups[1]?.textContent||'',confirmacao:groups[2]?.textContent||'',
  panel:d.querySelector('#eh-reminders-panel')?.textContent||''};
}

test('sexta confirma a segunda e antecipa aniversário do fim de semana',async t=>{
 const x=await remindersOn(t,'2026-12-18',{ // sexta-feira
  patients:[
   patient('segunda',{name:'Paciente Segunda'}),
   patient('terca',{name:'Paciente Terca'}),
   patient('domingo',{name:'Aniversario Domingo',birthDate:'1990-12-20'}),
   patient('sabado',{name:'Aniversario Sabado',birthDate:'1990-12-19'}),
   patient('pos',{name:'Pos Quinta',procedures:[procedure('2026-12-17')]}),
  ],
  agenda:[
   appointment('a1','segunda','Paciente Segunda','2026-12-21','09:00'),
   appointment('a2','terca','Paciente Terca','2026-12-22','09:00'),
  ]});
 assert.match(x.confirmacao,/Paciente Segunda/);
 assert.match(x.confirmacao,/Confirmar segunda-feira \(21\/12\) às 09:00/);
 assert.doesNotMatch(x.confirmacao,/Paciente Terca/);
 assert.match(x.aniversario,/Aniversario Domingo/);
 assert.match(x.aniversario,/Aniversário domingo \(20\/12\) — mandar hoje/);
 assert.match(x.aniversario,/Aniversario Sabado/);
 assert.match(x.pos,/Pos Quinta/);
 assert.match(x.pos,/D\+1 · Botox/);
});

test('sábado e feriado não pedem envio de nenhuma mensagem',async t=>{
 const data={
  patients:[patient('a',{name:'Paciente A',birthDate:'1990-12-19',procedures:[procedure('2026-12-18')]})],
  agenda:[appointment('a1','a','Paciente A','2026-12-21')],
  tasks:[{id:'t1',person_id:'a',patient_name:'Paciente A',phone:'31999990001',status:'pending',kind:'procedure',step_key:'D1',scheduled_on:'2026-12-19',display_name:'Botox · 1 dia depois',can_message:true}],
 };
 for(const day of ['2026-12-19','2026-12-20','2026-12-25']){ // sábado, domingo, Natal (sexta)
  const x=await remindersOn(t,day,data);
  assert.match(x.panel,/Nenhuma mensagem para mandar hoje/,day);
  assert.doesNotMatch(x.panel,/Paciente A/,day);
 }
});

test('pós-procedimento do fim de semana cai na segunda; confirmação da segunda continua se aberta',async t=>{
 const x=await remindersOn(t,'2026-12-21',{ // segunda-feira
  patients:[
   patient('pos',{name:'Pos Sexta',procedures:[procedure('2026-12-18')]}), // D+1 sábado → segunda
   patient('pos2',{name:'Pos Sabado',procedures:[procedure('2026-12-18','peeling')]}),
   patient('segunda',{name:'Paciente Segunda'}),
   patient('domingo',{name:'Aniversario Domingo',birthDate:'1990-12-20'}),
  ],
  agenda:[appointment('a1','segunda','Paciente Segunda','2026-12-21','09:00')],
  tasks:[{id:'t1',person_id:'pos',patient_name:'Pos Sexta',phone:'31999990001',status:'pending',kind:'procedure',step_key:'D7',scheduled_on:'2026-12-19',display_name:'Botox · 7 dias depois · perguntar como está',can_message:true}],
 });
 assert.match(x.pos,/Pos Sexta/);
 assert.match(x.pos,/7 dias depois/); // tarefa do sábado empurrada; D+1 da mesma paciente deduplica
 assert.match(x.pos,/Pos Sabado/);
 assert.match(x.pos,/D\+1 · Peeling/); // D+1 de sexta cai sábado, manda segunda
 assert.match(x.confirmacao,/Confirmar hoje às 09:00/);
 assert.doesNotMatch(x.aniversario,/Aniversario Domingo/); // já apareceu na sexta
});

test('véspera de Natal confirma a segunda pós-feriado e antecipa aniversários',async t=>{
 const x=await remindersOn(t,'2026-12-24',{ // quinta-feira; 25/12 feriado
  patients:[
   patient('segunda',{name:'Paciente Segunda'}),
   patient('natal',{name:'Aniversario Natal',birthDate:'1990-12-25'}),
   patient('domingo',{name:'Aniversario Domingo',birthDate:'1990-12-27'}),
   patient('pos',{name:'Pos D7',procedures:[procedure('2026-12-18')]}), // D+7 = 25/12 → 28/12
  ],
  agenda:[appointment('a1','segunda','Paciente Segunda','2026-12-28','11:00')],
 });
 assert.match(x.confirmacao,/Confirmar segunda-feira \(28\/12\) às 11:00/);
 assert.match(x.aniversario,/Aniversario Natal/);
 assert.match(x.aniversario,/Aniversario Domingo/);
 assert.doesNotMatch(x.pos,/Pos D7/);
});

test('segunda pós-Natal recebe o pós-procedimento empurrado do feriado',async t=>{
 const x=await remindersOn(t,'2026-12-28',{ // segunda-feira
  patients:[patient('pos',{name:'Pos D7',procedures:[procedure('2026-12-18')]})],
 });
 assert.match(x.pos,/Pos D7/);
 assert.match(x.pos,/D\+7 · Botox/);
});

test('virada do ano: 31/12 confirma a segunda 04/01 e antecipa aniversário de 01/01',async t=>{
 const x=await remindersOn(t,'2026-12-31',{ // quinta-feira; 01/01/2027 feriado
  patients:[
   patient('segunda',{name:'Paciente Segunda'}),
   patient('ano',{name:'Aniversario Ano Novo',birthDate:'1990-01-01'}),
  ],
  agenda:[appointment('a1','segunda','Paciente Segunda','2027-01-04','10:00')],
 });
 assert.match(x.confirmacao,/Confirmar segunda-feira \(04\/01\) às 10:00/);
 assert.match(x.aniversario,/Aniversario Ano Novo/);
 assert.match(x.aniversario,/Aniversário sexta-feira \(01\/01\) — mandar hoje/);
});

test('feriado configurado na agenda também desloca os lembretes',async t=>{
 const settings={workingDays:[1,2,3,4,5],holidays:['2026-12-23']}; // quarta de recesso
 const data={patients:[patient('quinta',{name:'Paciente Quinta'})],
  agenda:[appointment('a1','quinta','Paciente Quinta','2026-12-24','10:00')],settings};
 const terca=await remindersOn(t,'2026-12-22',data);
 assert.match(terca.confirmacao,/Confirmar quinta-feira \(24\/12\) às 10:00/);
 const quarta=await remindersOn(t,'2026-12-23',data);
 assert.match(quarta.panel,/Nenhuma mensagem para mandar hoje/);
});

test('Carnaval: sexta confirma a quarta de cinzas e pós empurra para a quarta',async t=>{
 const sexta=await remindersOn(t,'2027-02-05',{ // sexta; seg/ter de Carnaval feriado
  patients:[patient('cinzas',{name:'Paciente Cinzas'})],
  agenda:[appointment('a1','cinzas','Paciente Cinzas','2027-02-10','10:00')],
 });
 assert.match(sexta.confirmacao,/Confirmar quarta-feira \(10\/02\) às 10:00/);
 const quarta=await remindersOn(t,'2027-02-10',{
  patients:[patient('pos',{name:'Pos Carnaval'})],
  tasks:[{id:'t1',person_id:'pos',patient_name:'Pos Carnaval',phone:'31999990001',status:'pending',kind:'procedure',step_key:'D1',scheduled_on:'2027-02-09',display_name:'Botox · 1 dia depois',can_message:true}],
 });
 assert.match(quarta.pos,/Pos Carnaval/);
});

test('sábado com atendimento é dia normal: confirma na sexta e lembra no sábado',async t=>{
 const data={
  patients:[
   patient('sabado',{name:'Paciente Sabado'}),
   patient('pos',{name:'Pos Sexta',procedures:[procedure('2026-12-18')]}), // D+1 cai no sábado
   patient('segunda',{name:'Paciente Segunda'}),
  ],
  agenda:[
   appointment('a1','sabado','Paciente Sabado','2026-12-19','10:00'), // sábado
   appointment('a2','segunda','Paciente Segunda','2026-12-21','09:00'), // segunda
  ],
 };
 const sexta=await remindersOn(t,'2026-12-18',data);
 assert.match(sexta.confirmacao,/Paciente Sabado/);
 assert.match(sexta.confirmacao,/Confirmar amanhã às 10:00/);
 assert.match(sexta.confirmacao,/Paciente Segunda/); // segunda continua confirmando na sexta
 const sabado=await remindersOn(t,'2026-12-19',data);
 assert.match(sabado.confirmacao,/Confirmar hoje às 10:00/); // ainda aberta no sábado
 assert.match(sabado.pos,/Pos Sexta/); // D+1 devido no sábado aparece no sábado
 assert.doesNotMatch(sabado.confirmacao,/Paciente Segunda/);
});
