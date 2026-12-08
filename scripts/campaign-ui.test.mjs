import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildCampaignState,validateCampaignRecipientPatch,validateCampaignSettings,validateCampaignStageTransition,DEFAULT_CAMPAIGN_ID} from '../lib/campaign-engine.js';

const script=await readFile('public/campaign-ui.js','utf8'),ids={ana:'30000000-0000-4000-8000-000000000001',bia:'30000000-0000-4000-8000-000000000002',clara:'30000000-0000-4000-8000-000000000003',row1:'30000000-0000-4000-8000-000000000004',row2:'30000000-0000-4000-8000-000000000005'};
async function setup(t,{queue=false}={}){
 const dom=new JSDOM(queue?'<body><main id="campaign-queue-root"></main></body>':'<body><aside class="sidebar"><nav><div class="nav-primary"></div></nav></aside><section id="records-section"></section><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span></body>',{runScripts:'outside-only',url:'https://clinic.test/'+(queue?'campaign-queue.html?campaign='+DEFAULT_CAMPAIGN_ID:'')}),w=dom.window,d=w.document;
 w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 const patients=[{id:ids.ana,name:'Ana Sintética',phone:'31987654321',interest:'Bioestimulador',contact_preference:'allowed'},{id:ids.bia,name:'Bia Sintética',phone:'31987654322',interest:'Botox',contact_preference:'allowed'},{id:ids.clara,name:'Clara Manual',phone:'31987654323',interest:'Limpeza de pele',contact_preference:'allowed'}],database={campaigns:[{id:DEFAULT_CAMPAIGN_ID,version:1,data:{name:'Black Friday 2026'}}],recipients:[{id:ids.row1,campaign_id:DEFAULT_CAMPAIGN_ID,person_id:ids.ana,stage:'contact',version:1,removed:false,drafts:{},interests:['biostimulator'],created_at:'2026-11-06T10:00:00Z'},{id:ids.row2,campaign_id:DEFAULT_CAMPAIGN_ID,person_id:ids.bia,stage:'contact',version:1,removed:false,drafts:{},interests:['botox'],created_at:'2026-11-06T11:00:00Z'}],patients},calls=[],popups=[];let conflict=false;
 const snapshot=()=>buildCampaignState(database,{today:'2026-11-06'});
 const api=async(action,body)=>{calls.push({action,body:body?structuredClone(body):null});if(!body)return snapshot();let row=database.recipients.find(r=>r.id===body.id);if(action==='campaign-recipient'){if(conflict){conflict=false;row.version++;row.notes='Anotação simultânea';const e=Error('A campanha mudou em outra janela.');e.status=409;throw e;}assert.equal(body.version,row.version);const patch=validateCampaignRecipientPatch(body.data);if(patch.stage)row.stage=patch.stage;if(patch.drafts)row.drafts={...row.drafts,...patch.drafts};for(const [key,sql]of [['notes','notes'],['nextOn','next_on'],['appointmentOn','appointment_on']])if(Object.hasOwn(patch,key))row[sql]=patch[key];row.version++;}else if(action==='campaign-settings'){assert.equal(body.version,database.campaigns[0].version);const patch=validateCampaignSettings(body.data);database.campaigns[0].data={...database.campaigns[0].data,...patch,templates:{...database.campaigns[0].data.templates,...patch.templates}};database.campaigns[0].version++;}else if(action==='campaign-close'){assert.equal(body.version,database.campaigns[0].version);database.campaigns[0].data={...database.campaigns[0].data,active:false,closedAt:'2026-11-06'};database.campaigns[0].version++;}else if(action==='campaign-add'){for(const personId of body.personIds){const existing=database.recipients.find(r=>r.person_id===personId);if(existing){existing.removed=false;existing.version++;}else database.recipients.push({id:'30000000-0000-4000-8000-000000000006',campaign_id:DEFAULT_CAMPAIGN_ID,person_id:personId,stage:'contact',version:1,removed:false,drafts:{},interests:[],created_at:'2026-11-06T12:00:00Z'});}}else if(action==='campaign-remove'){assert.equal(body.version,row.version);row.removed=true;row.version++;}else if(action==='campaign-sent'){assert.equal(body.version,row.version);row.last_sent_on=body.sentOn;row.last_sent_stage=body.stage;row.next_on=body.nextOn||null;row.version++;}return {ok:true,result:{changed:0},state:snapshot()};};
 w.open=(...args)=>{popups.push(args);return null;};w.fetch=async(url,options={})=>{try{return new Response(JSON.stringify(await api(new URL(url,'https://clinic.test').searchParams.get('action'),options.body?JSON.parse(options.body):null)),{status:200,headers:{'Content-Type':'application/json'}});}catch(error){return new Response(JSON.stringify({error:error.message}),{status:error.status||500,headers:{'Content-Type':'application/json'}});}};
 w.eval(script);const controller=queue?w.campaignQueueUI:w.GeaneCampaignUI.install({api,esc:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),icon:()=>'',toast:()=>{}});if(!queue)controller.render('campaigns');await controller.refresh();
 t.after(()=>{controller.clear();dom.window.close();});const settle=()=>new Promise(resolve=>setTimeout(resolve,0)),click=selector=>{const el=d.querySelector(selector);assert(el,'Missing '+selector);el.click();},set=(selector,value,event='input')=>{const el=d.querySelector(selector);assert(el,'Missing '+selector);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}));},submit=selector=>d.querySelector(selector).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));return {w,d,controller,database,calls,popups,click,set,submit,settle,conflict:()=>{conflict=true;}};
}

