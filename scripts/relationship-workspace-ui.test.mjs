import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CRM_STAGES} from '../lib/crm-stages.js';
import {JSDOM} from 'jsdom';

const script=await readFile('public/relationship-ui.js','utf8');
const ids={ana:'20000000-0000-4000-8000-000000000001',bia:'20000000-0000-4000-8000-000000000002',task:'20000000-0000-4000-8000-000000000003',sent:'20000000-0000-4000-8000-000000000004',record:'20000000-0000-4000-8000-000000000005'};
async function setup(t){
 const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav><div class="nav-utilities"></div></nav></aside><div id="records-section"></div><button id="new-record"></button><button id="export"></button><h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p><div id="toast" class="hidden"></div></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.matchMedia=()=>({matches:false});w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};w.confirm=()=>true;w.eval(script);
 const people=[{id:ids.ana,name:'Ana sintética',category_id:'active',category:{label:'Ativa',reason:'Acompanhamento em andamento'},phone:'31987654321',notes:'Nota anterior preservada',contact_preference:'allowed',owner_id:'owner-1',record_id:ids.record,profile_version:2},{id:ids.bia,name:'Bia sintética',category_id:'interested',category:{label:'Interessada'},contact_preference:'allowed'}],tasks=[{id:ids.task,person_id:ids.ana,patient_name:'Ana sintética',category_id:'active',category:{label:'Ativa'},version:3,status:'pending',scheduled_on:'2026-11-06',reason:'Contato de manutenção',step_label:'D30',can_message:true,can_send_now:true,group:'today'},{id:ids.sent,person_id:ids.bia,patient_name:'Bia sintética',version:1,status:'sent',sent_on:'2026-11-05',scheduled_on:'2026-11-05',category_id:'interested',reason:'Conversa anterior',group:'overdue'}],record={id:ids.record,person_id:ids.ana,version:4,person_version:6,archived:false,cells:['Ativa','Ana sintética','31987654321','Nota anterior preservada','','Botox']},writes=[],importedOffers=[];
 people[0].crm_stage={...CRM_STAGES.find(s=>s.id==='active'),reason:'Atendimento registrado'};people[0].stage_version=6;
 people[1].crm_stage={...CRM_STAGES.find(s=>s.id==='new'),reason:'Interesse inicial'};
 const quotes=[];const state=()=>({stages:CRM_STAGES,today:'2026-11-06',patients:people,tasks,groups:{today:tasks.filter(r=>r.status==='pending'),overdue:[],week:[],upcoming:[],undated:[]},counts:{today:1,categories:{active:1,interested:1}},categories:[{id:'active',label:'Ativas'},{id:'interested',label:'Interessadas'},{id:'inactive',label:'Inativas'},{id:'lost',label:'Perdidas'}],procedure_catalog:[]}),detail=id=>({patient:people.find(p=>p.id===id),records:id===ids.ana?[record]:[],importedOffers:id===ids.ana?importedOffers:[],procedures:[],quotes:quotes.filter(row=>row.person_id===id),tasks:tasks.filter(row=>row.person_id===id),history:[{id:'event',kind:'task:sent',title:'Mensagem enviada',description:'Contato anterior registrado',occurred_at:'2026-11-05',actor_name:'Equipe'}]});let rejectUpdate=false,rejectProfile=false;
 const ui=w.GeaneRelationshipUI.install({esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),icon:()=>'',toast:()=>{},state:()=>({users:[{id:'owner-1',name:'Willian'}]}),load:async()=>{},api:async(action,body)=>{if(!body){if(action==='relationship-state')return structuredClone(state());if(action.startsWith('relationship-patient'))return structuredClone(detail(new URL('http://test/?'+action.replace('&','&')).searchParams.get('id')));throw Error(action);}writes.push({action,body:structuredClone(body)});if(action==='relationship-save'){if(rejectProfile)throw Error('A classificação mudou em outra janela. Atualize a ficha.');const p=people.find(p=>p.id===body.personId);assert.equal(body.version,p.profile_version);if(Object.hasOwn(body,'categoryOverride')){p.category_override=body.categoryOverride;p.category_id=body.categoryOverride||'active';p.category={label:body.categoryOverride?'Categoria manual':'Ativa',reason:body.categoryOverride?'Escolhida pela equipe':'Atendimento recente',automatic:!body.categoryOverride,manual_override_superseded:false};}if(Object.hasOwn(body,'clubSkin'))p.club_skin=body.clubSkin;p.profile_version++;return {ok:true};}if(action==='update'){if(rejectUpdate)throw Error('Versão alterada. Atualize a ficha.');assert.equal(body.version,record.version);record.version++;record.cells=structuredClone(body.cells);record.archived=body.archived;people[0].archived=body.archived;people[0].notes=record.cells[3];return {ok:true};}if(action==='relationship-task'){const row=tasks.find(r=>r.id===body.id);assert.equal(body.version,row.version);row.version++;if(body.action==='cancel')row.status='cancelled';if(body.action==='respond'){row.response=body.outcome;row.response_on='2026-11-06';}return {ok:true};}return {ok:true};}});ui.render('relationship-week');await ui.refresh();
 t.after(()=>{ui.clear();dom.window.close();});const click=selector=>{const el=d.querySelector(selector);assert(el,'Missing '+selector);el.click();},change=(selector,value)=>{const el=d.querySelector(selector);el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));},settle=()=>new Promise(resolve=>setTimeout(resolve,0));return {w,d,ui,writes,people,tasks,record,importedOffers,quotes,click,change,settle,rejectUpdate:value=>{rejectUpdate=value;},rejectProfile:value=>{rejectProfile=value;}};
}

