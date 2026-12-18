// Pós-procedimento no Relacionamento (Geane, 17/12/2026): aba própria
// listando só os contatos kind 'procedure', separando A fazer /
// Realizados / Não realizados, com botões Realizado e Não realizado
// gravando pela mesma ação relationship-task (sent/cancel).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CRM_STAGES} from '../lib/crm-stages.js';
import {JSDOM} from 'jsdom';

const script = await readFile('public/relationship-ui.js', 'utf8');
const appScript = await readFile('public/app.js', 'utf8');
const indexHtml = await readFile('public/index.html', 'utf8');
const ids = {
 ana: '20000000-0000-4000-8000-000000000001',
 bia: '20000000-0000-4000-8000-000000000002',
 postPending: '20000000-0000-4000-8000-000000000003',
 postDone: '20000000-0000-4000-8000-000000000004',
 postNotDone: '20000000-0000-4000-8000-000000000005',
 commercial: '20000000-0000-4000-8000-000000000006',
};

async function setup(t) {
 const dom = new JSDOM('<!doctype html><body><div id="records-section"></div><button id="new-record"></button><button id="export"></button><h1 id="page-title"></h1><span id="breadcrumb"></span><p id="page-subtitle"></p><div id="toast" class="hidden"></div></body>', {runScripts: 'outside-only'});
 const w = dom.window, d = w.document;
 w.structuredClone = structuredClone;
 w.matchMedia = () => ({matches: false});
 w.HTMLDialogElement.prototype.showModal = function () {this.open = true;};
 w.HTMLDialogElement.prototype.close = function () {this.open = false; this.dispatchEvent(new w.Event('close'));};
 w.confirm = () => true;
 w.eval(script);
 const people = [
  {id: ids.ana, name: 'Ana sintética', category_id: 'active', category: {label: 'Ativa'}, phone: '31987654321', contact_preference: 'allowed', crm_stage: {...CRM_STAGES.find(s => s.id === 'active'), reason: 'Atendimento registrado'}},
  {id: ids.bia, name: 'Bia sintética', category_id: 'active', category: {label: 'Ativa'}, phone: '31987654322', contact_preference: 'allowed', crm_stage: {...CRM_STAGES.find(s => s.id === 'active'), reason: 'Atendimento registrado'}},
 ];
 const tasks = [
  {id: ids.postPending, person_id: ids.ana, patient_name: 'Ana sintética', kind: 'procedure', version: 3, status: 'pending', scheduled_on: '2026-11-05', display_name: 'Botox — ver como está a recuperação', procedure_name: 'Botox', can_message: true, can_send_now: true, group: 'overdue'},
  {id: ids.postDone, person_id: ids.bia, patient_name: 'Bia sintética', kind: 'procedure', version: 1, status: 'sent', sent_on: '2026-11-04', scheduled_on: '2026-11-04', display_name: 'Preenchimento — ver como ficou o resultado', procedure_name: 'Preenchimento', can_message: true, group: 'overdue'},
  {id: ids.postNotDone, person_id: ids.bia, patient_name: 'Bia sintética', kind: 'procedure', version: 2, status: 'cancelled', scheduled_on: '2026-11-03', display_name: 'Limpeza de pele — ver como está a recuperação', procedure_name: 'Limpeza de pele', can_message: true, group: 'overdue'},
  {id: ids.commercial, person_id: ids.ana, patient_name: 'Ana sintética', kind: 'quote', version: 1, status: 'pending', scheduled_on: '2026-11-06', display_name: 'Orçamento — ver se ela decidiu', can_message: true, can_send_now: true, group: 'today'},
 ];
 const writes = [];
 const state = () => ({stages: CRM_STAGES, today: '2026-11-06', patients: people, tasks, procedure_catalog: []});
 // Simula o app.js: a rota atual é a da URL; load() (chamado ao salvar)
 // renderiza essa rota de novo. Se Pós-procedimento não for rota, marcar
 // Realizado cai em Contatos — o bug relatado pela Geane em 17/12/2026.
 let currentRoute = 'relationship-week', ui;
 const navigate = route => {currentRoute = route; ui.render(route);};
 d.addEventListener('click', event => {const b = event.target.closest('[data-view]'); if (b) navigate(b.dataset.view);});
 ui = w.GeaneRelationshipUI.install({
  esc: value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
  icon: () => '', toast: () => {}, state: () => ({users: []}), navigate, load: async () => {ui.render(currentRoute);},
  api: async (action, body) => {
   if (!body) {
    if (action === 'relationship-state') return structuredClone(state());
    throw Error(action);
   }
   writes.push({action, body: structuredClone(body)});
   if (action === 'relationship-task') {
    const row = tasks.find(r => r.id === body.id);
    assert.equal(body.version, row.version);
    row.version++;
    if (body.action === 'sent') {row.status = 'sent'; row.sent_on = body.date;}
    if (body.action === 'cancel') row.status = 'cancelled';
    return {ok: true};
   }
   return {ok: true};
  },
 });
 ui.render('relationship-week');
 await ui.refresh();
 t.after(() => {ui.clear(); dom.window.close();});
 const click = selector => {const el = d.querySelector(selector); assert(el, 'Missing ' + selector); el.click();};
 const settle = () => new Promise(resolve => setTimeout(resolve, 0));
 return {w, d, ui, writes, tasks, click, settle, route: () => currentRoute};
}