test('auto sync runs on campaign entry while normal refresh and rerender are read only',async t=>{
 const x=await setup(t);assert.equal(x.calls.filter(c=>c.action==='campaign-sync').length,1);x.controller.invalidate();x.controller.render('campaigns');await x.controller.refresh();assert.equal(x.calls.filter(c=>c.action==='campaign-sync').length,1);x.controller.render('finance');x.controller.render('campaigns');await x.controller.refresh();assert.equal(x.calls.filter(c=>c.action==='campaign-sync').length,2);assert(x.d.querySelector('[data-view="campaigns"]'));assert.equal(x.d.querySelectorAll('.campaign-column').length,6);
});

test('CRM picker excludes enrolled people and adds only explicitly selected patient IDs',async t=>{
 const x=await setup(t);x.click('[data-campaign-action="add"]');assert.equal(x.d.querySelectorAll('[name="personIds"]').length,1);const check=x.d.querySelector('[name="personIds"]');assert.equal(check.value,ids.clara);check.checked=true;check.dispatchEvent(new x.w.Event('change',{bubbles:true}));x.submit('#campaign-add-form');await x.settle();const added=x.calls.find(c=>c.action==='campaign-add');assert.deepEqual(added.body.personIds,[ids.clara]);assert(x.d.querySelector('[data-campaign-card="30000000-0000-4000-8000-000000000006"]'));
});

test('personal messages stay separate by phase and suggestions personalize Portuguese interests',async t=>{
 const x=await setup(t);x.click('[data-campaign-edit="'+ids.row1+'"]');x.set('#campaign-person-message','Texto específico do contato');x.set('#campaign-draft-stage','waiting','change');assert.match(x.d.querySelector('#campaign-person-message').value,/Ana/);assert.match(x.d.querySelector('#campaign-person-message').value,/Bioestimulador/);assert.doesNotMatch(x.d.querySelector('#campaign-person-message').value,/biostimulator|\{primeiro_nome\}/);x.set('#campaign-person-message','Texto específico da espera');x.set('#campaign-draft-stage','contact','change');assert.equal(x.d.querySelector('#campaign-person-message').value,'Texto específico do contato');x.submit('#campaign-recipient-form');await x.settle();const saved=x.calls.find(c=>c.action==='campaign-recipient');assert.deepEqual(saved.body.data.drafts,{contact:'Texto específico do contato',waiting:'Texto específico da espera'});assert.equal(saved.body.data.stage,undefined);assert.equal(x.database.recipients[0].stage,'contact');
});

test('409 keeps the message draft and explicit version reload does not overwrite another note',async t=>{
 const x=await setup(t);x.click('[data-campaign-edit="'+ids.row1+'"]');x.set('#campaign-person-message','Rascunho após conflito');x.conflict();x.submit('#campaign-recipient-form');await x.settle();assert.equal(x.d.querySelector('#campaign-person-message').value,'Rascunho após conflito');assert(x.d.querySelector('[data-campaign-reload-version]'));await x.controller.refresh();assert.equal(x.d.querySelector('#campaign-person-message').value,'Rascunho após conflito');x.click('[data-campaign-reload-version]');await x.settle();assert.equal(x.d.querySelector('#campaign-recipient-form').dataset.version,'2');assert.equal(x.calls.filter(c=>c.action==='campaign-recipient').length,1);x.submit('#campaign-recipient-form');await x.settle();assert.equal(x.database.recipients[0].drafts.contact,'Rascunho após conflito');assert.equal(x.database.recipients[0].notes,'Anotação simultânea');
});