test('weekly compact and card views preserve due, owner and status filters',async t=>{
 const x=await setup(t);assert(x.d.querySelector('.rel-task-card.compact'));assert.equal(x.d.querySelectorAll('[data-rel-task]').length,1);x.click('[data-rel-week-mode="cards"]');assert.equal(x.d.querySelector('.rel-task-card').classList.contains('compact'),false);x.change('#rel-owner-filter','unassigned');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,0);x.click('[data-rel-reset-filters]');x.change('#rel-task-status','sent');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,1);assert.match(x.d.querySelector('[data-rel-task]').textContent,/Bia/);x.change('#rel-task-status','all');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,2);x.change('#rel-due-filter','today');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,1);assert.equal(x.writes.length,0);
});

test('Todos clears a patient category and the chart opens on the Dados tab',async t=>{
 const x=await setup(t);x.ui.render('relationship-patients');await x.ui.refresh();x.change('#rel-patient-stage','active');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,1);x.change('#rel-patient-stage','');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,2);x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();const dialog=x.d.querySelector('#relationship-dialog');assert.equal(dialog.querySelector('[data-rel-detail-tab="dados"]').classList.contains('active'),true);assert(dialog.querySelector('.rel-relationship-facts'));assert.match(dialog.textContent,/Willian/);assert.match(dialog.textContent,/Pode receber contato/);assert.match(dialog.textContent,/Histórico completo/);assert.match(dialog.textContent,/Contato anterior registrado/);assert.equal(dialog.querySelectorAll('.rel-detail-tabs>button').length,5);x.click('[data-rel-detail-tab="documentos"]');assert.match(dialog.textContent,/Nota anterior preservada/);assert.equal(x.writes.length,0);
});

test('adding a note appends to the exact patient record without registering a sent message',async t=>{
 const x=await setup(t);x.click('[data-rel-note-task="'+ids.task+'"]');await x.settle();const form=x.d.querySelector('#rel-note-form');assert(form);form.elements.note.value='Preferência para atendimento à tarde';form.elements.note.dispatchEvent(new x.w.Event('input',{bubbles:true}));form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);const {action,body}=x.writes[0];assert.equal(action,'update');assert.equal(body.id,ids.record);assert.equal(body.version,4);assert.equal(body.personVersion,6);assert.equal(body.cells[3],'Nota anterior preservada\n\n06/11/2026 — Preferência para atendimento à tarde');assert.equal(x.tasks[0].status,'pending');
});