test('aba Pós-procedimento lista só contatos de procedimento, separados por situação', async t => {
 const x = await setup(t);
 x.click('[data-view="relationship-post"]');
 await x.settle();
 // A fazer (padrão): só o pendente de procedimento, sem o comercial.
 assert.equal(x.d.querySelectorAll('[data-rel-task]').length, 1);
 assert(x.d.querySelector('[data-rel-task="' + ids.postPending + '"]'));
 assert.equal(x.d.querySelector('[data-rel-task="' + ids.commercial + '"]'), null);
 assert.match(x.d.querySelector('[data-rel-post-filter="pending"]').textContent, /A fazer\s*1/);
 assert.match(x.d.querySelector('[data-rel-post-filter="done"]').textContent, /Realizados\s*1/);
 assert.match(x.d.querySelector('[data-rel-post-filter="notdone"]').textContent, /Não realizados\s*1/);
 // Botões de marcar no cartão pendente, sem duplicar o trio de vencida.
 const card = x.d.querySelector('[data-rel-task="' + ids.postPending + '"]');
 assert(card.querySelector('[data-rel-post-done]'));
 assert(card.querySelector('[data-rel-post-notdone]'));
 assert.equal(card.querySelector('[data-rel-discard]'), null);
 // Realizados e Não realizados mostram o selo certo.
 x.click('[data-rel-post-filter="done"]');
 assert.equal(x.d.querySelectorAll('[data-rel-task]').length, 1);
 assert.match(x.d.querySelector('[data-rel-task]').textContent, /Realizado/);
 x.click('[data-rel-post-filter="notdone"]');
 assert.equal(x.d.querySelectorAll('[data-rel-task]').length, 1);
 assert.match(x.d.querySelector('[data-rel-task]').textContent, /Não realizado/);
 assert.equal(x.writes.length, 0);
});

test('marcar Realizado grava sent de hoje e sai da lista A fazer', async t => {
 const x = await setup(t);
 x.click('[data-view="relationship-post"]');
 await x.settle();
 x.click('[data-rel-post-done="' + ids.postPending + '"]');
 await x.settle(); await x.settle();
 assert.equal(x.writes.length, 1);
 assert.equal(x.writes[0].action, 'relationship-task');
 assert.equal(x.writes[0].body.action, 'sent');
 assert.equal(x.writes[0].body.id, ids.postPending);
 assert.equal(x.writes[0].body.version, 3);
 assert.equal(x.writes[0].body.date, '2026-11-06');
 assert.equal(x.writes[0].body.manualRecord, true);
 assert(x.writes[0].body.requestId);
 assert.equal(x.tasks[0].status, 'sent');
 // Continuou na aba Pós-procedimento (não voltou para Contatos).
 assert.equal(x.route(), 'relationship-post');
 assert(x.d.querySelector('[data-view="relationship-post"][aria-current="page"]'));
 // Recarregou a lista: A fazer zerou, Realizados subiu.
 assert.match(x.d.querySelector('[data-rel-post-filter="pending"]').textContent, /A fazer\s*0/);
 assert.match(x.d.querySelector('[data-rel-post-filter="done"]').textContent, /Realizados\s*2/);
 assert.equal(x.d.querySelectorAll('[data-rel-task]').length, 0);
});

test('marcar Não realizado grava cancel com motivo e vai para Não realizados', async t => {
 const x = await setup(t);
 x.click('[data-view="relationship-post"]');
 await x.settle();
 x.click('[data-rel-post-notdone="' + ids.postPending + '"]');
 await x.settle(); await x.settle();
 assert.equal(x.writes.length, 1);
 assert.equal(x.writes[0].body.action, 'cancel');
 assert.equal(x.writes[0].body.id, ids.postPending);
 assert.match(x.writes[0].body.notes, /Não realizado/);
 assert.equal(x.tasks[0].status, 'cancelled');
 assert.equal(x.route(), 'relationship-post');
 assert.match(x.d.querySelector('[data-rel-post-filter="notdone"]').textContent, /Não realizados\s*2/);
 x.click('[data-rel-post-filter="notdone"]');
 assert(x.d.querySelector('[data-rel-task="' + ids.postPending + '"]'));
});

test('Pós-procedimento e Aniversariantes são rotas registradas no app (cache .20)', () => {
 assert.match(appScript, /relationshipViews=\[[^\]]*'relationship-post'[^\]]*'relationship-birthdays'/);
 assert.match(appScript, /'relationship-post':relationshipBundle/);
 assert.match(appScript, /'relationship-birthdays':relationshipBundle/);
 assert.match(appScript, /ASSET_VERSION='2026-12-17\.20'/);
 assert.match(indexHtml, /2026-12-17\.20/);
 assert.doesNotMatch(script, /data-rel-post\b(?!-)/);
});
