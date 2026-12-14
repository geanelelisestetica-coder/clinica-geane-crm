// Relacionamento da paciente (§06, Geane 10/12/2026): a aba na prévia com
// dados fictícios da Carla — KPIs, próximas ações, oportunidades derivadas
// dos registros, fidelidade, indicações, satisfação, automações e
// histórico. Sem simular envio de WhatsApp nem cobrança automática.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {relationshipSettingsRoute} from '../lib/relationship-settings-repository.js';

const libScript = await readFile('public/relationship-lib.js', 'utf8');
const uiScript = await readFile('public/patient-chart-relationship-ui.js', 'utf8');
const personId = '40000000-0000-4000-8000-000000000001';
const bioId = '40000000-0000-4000-8000-000000000003';
const botoxId = '40000000-0000-4000-8000-000000000004';
const microId = '40000000-0000-4000-8000-000000000005';
const planItemLabial = '40000000-0000-4000-8000-000000000010';
const planItemMalar = '40000000-0000-4000-8000-000000000011';
const planItemMandibular = '40000000-0000-4000-8000-000000000012';
const planItemMento = '40000000-0000-4000-8000-000000000013';
const planItemLumina = '40000000-0000-4000-8000-000000000014';
const proposalLabial = '40000000-0000-4000-8000-000000000020';
const proposalMalar = '40000000-0000-4000-8000-000000000021';
const proposalMandibular = '40000000-0000-4000-8000-000000000022';
const proposalLumina = '40000000-0000-4000-8000-000000000023';
const contractId = '40000000-0000-4000-8000-000000000030';
const referralId = '40000000-0000-4000-8000-000000000040';
const cashbackId = '40000000-0000-4000-8000-000000000041';
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function entriesFixture() {
 const row = (id, kind, data, version = 1) => ({id, kind, version, created_at: '2026-10-26T12:00:00Z', data});
 return [
  row('e-pref', 'relationship-preferences', {preferredName: 'Carla', channel: 'whatsapp', contactTime: 'afternoon', aestheticPreference: 'natural', interests: ['skincare', 'autocuidado'], particularities: 'Prefere o período da tarde.', drink: 'Água com gás', environment: 'Música ambiente baixa', accessibility: '', notes: '', promoOptOut: false}),
  row('e-tag', 'relationship-tag', {tagId: 'tag-fidelizada', tagLabel: 'Fidelizada', color: 'gold', assignedOn: '2026-10-26'}),
  row('e-loy-1', 'relationship-loyalty', {type: 'earn', points: 200, reason: 'Botox — 1ª aplicação do Clube do Botox', source: 'automatic', status: 'available', procedureId: botoxId, recordedOn: '2026-08-03', approvedBy: 'Equipe', approvedOn: '2026-08-03'}),
  row('e-loy-2', 'relationship-loyalty', {type: 'earn', points: 100, reason: 'Microagulhamento', source: 'automatic', status: 'available', procedureId: microId, recordedOn: '2026-07-22', approvedBy: 'Equipe', approvedOn: '2026-07-22'}),
  row('e-loy-3', 'relationship-loyalty', {type: 'earn', points: 50, reason: 'Pesquisa de satisfação respondida', source: 'manual', status: 'available', procedureId: null, recordedOn: '2026-11-07', approvedBy: 'Equipe', approvedOn: '2026-11-07'}),
  row('e-loy-4', 'relationship-loyalty', {type: 'earn', points: 50, reason: 'Bioestimulador de colágeno — 1ª sessão', source: 'automatic', status: 'pending', procedureId: bioId, recordedOn: '2026-10-15'}),
  row(referralId, 'relationship-referral', {referredName: 'Mariana Lopes', referredPersonId: null, status: 'converted', referredOn: '2026-10-05', scheduledOn: '2026-10-12', attendedOn: '2026-10-12', convertedOn: '2026-10-12', rewardType: 'fixed', rewardValue: 200, rewardPoints: null, rewardDescription: 'R$ 200 de crédito na carteira', rewardStatus: 'pending-approval', walletCreditId: null, notes: ''}),
  row('e-ref-2', 'relationship-referral', {referredName: 'Fernanda Alves', referredPersonId: null, status: 'scheduled', referredOn: '2026-11-02', scheduledOn: '2026-11-20', attendedOn: null, convertedOn: null, rewardType: 'fixed', rewardValue: 200, rewardPoints: null, rewardDescription: 'R$ 200 de crédito na carteira', rewardStatus: 'none', walletCreditId: null, notes: ''}),
  row('e-sur-1', 'relationship-survey', {kind: 'nps', templateName: 'Pesquisa de satisfação — pós-procedimento', score: 9, answers: [], comment: 'Atendimento excelente.', status: 'responded', sentOn: '2026-11-05', respondedOn: '2026-11-07', appointmentId: null, channel: 'whatsapp', followUp: null}),
  row('e-sur-2', 'relationship-survey', {kind: 'nps', templateName: 'Pesquisa de satisfação — pós-procedimento', score: 5, answers: [], comment: 'Demorou para responder no WhatsApp.', status: 'responded', sentOn: '2026-09-18', respondedOn: '2026-09-20', appointmentId: null, channel: 'whatsapp', followUp: {status: 'resolved', reason: 'Demora na resposta', contactedOn: '2026-09-21', actions: 'Ligação de desculpas.', responsible: 'Dra. Geane Lelis'}}),
  row(cashbackId, 'relationship-cashback', {campaignId: 'cb-filler-5', campaignName: 'Cashback preenchimento — 5%', percent: 5, amount: 45, status: 'pending', generatedOn: '2026-10-10', availableOn: '2026-11-09', usedOn: null, expiresOn: null, contractId, walletCreditId: null, usedAmount: 0, combineWithPoints: false, restriction: 'Válido para procedimentos, exceto produtos.', notes: ''}),
  row('e-aut-1', 'relationship-automation', {kind: 'birthday', status: 'active', frequencyDays: 365, nextRunOn: '2027-03-14', lastRunOn: null, templateId: 'tpl-birthday', notes: ''}),
  row('e-aut-2', 'relationship-automation', {kind: 'post-procedure', status: 'active', frequencyDays: 1, nextRunOn: null, lastRunOn: null, templateId: 'tpl-post-procedure', notes: ''}),
  row('e-aut-3', 'relationship-automation', {kind: 'satisfaction', status: 'active', frequencyDays: 30, nextRunOn: '2026-11-15', lastRunOn: null, templateId: 'tpl-satisfaction', notes: ''}),
  row('e-aut-4', 'relationship-automation', {kind: 'renewal', status: 'active', frequencyDays: 60, nextRunOn: '2026-12-01', lastRunOn: null, templateId: null, notes: ''}),
  row('e-int-1', 'relationship-interaction', {type: 'follow-up', subject: 'Orientações do dia do procedimento', notes: 'Orientações enviadas e confirmadas.', outcome: '', occurredOn: '2026-10-15', channel: 'whatsapp', sentVia: 'manual', procedureId: bioId, appointmentId: null, followUpKey: bioId + ':0', automatic: true}),
  row('e-int-2', 'relationship-interaction', {type: 'follow-up', subject: 'Bem-estar — 7 dias', notes: 'Sem queixas.', outcome: 'Sem queixas', occurredOn: '2026-10-22', channel: 'whatsapp', sentVia: 'manual', procedureId: bioId, appointmentId: null, followUpKey: bioId + ':7', automatic: true}),
  row('e-int-3', 'relationship-interaction', {type: 'whatsapp', subject: 'Confirmação da 2ª aplicação do Clube do Botox', notes: 'Confirmada a 2ª aplicação em 03/12/2026 às 14h.', outcome: 'Confirmado', occurredOn: '2026-11-06', channel: 'whatsapp', sentVia: 'manual', procedureId: null, appointmentId: null, followUpKey: null, automatic: false}),
  row('e-plan', 'planning', {mode: 'procedure-plan', title: 'Rejuvenescimento Global', scheduledOn: '2026-10-26', status: 'in_progress', items: [
   {id: planItemLabial, name: 'Preenchimento labial', procedureKey: 'filler', quantity: 1, unitPrice: 1890},
   {id: planItemMalar, name: 'Preenchimento malar', procedureKey: 'filler', quantity: 2, unitPrice: 1890},
   {id: planItemMandibular, name: 'Preenchimento mandibular', procedureKey: 'filler', quantity: 4, unitPrice: 1790},
   {id: planItemMento, name: 'Preenchimento de mento', procedureKey: 'filler', quantity: 2, unitPrice: 1790},
   {id: planItemLumina, name: 'Protocolo Lumina Skin', procedureKey: 'other', quantity: 4, unitPrice: 890},
  ]}),
  row('e-budget', 'budget', {mode: 'proposal', title: 'Rejuvenescimento Global — proposta apresentada', status: 'presented', presentedOn: '2026-10-26', planId: 'e-plan', items: [
   {id: proposalLabial, planItemId: planItemLabial, name: 'Preenchimento labial', procedureKey: 'filler', quantity: 1, unitPrice: 1890, status: 'pending', contractId},
   {id: proposalMalar, planItemId: planItemMalar, name: 'Preenchimento malar', procedureKey: 'filler', quantity: 1, unitPrice: 1890, status: 'pending'},
   {id: proposalMandibular, planItemId: planItemMandibular, name: 'Preenchimento mandibular', procedureKey: 'filler', quantity: 2, unitPrice: 1790, status: 'pending', contractId},
   {id: proposalLumina, planItemId: planItemLumina, name: 'Protocolo Lumina Skin', procedureKey: 'other', quantity: 4, unitPrice: 890, status: 'pending'},
  ]}),
  row(contractId, 'contract', {title: 'Rejuvenescimento Global — mandíbula e lábios', procedureKey: 'other', contractedOn: '2026-10-26', amount: 5196.5, status: 'active', proposalItems: [{id: proposalLabial, name: 'Preenchimento labial', quantity: 1}, {id: proposalMandibular, name: 'Preenchimento mandibular', quantity: 2}]}),
  row('e-appt', 'appointment', {title: 'Botox — 2ª aplicação do Clube do Botox', scheduledOn: '2026-12-03', scheduledTime: '14:00', status: 'scheduled', notes: ''}),
 ];
}