test('canceling a contact sends its version and a reason without changing message metrics',async t=>{
 const x=await setup(t);assert(x.d.querySelector('[data-rel-cancel-task="'+ids.task+'"]').closest('.rel-task-menu'));x.click('[data-rel-cancel-task="'+ids.task+'"]');const form=x.d.querySelector('#rel-cancel-task-form');form.elements.notes.value='Contato duplicado conferido pela equipe';form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].action,'relationship-task');assert.equal(x.writes[0].body.action,'cancel');assert.equal(x.writes[0].body.version,3);assert.equal(x.writes[0].body.notes,'Contato duplicado conferido pela equipe');assert.equal(x.tasks[0].status,'cancelled');assert.equal(x.tasks[1].status,'sent');
});

test('a stale note save preserves the draft and leaves the original note untouched',async t=>{
 const x=await setup(t);x.rejectUpdate(true);x.click('[data-rel-note-task="'+ids.task+'"]');await x.settle();const form=x.d.querySelector('#rel-note-form');form.elements.note.value='Rascunho ainda não salvo';form.elements.note.dispatchEvent(new x.w.Event('input',{bubbles:true}));form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(form.elements.note.value,'Rascunho ainda não salvo');assert.equal(x.record.cells[3],'Nota anterior preservada');assert(x.d.querySelector('#relationship-editor').open);assert.match(x.d.querySelector('#rel-editor-error').textContent,/Versão alterada/);assert.equal(x.d.activeElement.id,'rel-editor-error');assert.equal(x.d.activeElement.tabIndex,-1);assert(x.ui.hasUnsavedChanges());
});


test('classification is editable directly from the header with its current reason and explicit automatic choice',async t=>{
 const x=await setup(t);x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();const classification=x.d.querySelector('#relationship-dialog [data-rel-classification]');assert(classification);assert.match(classification.textContent,/Alterar/);assert.equal(classification.closest('details'),null);classification.click();const form=x.d.querySelector('#rel-profile-form');assert(form);assert.match(form.textContent,/Acompanhamento em andamento/);assert.match(form.textContent,/Automática — acompanhar o histórico/);form.elements.category.value='interested';form.elements.category.dispatchEvent(new x.w.Event('change',{bubbles:true}));form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].action,'relationship-save');assert.equal(x.writes[0].body.personId,ids.ana);assert.equal(x.writes[0].body.version,2);assert.equal(x.writes[0].body.categoryOverride,'interested');assert.equal(Object.hasOwn(x.writes[0].body,'contactPreference'),false);assert.equal(Object.hasOwn(x.writes[0].body,'totalSpent'),false);
});

test('an overridden old inactive choice displays automatic and editing a seal does not renew that old choice',async t=>{
 const x=await setup(t);x.people[0].category_override='inactive';x.people[0].category={label:'Cliente ativo',reason:'Procedimento realizado hoje.',automatic:true,manual_override_superseded:true};x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();assert.match(x.d.querySelector('.rel-classification-control').textContent,/Automática/);x.click('[data-rel-classification]');let form=x.d.querySelector('#rel-profile-form');assert.equal(form.elements.category.value,'');assert.match(form.textContent,/atendimento mais recente/);form.elements.clubSkin.checked=true;form.elements.clubSkin.dispatchEvent(new x.w.Event('change',{bubbles:true}));form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(Object.hasOwn(x.writes[0].body,'categoryOverride'),false);assert.equal(x.writes[0].body.clubSkin,true);assert.equal(x.people[0].category_override,'inactive');x.click('[data-rel-classification]');form=x.d.querySelector('#rel-profile-form');form.elements.category.value='inactive';form.elements.category.dispatchEvent(new x.w.Event('change',{bubbles:true}));form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes[1].body.categoryOverride,'inactive');assert.equal(x.writes[1].body.version,3);
});