test('global templates update only edited phases and removing a person offers manual re-add',async t=>{
 const x=await setup(t);x.click('[data-campaign-action="templates"]');x.set('[name="template-contact"]','Olá, {primeiro_nome}. Texto da campanha.');x.submit('#campaign-template-form');await x.settle();const saved=x.calls.find(c=>c.action==='campaign-settings');assert.deepEqual(Object.keys(saved.body.data.templates),['contact']);const remove=x.d.querySelector('[data-campaign-card="'+ids.row1+'"] [data-campaign-remove]');assert.equal(remove.closest('details'),null);assert(remove.closest('header'));assert.match(remove.getAttribute('aria-label'),/Ana Sintética/);assert.equal(x.d.querySelectorAll('[data-campaign-card="'+ids.row1+'"] [data-campaign-remove]').length,1);x.click('[data-campaign-remove="'+ids.row1+'"]');await x.settle();assert.equal(x.database.recipients[0].removed,true);x.click('[data-campaign-readd="'+ids.row1+'"]');await x.settle();assert.equal(x.database.recipients[0].removed,false);
});

test('popup queue navigation keeps local text and changes no contact status until an explicit save',async t=>{
 const x=await setup(t,{queue:true});x.set('#campaign-queue-message','Rascunho local da primeira pessoa');x.click('[data-campaign-queue="skip"]');assert.match(x.d.querySelector('.campaign-queue-card h2').textContent,/Bia/);x.click('[data-campaign-queue="previous"]');assert.equal(x.d.querySelector('#campaign-queue-message').value,'Rascunho local da primeira pessoa');assert.equal(x.calls.filter(c=>c.body).length,0);x.click('[data-campaign-action="queue-save"]');await x.settle();assert.equal(x.database.recipients[0].drafts.contact,'Rascunho local da primeira pessoa');assert.equal(x.database.recipients[0].stage,'contact');assert.equal(x.calls.filter(c=>c.action==='campaign-sent').length,0);
});

test('queue conflict needs explicit version reload and preserves its cached message',async t=>{
 const x=await setup(t,{queue:true});x.set('#campaign-queue-message','Mensagem que ficou no popup');x.conflict();x.click('[data-campaign-action="queue-save"]');await x.settle();assert.equal(x.d.querySelector('#campaign-queue-message').value,'Mensagem que ficou no popup');x.click('[data-campaign-action="queue-rebase"]');await x.settle();assert.equal(x.d.querySelector('#campaign-queue-message').value,'Mensagem que ficou no popup');assert.equal(x.calls.filter(c=>c.action==='campaign-recipient').length,1);x.click('[data-campaign-action="queue-save"]');await x.settle();assert.equal(x.database.recipients[0].drafts.contact,'Mensagem que ficou no popup');assert.equal(x.database.recipients[0].notes,'Anotação simultânea');
});