async function setup(t, overrides = {}) {
 const dom = new JSDOM('<!doctype html><body><div id="editor"></div><p id="rel-editor-error"></p></body>', {runScripts: 'outside-only'});
 const w = dom.window, d = w.document;
 w.structuredClone = structuredClone;
 w.confirm = () => true;
 w.HTMLDialogElement.prototype.showModal = function () {this.open = true;};
 w.HTMLDialogElement.prototype.close = function () {this.open = false;};
 w.eval(libScript);
 w.eval(uiScript);
 t.after(() => w.close());
 const esc = value => String(value ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])).replace(/'/g, '&#39;');
 const field = (label, control, help = '') => `<label><span>${label}</span>${control}<small>${help}</small></label>`;
 const input = (name, value = '', type = 'text', extra = '') => `<input name="${name}" type="${type}" value="${esc(value ?? '')}" ${extra}>`;
 const textarea = (name, value = '', rows = 3) => `<textarea name="${name}" rows="${rows}" maxlength="5000">${esc(value)}</textarea>`;
 const options = (values, selected) => values.map(([value, label]) => `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`).join('');
 const button = (label, attr, primary = false) => `<button type="button" class="btn ${primary ? 'primary' : 'secondary'}" ${attr}>${label}</button>`;
 const section = (title, action, body) => `<section><div><h3>${title}</h3>${action || ''}</div>${body}</section>`;
 const status = (value, text) => `<span class="chart-status ${esc(value)}">${esc(text || value)}</span>`;
 const cardDetails = (label, body) => body ? `<details><summary>${label}</summary><div>${body}</div></details>` : '';
 const empty = text => `<p>${text}</p>`;
 const money = value => 'R$ ' + Number(value || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
 const fmt = value => value || '';
 const entries = entriesFixture();
 const detail = {
  patient: {id: personId, name: 'Carla Ciclo Quatro Fictício', phone: '11999994444', total_spent: 21480, club_botox: true, club_skin: false, contact_preference: 'allowed'},
  procedures: [
   {id: botoxId, procedure_key: 'botox', procedure_name: 'Botox terço superior', performed_on: '2026-08-03', maintenance_on: '2026-12-03', status: 'active'},
   {id: microId, procedure_key: 'microneedling', procedure_name: 'Microagulhamento', performed_on: '2026-07-22', maintenance_on: '2026-08-21', status: 'active'},
   {id: bioId, procedure_key: 'biostimulator', procedure_name: 'Bioestimulador de colágeno', performed_on: '2026-10-15', maintenance_on: null, status: 'active'},
   {id: '40000000-0000-4000-8000-000000000006', procedure_key: 'filler', procedure_name: 'Preenchimento mandibular', performed_on: '2026-10-10', maintenance_on: null, status: 'active'},
  ],
  tasks: [{id: 't1', display_name: 'Confirmar 2ª aplicação do Clube do Botox em 03/12', scheduled_on: '2026-11-26', status: 'pending'}],
  history: [],
  appointments: [],
 };
 const controls = [{
  targetType: 'contract', targetId: contractId, title: 'Rejuvenescimento Global — mandíbula e lábios', total: 5196.5,
  items: [
   {id: proposalLabial, name: 'Preenchimento labial', quantity: 1, used: 0, unlocked: 1, available: 1, procedureKey: 'filler'},
   {id: proposalMandibular, name: 'Preenchimento mandibular', quantity: 2, used: 1, unlocked: 2, available: 1, procedureKey: 'filler'},
  ],
 }];
 const writes = [], apiCalls = [];
 const editor = d.querySelector('#editor');
 editor.close = () => {editor.innerHTML = '';};
 const templates = [
  {id: 'tpl-birthday', version: 1, name: 'Aniversário', category: 'promotional', body: 'Feliz aniversário, {{preferredName}}!', active: true},
  {id: 'tpl-post-procedure', version: 1, name: 'Pós-procedimento — orientações', category: 'clinical', body: 'Oi {{preferredName}}! Seguem as orientações do procedimento de hoje.', active: true},
  {id: 'tpl-satisfaction', version: 1, name: 'Pesquisa de satisfação', category: 'administrative', body: 'Oi {{preferredName}}, como foi sua experiência? {{surveyLink}}', active: true},
 ];
 const tagDefinitions = [
  {id: 'tag-fidelizada', version: 1, label: 'Fidelizada', color: 'gold', automatic: false},
  {id: 'tag-potencial-retorno', version: 1, label: 'Potencial retorno', color: 'blue', automatic: false},
 ];
 const settings = {googleReviewUrl: 'https://g.page/clinica-geane-demo', loyaltyRule: {pointsPerReal: 0.1, pointsPerAction: {referral: 80, survey: 20, review: 30}, minRedeem: 50, description: '1 ponto a cada R$ 10.'}, cashbackCampaigns: [{id: 'cb-filler-5', name: 'Cashback preenchimento — 5%', percent: 5, procedureKeys: ['filler'], active: true, releaseDays: 30, combineWithPoints: false}], surveyDelayDays: 30, whatsappConfigured: false};
 // Auditoria 14/12/2026: nada de mock inventando as 6 ações de
 // modelos/etiquetas/regras (era isso que mascarava o caminho vazio no
 // servidor). A aba fala com a rota real sobre um clinic_catalog
 // fictício em memória, semeado com os registros acima.
 const catalogRows = [
  ...templates.map(({id, version, ...data}) => ({id: 'rel-template-' + id, version, data})),
  ...tagDefinitions.map(({id, version, ...data}) => ({id: 'rel-tagdef-' + id, version, data})),
  {id: 'rel-settings-main', version: 1, data: settings},
 ];
 const catalogRequests = new Map();
 const catalogDb = (strings, ...values) => {
  const sql = strings.join('?');
  if (sql.includes('apply_clinic_catalog')) {
   const payload = JSON.parse(values[0]);
   const prior = catalogRequests.get(payload.requestId);
   if (prior) return [{result: {...prior, replayed: true}}];
   let row = catalogRows.find(item => item.id === payload.id);
   if ((row?.version || 0) !== payload.version) {const error = Error('O item mudou em outra janela.'); error.code = '40001'; throw error;}
   if (!row) {row = {id: payload.id, version: 0, data: null}; catalogRows.push(row);}
   row.data = structuredClone(payload.data); row.version++;
   const result = {id: row.id, version: row.version};
   catalogRequests.set(payload.requestId, result);
   return [{result}];
  }
  if (sql.includes('WHERE id LIKE')) {const prefix = String(values[0]).replace(/%$/, ''); return catalogRows.filter(row => row.id.startsWith(prefix)).map(row => structuredClone(row));}
  if (sql.includes('WHERE id=')) return catalogRows.filter(row => row.id === values[0]).map(row => structuredClone(row));
  throw Error('Consulta fictícia não prevista: ' + sql.slice(0, 80));
 };
 const settingsActions = ['relationship-templates', 'relationship-tag-definitions', 'relationship-settings', 'relationship-templates-save', 'relationship-tag-definitions-save', 'relationship-settings-save'];
 const callSettingsRoute = (action, body) => relationshipSettingsRoute(catalogDb, action, {method: action.endsWith('-save') ? 'POST' : 'GET', text: async () => JSON.stringify(body || {})}, {actorName: 'Teste'});
 const ui = w.GeanePatientRelationshipUI.install({
  esc, field, input, textarea, options, button, section, status, cardDetails, empty, money, fmt,
  today: () => '2026-11-08', icon: () => '', editor,
  person: () => detail.patient, identityData: () => ({birthDate: '1988-03-14', version: 1}),
  procedureName: proc => proc.procedure_name || proc.procedure_key || 'Procedimento',
  entries: kind => entries.filter(row => !row.archived && row.kind === kind),
  entry: id => entries.find(row => row.id === id),
  request: (row, kind, data) => ({personId, id: row?.id, version: row?.version || 0, kind, data, requestId: randomUUID()}),
  contractControls: () => controls,
  financeInstallments: () => [],
  walletLedger: () => null,
  walletCredits: () => [],
  financialSummary: () => '',
  overviewData: () => ({botoxClub: {endOn: '2026-12-31'}, patientOverview: null, budgets: [], planning: []}),
  history: () => [],
  detail: () => detail,
  modal: (title, html) => {editor.innerHTML = html; return true;},
  submit: (form, action, body) => {writes.push({action, body});},
  saved: async (action, body) => {writes.push({action, body}); if (settingsActions.includes(action)) return callSettingsRoute(action, body); return {result: {id: randomUUID(), version: 1}};},
  api: async action => {
   apiCalls.push(action);
   if (settingsActions.includes(action)) return callSettingsRoute(action);
   throw Error('Ação desconhecida: ' + action);
  },
  setTab: () => {},
  toast: () => {},
  canWrite: () => true,
  ...overrides,
 });
 const host = d.createElement('div');
 host.innerHTML = ui.render();
 d.body.append(host);
 const render = () => {host.innerHTML = ui.render(); ui.bind();};
 ui.bind();
 await settle();
 return {w, d, ui, host, render, writes, apiCalls, editor, entries, detail};
}

test('a visão geral mostra KPIs, a próxima ação vencida e as oportunidades derivadas', async t => {
 const {host} = await setup(t);
 assert.match(host.textContent, /350 disponíveis/);
 assert.match(host.textContent, /50 pendentes/);
 assert.match(host.textContent, /1 convertida/);
 assert.match(host.textContent, /NPS 9\/10/);
 assert.match(host.textContent, /Bioestimulador de colágeno/);
 assert.match(host.textContent, /Acompanhamento pós-procedimento/);
 assert.match(host.textContent, /Preenchimento malar/);
 assert.match(host.textContent, /Preenchimento de mento/);
 assert.match(host.textContent, /VIP/);
 assert.match(host.textContent, /Clube do Botox/);
 assert.match(host.textContent, /Recorrente/);
 assert.match(host.textContent, /Indicadora/);
 assert.match(host.textContent, /Fidelizada/);
 assert.match(host.textContent, /Cashback/);
 assert.match(host.textContent, /Nova interação/);
});

test('as oito áreas abrem pela subnavegação', async t => {
 const {host, render, ui} = await setup(t);
 for (const [view, label] of [['preferences', 'Preferências de relacionamento'], ['loyalty', 'Movimentos de pontos'], ['referrals', 'Nova indicação'], ['satisfaction', 'NPS geral'], ['automations', 'Régua pós-procedimento'], ['history', 'Histórico cronológico'], ['settings', 'Modelos de mensagens']]) {
  const button = host.querySelector(`[data-relx-view="${view}"]`);
  assert(button, 'falta o botão ' + view);
  assert(ui.handleClick(button));
  render();
  assert.match(host.textContent, new RegExp(label));
 }
});

test('fidelidade mostra o saldo e aprovar pontos pendentes gera o salvamento certo', async t => {
 const {host, render, writes, ui} = await setup(t);
 const button = host.querySelector('[data-relx-view="loyalty"]');
 assert(ui.handleClick(button));
 render();
 assert.match(host.textContent, /Pontos disponíveis/);
 assert.match(host.textContent, /Pontos pendentes/);
 assert.match(host.textContent, /Aguardando aprovação/);
 assert.match(host.textContent, /Cashback preenchimento — 5%/);
 assert.doesNotMatch(host.textContent, /available|pending/);
 const approve = host.querySelector('[data-relx-loyalty-approve]');
 assert(approve);
 assert(ui.handleClick(approve));
 await settle();
 assert.equal(writes.length, 1);
 assert.equal(writes[0].action, 'patient-chart-save');
 assert.equal(writes[0].body.kind, 'relationship-loyalty');
 assert.equal(writes[0].body.data.status, 'available');
});

test('indicação convertida: aprovar e liberar a recompensa passam pela ação dedicada', async t => {
 const {host, render, writes, ui, editor, entries} = await setup(t);
 const button = host.querySelector('[data-relx-view="referrals"]');
 assert(ui.handleClick(button));
 render();
 assert.match(host.textContent, /Mariana Lopes/);
 assert.match(host.textContent, /Aguardando aprovação/);
 const approve = host.querySelector('[data-relx-referral-approve]');
 assert(approve);
 assert(ui.handleClick(approve));
 await settle();
 assert.equal(writes[0].action, 'patient-chart-save');
 assert.equal(writes[0].body.data.rewardStatus, 'approved');
 entries.find(row => row.id === referralId).data.rewardStatus = 'approved';
 render();
 const release = host.querySelector('[data-relx-referral-release]');
 assert(release, 'falta o botão de liberar a recompensa aprovada');
 assert(ui.handleClick(release));
 const form = editor.querySelector('#relx-release-form');
 assert(form);
 form.dispatchEvent(new host.ownerDocument.defaultView.Event('submit', {cancelable: true, bubbles: true}));
 await settle();
 assert.equal(writes.at(-1).action, 'patient-chart-relationship-referral-release');
 assert.equal(writes.at(-1).body.referralId, referralId);
});

test('satisfação mostra o NPS como diferença percentual e a negativa resolvida', async t => {
 const {host, ui, render} = await setup(t);
 const button = host.querySelector('[data-relx-view="satisfaction"]');
 assert(ui.handleClick(button));
 render();
 assert.match(host.textContent, /NPS geral/);
 assert.match(host.textContent, /Promotoras \(9–10\)/);
 assert.match(host.textContent, /Detratoras \(0–6\)/);
 assert.match(host.textContent, /Avaliação negativa/);
 assert.match(host.textContent, /Resolvida/);
 assert.match(host.textContent, /Configurar link do Google/);
});

test('automações: sem tipo financeiro e régua com o passo vencido para acompanhar', async t => {
 const {host, ui, render, editor} = await setup(t);
 const button = host.querySelector('[data-relx-view="automations"]');
 assert(ui.handleClick(button));
 render();
 assert.match(host.textContent, /Cobranças financeiras nunca são automáticas/);
 assert.match(host.textContent, /Automações configuradas/);
 assert.match(host.textContent, /Mensagem de aniversário/);
 assert.match(host.textContent, /Retorno — 15 dias/);
 const followUp = host.querySelector(`[data-relx-followup="${bioId}:15"]`);
 assert(followUp);
 assert(ui.handleClick(followUp));
 const form = editor.querySelector('#relx-interaction-form');
 assert(form);
 assert.equal(form.elements.subject.value, 'Retorno — 15 dias');
 const newAutomation = host.querySelector('[data-relx-automation-new]');
 assert(ui.handleClick(newAutomation));
 await settle();
 const autoForm = editor.querySelector('#relx-automation-form');
 assert(autoForm);
 assert.doesNotMatch(autoForm.innerHTML, /finance-charge|payment-reminder|overdue-notice|collection/);
});

test('intercorrência registrada gera a interação e o alerta prioritário', async t => {
 const {host, ui, editor, writes} = await setup(t);
 const button = host.querySelector('[data-relx-new-interaction]');
 assert(ui.handleClick(button));
 const form = editor.querySelector('#relx-interaction-form');
 assert(form);
 form.elements.type.value = 'complaint';
 form.elements.type.dispatchEvent(new host.ownerDocument.defaultView.Event('change', {bubbles: true}));
 form.elements.subject.value = 'Dor e inchaço após o procedimento';
 form.elements.occurredOn.value = '2026-11-08';
 form.elements.notes.value = 'Paciente relatou dor intensa e inchaço no local.';
 form.elements.conducts.value = 'Orientada a procurar a clínica para avaliação presencial.';
 form.dispatchEvent(new host.ownerDocument.defaultView.Event('submit', {cancelable: true, bubbles: true}));
 await settle();
 await settle();
 assert.equal(writes.length, 2);
 assert.equal(writes[0].action, 'patient-chart-save');
 assert.equal(writes[0].body.kind, 'relationship-interaction');
 assert.equal(writes[0].body.data.type, 'complaint');
 assert.equal(writes[1].body.kind, 'relationship-complaint');
 assert.equal(writes[1].body.data.status, 'open');
});