test('returning to automatic sends null explicitly and a stale profile save preserves the selected classification',async t=>{
 const x=await setup(t);x.people[0].category_override='inactive';x.people[0].category={label:'Inativa',reason:'Escolha anterior da equipe',automatic:false};x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();x.click('[data-rel-classification]');const form=x.d.querySelector('#rel-profile-form');assert.equal(form.elements.category.value,'inactive');form.elements.category.value='';form.elements.category.dispatchEvent(new x.w.Event('change',{bubbles:true}));x.rejectProfile(true);form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes[0].body.categoryOverride,null);assert.equal(form.elements.category.value,'');assert(x.d.querySelector('#relationship-editor').open);assert(x.ui.hasUnsavedChanges());assert.match(x.d.querySelector('#rel-editor-error').textContent,/classificação mudou/);assert.equal(x.people[0].category_override,'inactive');
});
test('five workspaces keep old patient links working and preserve an open editor draft',async t=>{
 const x=await setup(t);x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();const labels=[...x.d.querySelectorAll('.rel-detail-tabs>button')].map(button=>button.textContent);assert.deepEqual(labels,['Dados da paciente','Documentos','Avaliação e plano de tratamento','Financeiro','Execução']);
 for(const [legacy,active,section]of [['appointments','execucao',null],['procedures','execucao',null],['quotes','planejamento','quotes'],['history','dados','history'],['payments','financeiro',null]]){x.w.dispatchEvent(new x.w.CustomEvent('geane:open-patient',{detail:{personId:ids.ana,tab:legacy}}));await x.settle();assert.equal(x.d.querySelector('.rel-detail-tabs>.active').dataset.relDetailTab,active);if(section)assert.equal(x.d.querySelector('[data-detail-section="'+section+'"]').open,true);}
 x.click('[data-rel-classification]');const form=x.d.querySelector('#rel-profile-form');form.elements.category.value='inactive';form.elements.category.dispatchEvent(new x.w.Event('change',{bubbles:true}));x.w.dispatchEvent(new x.w.CustomEvent('geane:open-patient',{detail:{personId:ids.ana,tab:'documents'}}));await x.settle();assert.equal(form.elements.category.value,'inactive');assert(x.ui.hasUnsavedChanges());assert.equal(x.writes.length,0);
});
test('relationship filters tasks by the same current phase as Patients, even with an older clinical category on the task',async t=>{
 const x=await setup(t);
 x.people[0].badges=[{id:'custom',label:'Membro Clube anual personalizado'}];
 await x.ui.refresh();
 const stages=()=>[...x.d.querySelectorAll('[data-rel-stage-filter]')].map(el=>[el.dataset.relStageFilter,el.textContent]);
 const relationship=stages();
 assert.deepEqual(relationship.map(([id])=>id),['',...CRM_STAGES.map(s=>s.id)]);
 assert.equal(x.d.querySelector('[data-rel-task] .rel-seal').closest('details'),null);
 x.ui.render('relationship-patients');await x.ui.refresh();
 assert.deepEqual([...x.d.querySelector('#rel-patient-stage').options].map(o=>o.value),[...relationship.map(([id])=>id),'inactive']);
 assert.equal(x.d.querySelector('[data-rel-person="'+ids.ana+'"] .rel-crm-stage').textContent,'Pacientes ativos');
 x.people[0].crm_stage={...CRM_STAGES.find(s=>s.id==='negotiation'),manual:true};
 x.ui.render('relationship-week');await x.ui.refresh();
 x.click('[data-rel-stage-filter="active"]');
 assert.equal(x.d.querySelectorAll('[data-rel-task]').length,0);
 x.click('[data-rel-stage-filter="negotiation"]');
 const task=x.d.querySelector('[data-rel-task="'+ids.task+'"]');
 assert.equal(task.querySelector('.rel-crm-stage').textContent,'Negociação');
 assert(task.querySelector('[data-rel-message="'+ids.task+'"]'));
 assert.equal(x.d.querySelector('[data-rel-group="priority"] span').textContent,'1');
 assert.equal(x.tasks[0].category_id,'active');
 assert.equal(x.writes.length,0);
});

test('a phase includes patients without open tasks and opens their relationship tab directly',async t=>{
 const x=await setup(t);
 x.click('[data-rel-stage-filter="new"]');
 assert.equal(x.d.querySelectorAll('[data-rel-task]').length,0);
 const entry=x.d.querySelector('.rel-stage-roster li');
 assert.match(entry.textContent,/Bia.*Sem contato pendente/);
 entry.querySelector('button').click();await x.settle();
 assert.equal(x.d.querySelector('#relationship-dialog .rel-detail-tabs>.active').dataset.relDetailTab,'dados');
 assert.match(x.d.querySelector('#relationship-dialog .rel-relationship-overview').textContent,/Interesse inicial/);
 assert.equal(x.writes.length,0);
});