test('confirming an actual manual send is separate from WhatsApp and advances the frozen queue once',async t=>{
 const x=await setup(t,{queue:true});const wa=x.d.querySelector('#campaign-queue-links a');assert.match(wa.href,/https:\/\/wa.me\//);assert.equal(x.calls.filter(c=>c.body).length,0);x.click('[data-campaign-action="queue-sent"]');x.submit('#campaign-sent-form');await x.settle();assert.equal(x.calls.filter(c=>c.action==='campaign-sent').length,0);x.d.querySelector('[name="confirmed"]').checked=true;x.submit('#campaign-sent-form');await x.settle();assert.equal(x.calls.filter(c=>c.action==='campaign-sent').length,1);assert.equal(x.database.recipients[0].stage,'contact');assert.equal(x.database.recipients[0].last_sent_on,'2026-11-06');assert.match(x.d.querySelector('.campaign-queue-card h2').textContent,/Bia/);x.click('[data-campaign-queue="previous"]');assert.match(x.d.querySelector('.campaign-queue-card h2').textContent,/Ana/);
});

test('contact-policy refresh disables WhatsApp and calls immediately without losing a local queue draft',async t=>{
 const x=await setup(t,{queue:true});x.set('#campaign-queue-message','Rascunho preservado após mudança de preferência');x.database.patients[0].contact_preference='do_not_contact';await x.controller.refresh();assert.equal(x.d.querySelector('#campaign-queue-message').value,'Rascunho preservado após mudança de preferência');assert.equal(x.d.querySelector('#campaign-queue-links a[href^="https://wa.me/"]'),null);assert.equal(x.d.querySelector('#campaign-queue-links a[href^="tel:"]'),null);assert.equal(x.d.querySelector('[data-campaign-action="queue-sent"]').disabled,true);assert.equal(x.calls.filter(c=>c.body).length,0);assert(x.controller.hasUnsavedChanges());
});

test('each campaign phase keeps its reading position through refresh, filters and a saved edit',async t=>{
 const x=await setup(t),phase=id=>x.d.querySelector('[data-campaign-phase="'+id+'"]');
 assert.equal(x.d.querySelectorAll('[data-campaign-phase]').length,6);
 phase('contact').scrollTop=320;phase('waiting').scrollTop=88;
 await x.controller.refresh();assert.equal(phase('contact').scrollTop,320);assert.equal(phase('waiting').scrollTop,88);
 x.set('#campaign-stage-filter','waiting','change');assert.equal(phase('contact'),null);assert.equal(phase('waiting').scrollTop,88);
 x.set('#campaign-stage-filter','','change');assert.equal(phase('contact').scrollTop,320);assert.equal(phase('waiting').scrollTop,88);
 x.click('[data-campaign-edit="'+ids.row1+'"]');x.set('#campaign-person-message','Rascunho salvo sem perder a posição da coluna');x.submit('#campaign-recipient-form');await x.settle();
 assert.equal(phase('contact').scrollTop,320);assert.equal(phase('waiting').scrollTop,88);assert.equal(x.database.recipients[0].drafts.contact,'Rascunho salvo sem perder a posição da coluna');
});

test('close is visibly available on the board, requires confirmation, and keeps read-only history',async t=>{
 const x=await setup(t),snapshot=structuredClone(x.database.recipients);
 x.click('[data-campaign-action="end"]');assert(x.d.querySelector('#campaign-end-form'));assert.equal(x.calls.filter(c=>c.action==='campaign-close').length,0);
 x.click('[data-campaign-close]');assert.equal(x.calls.filter(c=>c.action==='campaign-close').length,0);
 x.click('[data-campaign-action="end"]');x.submit('#campaign-end-form');await x.settle();
 const writes=x.calls.filter(c=>c.action==='campaign-close');assert.equal(writes.length,1);assert.equal(writes[0].body.version,1);
 assert.match(x.d.querySelector('.campaign-toolbar').textContent,/Encerrada em 06\/11\/2026/);
 assert.deepEqual(x.database.recipients,snapshot);assert.equal(x.d.querySelectorAll('[data-campaign-card]').length,2);
 assert(!x.d.querySelector('[data-campaign-action="queue"],[data-campaign-edit],[data-campaign-sent],[data-campaign-remove],a[href^="https://wa.me/"]'));
 await x.controller.refresh();assert(x.d.querySelector('[data-campaign-patient]'));
});

test('an already-open queue becomes read-only when its campaign closes and keeps locally typed draft text',async t=>{
 const x=await setup(t,{queue:true});x.set('#campaign-queue-message','Texto local não enviado');
 x.database.campaigns[0].data.active=false;await x.controller.refresh();
 assert.match(x.d.querySelector('.campaign-queue-heading').textContent,/Campanha encerrada/);
 assert(!x.d.querySelector('[data-campaign-action="queue-sent"],[data-campaign-action="queue-save"],a[href^="https://wa.me/"]'));
 assert.match(x.w.sessionStorage.getItem('geane-campaign-drafts:'+DEFAULT_CAMPAIGN_ID),/Texto local não enviado/);
 assert.equal(x.calls.filter(c=>c.action==='campaign-sent').length,0);
});

test('M7: a fase da campanha não pode pular etapas do funil',()=>{
 assert.equal(validateCampaignStageTransition('contact','waiting'),true);
 assert.equal(validateCampaignStageTransition('scheduled','won'),true);
 assert.equal(validateCampaignStageTransition('contact','lost'),true);
 assert.throws(()=>validateCampaignStageTransition('contact','won'),/não pode pular/);
 assert.throws(()=>validateCampaignStageTransition('contact','scheduled'),/não pode pular/);
 assert.throws(()=>validateCampaignStageTransition('waiting','won'),/não pode pular/);
 assert.throws(()=>validateCampaignStageTransition('won','contact'),/encerrada/);
 assert.throws(()=>validateCampaignRecipientPatch({stage:'won'},{fromStage:'contact'}),/não pode pular/);
 assert.equal(validateCampaignRecipientPatch({stage:'waiting'},{fromStage:'contact'}).stage,'waiting');
 assert.equal(validateCampaignRecipientPatch({stage:'won'}).stage,'won');
});