test('an imported interest opens the existing contact editor with the real catalogue option selected',async t=>{
 const x=await setup(t);
 x.importedOffers.push(
  {catalogId:'pricing-021',name:'Limpeza de pele',procedureKey:'cleansing',status:'interest'},
  {catalogId:'club-skin',name:'Clube da Pele em Dia',procedureKey:'other',status:'membership'},
 );
 x.click('[data-rel-patient="'+ids.ana+'"]');
 await x.settle();
 x.click('[data-rel-detail-tab="execucao"]');
 assert.match(x.d.querySelector('.rel-imported-offers').textContent,/Clube informado/);
 x.click('[data-rel-detail-tab="dados"]');
 assert.equal(x.d.querySelector('.rel-imported-offers [data-catalog-id="club-skin"]'),null);
 x.click('[data-catalog-id="pricing-021"] [data-rel-imported-action="contact"]');
 const form=x.d.querySelector('#rel-plan-form');
 assert.equal(form.elements.offerKey.value,'catalog:pricing-021');
 assert.equal(x.writes.length,0);
 form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));
 await x.settle();
 assert.deepEqual(x.writes.map(row=>[row.action,row.body.offerKey,row.body.offerName]),[
  ['relationship-start','catalog:pricing-021','Limpeza de pele'],
 ]);
});


test('archived patients remain available in Pacientes and do not appear in the active CRM',async t=>{
 const x=await setup(t);x.people[0].archived=true;x.record.archived=true;x.ui.render('relationship-patients');await x.ui.refresh();assert.equal(x.d.querySelector('#rel-patient-status').value,'active');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,1);assert.match(x.d.querySelector('[data-rel-person]').textContent,/Bia/);
 x.change('#rel-patient-status','archived');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,1);assert.match(x.d.querySelector('[data-rel-person]').textContent,/Ana.*Arquivada/);assert.equal(x.d.querySelector('.rel-crm-board'),null);x.change('#rel-patient-status','all');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,2);x.ui.render('relationship-board');await x.ui.refresh();assert.equal(x.d.querySelector('[data-rel-person="'+ids.ana+'"]'),null);assert(x.d.querySelector('[data-rel-person="'+ids.bia+'"]'));x.ui.render('relationship-week');await x.ui.refresh();assert.equal(x.d.querySelector('[data-rel-task="'+ids.task+'"]'),null);assert.equal(x.writes.length,0);
});

test('restoring an archived patient uses the exact record versions and preserves cells and contact preferences',async t=>{
 const x=await setup(t);x.people[0].archived=true;x.people[0].contact_preference='do_not_contact';x.record.archived=true;const original=structuredClone(x.record.cells);x.ui.render('relationship-patients');await x.ui.refresh();x.change('#rel-patient-status','archived');x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();assert.match(x.d.querySelector('#relationship-dialog').textContent,/Ficha arquivada/);x.click('[data-rel-restore-patient]');const form=x.d.querySelector('#rel-restore-patient-form');assert(form);form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].action,'update');assert.deepEqual(x.writes[0].body,{id:ids.record,version:4,personVersion:6,cells:original,archived:false});assert.equal(x.people[0].archived,false);assert.equal(x.people[0].contact_preference,'do_not_contact');assert.equal(x.d.querySelector('[data-rel-restore-patient]'),null);assert.equal(x.tasks[0].status,'pending');
});

test('a stale restoration keeps the archived state and reports the conflict without writing other history',async t=>{
 const x=await setup(t);x.people[0].archived=true;x.record.archived=true;x.rejectUpdate(true);x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();x.click('[data-rel-restore-patient]');x.d.querySelector('#rel-restore-patient-form').dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.people[0].archived,true);assert.equal(x.record.archived,true);assert(x.d.querySelector('#relationship-editor').open);assert.match(x.d.querySelector('#rel-editor-error').textContent,/Versão alterada/);assert.equal(x.writes.length,1);
});


test('the empty weekly state only suggests clearing filters when that action actually exists',async t=>{
 const x=await setup(t);x.tasks.splice(0);await x.ui.refresh();assert.match(x.d.querySelector('.rel-empty').textContent,/Nenhum contato atrasado ou previsto para este período/);assert.doesNotMatch(x.d.querySelector('.rel-empty').textContent,/Limpar filtros/);assert.equal(x.d.querySelector('[data-rel-reset-filters]'),null);x.click('[data-rel-stage-filter="active"]');assert.match(x.d.querySelector('.rel-empty').textContent,/Limpar filtros/);assert(x.d.querySelector('[data-rel-reset-filters]'));assert.equal(x.writes.length,0);
});

test('Mensagem enviada opens a dated manual register instead of recording today immediately',async t=>{
 const x=await setup(t);x.click('[data-rel-sent="'+ids.task+'"]');assert.equal(x.writes.length,0);const form=x.d.querySelector('#rel-sent-form');assert(form);assert.equal(form.elements.sentDate.max,'2026-11-06');form.elements.sentDate.value='2026-11-04';form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].action,'relationship-task');assert.equal(x.writes[0].body.action,'sent');assert.equal(x.writes[0].body.date,'2026-11-04');
});

test('post-procedure shows send tracking and result registration but no appointment or commercial result',async t=>{
 const x=await setup(t);x.tasks[0].kind='procedure';await x.ui.refresh();const task=x.d.querySelector('[data-rel-task="'+ids.task+'"]');assert(task.querySelector('[data-rel-sent]'));assert(task.querySelector('[data-rel-answer]'));assert(!task.querySelector('[data-rel-schedule-task]'));assert(task.querySelector('[data-rel-note-task]'));
 x.click('[data-rel-answer="'+ids.task+'"]');const options=[...x.d.querySelectorAll('#rel-response-outcome option')].map(option=>option.value);assert(options.includes('no_response'));assert(options.includes('satisfied'));assert(options.includes('clinical_complaint'));assert(!options.includes('scheduled'));assert(!options.includes('no_interest'));
 x.change('#rel-response-outcome','clinical_complaint');assert(x.d.querySelector('.rel-clinical-alert'));assert.match(x.d.querySelector('.rel-clinical-alert').textContent,/Dra\. Geane/);
});

test('no-interest safely refreshes the task version before writing the same offer',async t=>{
 const x=await setup(t);x.tasks[0].offer_key='botox';await x.ui.refresh();x.click('[data-rel-answer="'+ids.task+'"]');x.change('#rel-response-outcome','no_interest');x.tasks[0].version=4;const form=x.d.querySelector('#rel-answer-form');form.elements.notes.value='Somente a oferta apresentada';form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].body.version,4);assert.equal(x.writes[0].body.outcome,'no_interest');assert.equal(x.writes[0].body.notes,'Somente a oferta apresentada');
});

test('a changed offer holds the no-interest draft without applying it to the newer offer',async t=>{
 const x=await setup(t);x.tasks[0].offer_key='botox';await x.ui.refresh();x.click('[data-rel-answer="'+ids.task+'"]');x.change('#rel-response-outcome','no_interest');x.tasks[0].version=4;x.tasks[0].offer_key='cleansing';const form=x.d.querySelector('#rel-answer-form');form.elements.notes.value='Somente Botox';form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,0);assert.equal(form.elements.notes.value,'Somente Botox');assert.equal(form.elements.outcome.value,'no_interest');assert.match(x.d.querySelector('#rel-editor-error').textContent,/mudou de etapa, oferta ou resultado/);
});

test('a single clinical status is shown when an older active board phase conflicts with Inativa',async t=>{
 const x=await setup(t);x.people[0].category_id='inactive';x.people[0].category={id:'inactive',label:'Inativa'};x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();assert.match(x.d.querySelector('[data-rel-classification]').textContent,/Inativa/);assert.equal(x.d.querySelector('.rel-crm-phase-heading'),null);
});

test('repeated silence can be saved as a special-condition-only treatment without general permission',async t=>{
 const x=await setup(t);x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();x.click('[data-rel-classification]');const form=x.d.querySelector('#rel-profile-form');x.change('[name=contactPreference]','special_offer_only');form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes[0].body.contactPreference,'no_interest');assert.equal(x.writes[0].body.specialOfferOnly,true);
});

test('manual recording works before planned date without opening WhatsApp or recording an automatic send',async t=>{
 const x=await setup(t);Object.assign(x.tasks[0],{kind:'manual',can_message:true,can_send_now:false,due_now:false,scheduled_on:'2026-11-08'});await x.ui.refresh();
 x.click('[data-rel-message]');assert.equal(x.d.querySelector('#rel-open-whatsapp').hasAttribute('href'),false);const form=x.d.querySelector('#rel-sent-form');form.elements.sentDate.value='2026-11-04';assert.equal(form.querySelector('button').disabled,false);
 form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].body.manualRecord,true);assert.equal(x.writes[0].body.date,'2026-11-04');
});

test('manual Ativo overrides stale Agendados and manual Inativo filters the same status shown in the chart',async t=>{
 const x=await setup(t);const row=x.people[0];row.crm_stage=CRM_STAGES.find(s=>s.id==='scheduled');
 x.ui.render('relationship-patients');await x.ui.refresh();
 for(const [id,label] of [['active','Ativo'],['inactive','Inativo']]){
  Object.assign(row,{category_id:id,category_override:id,category:{id,label,automatic:false}});
  await x.ui.refresh();x.change('#rel-patient-stage','scheduled');assert.equal(x.d.querySelector('[data-rel-person="'+ids.ana+'"]'),null);
  x.change('#rel-patient-stage',id);assert.equal(x.d.querySelector('[data-rel-person] .rel-crm-stage').textContent,label);
  x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();assert.match(x.d.querySelector('[data-rel-classification]').textContent,new RegExp(label));assert.equal(x.d.querySelector('.rel-crm-phase-heading'),null);x.click('[data-rel-detail-close]');
 }
 assert.equal(x.writes.length,0);
});

test('a special condition can be planned without any catalogue item or content',async t=>{
 const x=await setup(t);Object.assign(x.people[0],{special_offer_only:true,category_id:'lost',contact_preference:'no_interest'});
 x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();x.click('[data-rel-detail-tab="dados"]');x.click('[data-rel-campaign]');const form=x.d.querySelector('#rel-plan-special-form');assert(form);assert.equal(form.querySelector('[name=offerKey]'),null);
 form.dispatchEvent(new x.w.Event('submit',{cancelable:true,bubbles:true}));await x.settle();assert.equal(x.writes.length,1);assert.equal(x.writes[0].action,'relationship-start');assert.equal(x.writes[0].body.reason,'Condição especial');assert.equal(x.writes[0].body.kind,'campaign');
});

test('patient and lead filter separates contacts and patients views',async t=>{
 const x=await setup(t);
 Object.assign(x.people[0],{patient_type:{id:'patient',label:'Paciente',reason:'Procedimento realizado registrado.'},is_patient:true});
 Object.assign(x.people[1],{patient_type:{id:'lead',label:'Lead',reason:'Só entrou em contato; nenhum procedimento, atendimento ou contratação registrados.'},is_patient:false});
 await x.ui.refresh();
 assert(x.d.querySelector('#rel-patient-type'));
 x.change('#rel-patient-type','patient');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,1);assert.match(x.d.querySelector('[data-rel-task]').textContent,/Ana sintética/);
 x.change('#rel-patient-type','lead');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,0);
 x.change('#rel-patient-type','all');assert.equal(x.d.querySelectorAll('[data-rel-task]').length,1);
 x.ui.render('relationship-patients');await x.ui.refresh();
 assert(x.d.querySelector('#rel-patient-type'));
 x.change('#rel-patient-type','lead');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,1);assert.match(x.d.querySelector('[data-rel-person]').textContent,/Bia sintética/);
 x.change('#rel-patient-type','patient');assert.equal(x.d.querySelectorAll('[data-rel-person]').length,1);assert.match(x.d.querySelector('[data-rel-person]').textContent,/Ana sintética/);assert.match(x.d.querySelector('[data-rel-person]').textContent,/Paciente/);
 assert.equal(x.writes.length,0);
});

test('pending tasks group by patient with pending count',async t=>{
 const x=await setup(t);
 x.tasks.push({id:'20000000-0000-4000-8000-000000000006',person_id:ids.ana,patient_name:'Ana sintética',category_id:'active',category:{label:'Ativa'},version:1,status:'pending',scheduled_on:'2026-11-06',reason:'Segundo contato',step_label:'D7',can_message:true,can_send_now:true,group:'today'});
 await x.ui.refresh();
 const group=x.d.querySelector('.rel-patient-task-group');
 assert(group);assert.match(group.textContent,/Ana sintética/);assert.match(group.textContent,/2 ações pendentes/);
 assert.equal(group.querySelectorAll('[data-rel-task]').length,2);
 assert.equal(x.writes.length,0);
});

test('planos de recorrência screen highlights patient count without session progress, without the patient tab', async t => {
 const x=await setup(t);
 x.people[0].club_memberships=[{id:'botox',kind:'botox',name:'Clube do Botox',label:'Membro Clube do Botox',automatic:true,manual:false,entryId:'plan-1',startOn:'2026-08-08',endOn:'2027-08-08',sessionsDone:2,sessionsTotal:3,planLabel:'3 aplicações'}];
 x.people[0].badges=[{label:'3 aplicações'}];
 x.ui.render('relationship-clubs');await x.ui.refresh();
 assert.equal(x.d.querySelector('#page-title').textContent,'Planos de Recorrência');
 assert.match(x.d.querySelector('#page-subtitle').textContent,/cuidado planejado por 1 ano/);
 assert.equal(x.d.querySelector('.rel-patient-tabs'),null);
 const section=x.d.querySelector('#relationship-section');
 assert.match(section.textContent,/Glow 365 · Clube do Botox/);
 assert.match(section.textContent,/Plano: 3 aplicações/);
 // 13/12/2026: destaque é o número de pacientes; o progresso x/y fica
 // na ficha, não nesta tela.
 assert.equal(section.querySelector('.rel-plan-bigcount-n').textContent,'1');
 assert.match(section.textContent,/paciente faz parte/);
 assert.doesNotMatch(section.textContent,/sessões realizadas/);
 assert.equal(section.querySelector('progress.rel-session-progress'),null);
 assert.match(section.textContent,/Vigência: 08\/08\/2026 a 08\/08\/2027/);
 x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();
 const dialog=x.d.querySelector('#relationship-dialog');
 assert(dialog);
 assert.equal(dialog.querySelector('[data-rel-detail-tab="clubs"]'),null);
 assert.match(dialog.textContent,/3 aplicações/);
 assert.equal(dialog.querySelector('[data-rel-detail-tab="execucao"]').classList.contains('active'),true);
});

test('ficha: aba Avaliação e plano de tratamento mostra o status de cada plano apresentado', async t => {
 const x=await setup(t);
 x.quotes.push({id:'q1',person_id:ids.ana,procedure_name:'Full face',amount:5700,presented_on:'2026-11-05',status:'closed',notes:''});
 x.quotes.push({id:'q2',person_id:ids.ana,procedure_name:'Botox terço superior',amount:990,presented_on:'2026-11-06',status:'open',notes:''});
 x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();
 const dialog=x.d.querySelector('#relationship-dialog');
 x.click('[data-rel-detail-tab="planejamento"]');await x.settle();
 assert.match(dialog.textContent,/Full face/);
 assert.match(dialog.textContent,/Aprovou o plano/);
 assert.match(dialog.textContent,/Aguardando aprovação/);
 assert.doesNotMatch(dialog.textContent,/Nenhum plano apresentado ainda/);
 assert.equal(x.writes.length,0);
});

test('ficha: aba Avaliação e plano de tratamento fica vazia sem inventar aprovação quando não há plano', async t => {
 const x=await setup(t);
 x.click('[data-rel-patient="'+ids.ana+'"]');await x.settle();
 const dialog=x.d.querySelector('#relationship-dialog');
 x.click('[data-rel-detail-tab="planejamento"]');await x.settle();
 assert.match(dialog.textContent,/Nenhum plano apresentado ainda/);
 assert.equal(x.writes.length,0);
});
