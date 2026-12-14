import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import {
  defaultPricingBasis, clinicalHourCents, pricingForProcedure,
  procedureCostCents, checkPriceAgainstCost, applySupplyUnitCost, aggregateSupplies,
} from '../lib/procedure-costing.js';
import { buildClinicCatalog, clinicPricingPayload, validateClinicCatalogItem } from '../lib/clinic-settings.js';
import { deleteClinicCatalog } from '../lib/clinic-settings-repository.js';
import { validateContractTerms, buildContractControl } from '../lib/contract-control.js';
import { normalizeOfferPricing } from '../lib/offer-pricing.js';
import { prepareContractPayment } from '../lib/patient-chart-contract-payment.js';
import { calculateFinanceInstallment } from '../lib/finance-engine.js';
import { randomUUID } from 'node:crypto';

// Frente C (13/12/2026, noite): precificação com sub-abas, insumos editáveis,
// desativar/apagar, aplicar novo valor, trava abaixo do custo + cortesia e
// tipo de cobrança "Outro". Só dados fictícios.

const basis = defaultPricingBasis();
const toxina = { name: 'Toxina fictícia', quantity: 1, unit: 'un.', unitCostCents: 30000 };

test('preço de custo empata a conta (margem zero) e a trava bloqueia abaixo dele', () => {
  assert.equal(clinicalHourCents(basis), 12567); // R$ 125,67
  const item = { name: 'Botox fictício', type: 'procedure', minutes: 40, insumos: [toxina], otherCostsCents: 0 };
  const cost = procedureCostCents(item, basis);
  const suggested = pricingForProcedure({ ...item, marginPercent: 30 }, basis).suggestedPriceCents;
  assert.ok(cost > 0 && cost < suggested);
  // Custo = (tempo + insumos + outros) / (1 - 20%)
  const baseCents = Math.round(12567 * 40 / 60) + 30000;
  assert.equal(cost, Math.round(baseCents / 0.8));
  assert.equal(checkPriceAgainstCost({ amountCents: cost - 1, costCents: cost }).ok, false);
  assert.equal(checkPriceAgainstCost({ amountCents: cost, costCents: cost }).ok, true);
  assert.equal(checkPriceAgainstCost({ amountCents: 1, costCents: cost, courtesy: true }).ok, true);
  assert.equal(checkPriceAgainstCost({ amountCents: 1, costCents: null }).ok, true);
  // Pacote/plano: custo multiplica pelas sessões.
  const plan = { ...item, type: 'annual-club', classification: 'plano-recorrencia', sessions: 3 };
  assert.equal(procedureCostCents(plan, basis), cost * 3);
  assert.equal(procedureCostCents({ ...item, minutes: null }, basis), null);
});

test('editar custo do insumo vale para todos os procedimentos e recalcula o sugerido', () => {
  const items = [
    { id: 'a', name: 'Proc A', minutes: 40, marginPercent: 30, insumos: [toxina], otherCostsCents: 0 },
    { id: 'b', name: 'Proc B', minutes: 30, marginPercent: 30, insumos: [{ ...toxina, quantity: 2 }, { name: 'Gase fictícia', quantity: 1, unit: 'un.', unitCostCents: 50 }], otherCostsCents: 0 },
    { id: 'c', name: 'Proc C', minutes: 30, marginPercent: 30, insumos: [], otherCostsCents: 0 },
  ];
  const panel = aggregateSupplies(items);
  assert.equal(panel.length, 2);
  assert.equal(panel.find(row => row.name === 'Toxina fictícia').usages.length, 2);
  const before = pricingForProcedure(items[0], basis).suggestedPriceCents;
  const changed = applySupplyUnitCost(items, { name: 'toxina fictícia', unit: 'un.', unitCostCents: 36000 });
  assert.deepEqual(changed.map(row => row.id), ['a', 'b']);
  assert.equal(changed[0].insumos[0].unitCostCents, 36000);
  assert.equal(changed[1].insumos[1].unitCostCents, 50); // outro insumo intacto
  assert.ok(pricingForProcedure(changed[0], basis).suggestedPriceCents > before);
  assert.equal(items[0].insumos[0].unitCostCents, 30000); // original não muta
});

test('desativado e apagado somem das escolhas novas; payload leva o custo', () => {
  const items = [
    { id: 'ativo', name: 'Ativo fictício', type: 'procedure', procedureKey: 'other', price: 500, active: true, minutes: 40, insumos: [toxina], otherCostsCents: 0 },
    { id: 'off', name: 'Desativado fictício', type: 'procedure', procedureKey: 'other', price: 500, active: false, minutes: 40, insumos: [], otherCostsCents: 0 },
  ];
  const payload = clinicPricingPayload(items, '', basis);
  assert.deepEqual(payload.items.map(row => row.id), ['ativo']);
  assert.ok(payload.items[0].costCents > 0);
  // Lápide suprime até o item default/publicado de mesmo id.
  const catalog = buildClinicCatalog(
    [{ id: 'club-botox-2x', version: 3, data: { name: 'Clube 2x', type: 'annual-club', procedureKey: 'botox', price: 1740, sessions: 2, clubKind: 'botox', description: '', active: false, deleted: true } }],
    { items: [] },
  );
  assert.equal(catalog.some(row => row.id === 'club-botox-2x'), false);
  assert.equal(validateClinicCatalogItem({ name: 'X fictício', type: 'procedure', procedureKey: 'other', price: 10, sessions: null, description: '', active: true, deleted: true }).deleted, true);
});

function fakeDb({ history = 0, savedRows = [] } = {}) {
  const rows = [...savedRows];
  const db = (parts, ...values) => {
    const sql = parts.join('?');
    if (sql.includes('clinic_catalog_history')) return Promise.resolve([{ count: history }]);
    if (sql.includes('apply_clinic_catalog')) {
      const payload = JSON.parse(values[0]);
      let row = rows.find(r => r.id === payload.id);
      if (!row) { row = { id: payload.id, version: 0 }; rows.push(row); }
      row.data = payload.data; row.version += 1;
      return Promise.resolve([{ result: { id: row.id, version: row.version } }]);
    }
    if (sql.includes('FROM geane_sheet.clinic_catalog')) return Promise.resolve(JSON.parse(JSON.stringify(rows)));
    throw Error('query inesperada: ' + sql);
  };
  return { db, rows };
}
const noPublished = { readPublished: async () => ({ items: [] }) };

test('apagar com histórico é bloqueado explicando desativar; sem histórico apaga', async () => {
  const saved = [{ id: 'proc-ficticio', version: 2, data: { name: 'Proc fictício', type: 'procedure', procedureKey: 'other', price: 500, sessions: null, description: '', active: true } }];
  const body = { id: 'proc-ficticio', version: 2, requestId: '11111111-1111-4111-8111-111111111111' };
  const withHistory = fakeDb({ history: 3, savedRows: JSON.parse(JSON.stringify(saved)) });
  await assert.rejects(deleteClinicCatalog(withHistory.db, body, {}, noPublished), /histórico vinculado.*Desative/s);
  assert.equal(withHistory.rows[0].data.deleted, undefined); // nada apagado
  const clean = fakeDb({ history: 0, savedRows: JSON.parse(JSON.stringify(saved)) });
  const result = await deleteClinicCatalog(clean.db, body, {}, noPublished);
  assert.equal(result.state.items.some(row => row.id === 'proc-ficticio'), false);
  assert.equal(clean.rows[0].data.deleted, true); // lápide, linha preservada
});

test('tipo Outro: termos sem sessões/vigência, financeiro normal, fora das métricas', async () => {
  const terms = validateContractTerms({ type: 'other', items: [{ id: 'primary', name: 'Curso dividido', quantity: 1 }], release: 'immediate', paymentMethod: 'Pix mensal' });
  assert.equal(terms.type, 'other');
  assert.equal(terms.startOn, null);
  assert.throws(() => validateContractTerms({ type: 'other', items: [{ id: 'a', name: 'X', quantity: 2 }], release: 'immediate', paymentMethod: 'Pix' }), /Outro/);
  // Cortesia persiste nos termos e no snapshot de preço.
  assert.equal(validateContractTerms({ type: 'single', items: [{ id: 'primary', name: 'Botox fictício', quantity: 1 }], release: 'immediate', paymentMethod: 'Pix', courtesy: true }).courtesy, true);
  const pricing = normalizeOfferPricing({ catalogId: 'x', name: 'Botox fictício', listPrice: 990, unitPrice: 100, agreedPrice: 100, priceOverride: true, discountType: 'percent', discountValue: 0, finalPrice: 100, sessions: null, isCombo: false, source: 'clinic-catalog', courtesy: true, costCents: 48100 });
  assert.equal(pricing.courtesy, true);
  assert.equal(pricing.costCents, 48100);
  // Métricas: contrato Outro não fecha funil nem conta procedimento.
  const metricsSource = await readFile('public/clinic-metrics.js', 'utf8');
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  dom.window.eval(metricsSource);
  const patient = { id: 'p1', name: 'Maria Luiza fictícia', appointments: [{ scheduled_on: '2026-12-01', status: 'completed' }], procedures: [], contracts: [{ id: 'c1', data: { status: 'active', terms: { type: 'other' } } }] };
  const metrics = dom.window.GeaneClinicMetrics.buildClinicMetrics({ patients: [patient], today: '2026-12-13' });
  assert.equal(metrics.topProcedures.length, 0);
  assert.equal(metrics.stages.find(stage => stage.id === 'closed').count, 0);
  // Financeiro: parcelas e a receber como nas demais contratações.
  const contractId = randomUUID();
  const result = await prepareContractPayment({
    contractId, personId: randomUUID(), patient: { name: 'Maria Luiza fictícia' },
    body: { requestId: randomUUID(), data: { amount: 1200, title: 'Curso dividido', contractedOn: '2026-12-13', chartData: {}, terms }, payment: { installments: 12, firstDueOn: '2027-01-10' } },
  });
  assert.equal(result.receipt.data.sale, 1200);
  assert.equal(result.balance, 1200);
  assert.equal(calculateFinanceInstallment(result.installment.data, '2026-12-13').balance, 1200);
  assert.equal(result.installment.data.installments, 12);
  dom.window.close();
});

// ---- UI da precificação (jsdom) ----
const pricingLib = await readFile('public/pricing-lib.js', 'utf8');
const pricingUi = await readFile('public/pricing-ui.js', 'utf8');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function pricingSetup(t, { deleteError = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><div id="records-section"></div></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(pricingLib.replace(/^export /gm, ''));
  w.eval(pricingUi);
  let items = [
    { id: 'botox-ficticio', name: 'Botox fictício', type: 'procedure', procedureKey: 'botox', price: 990, sessions: null, clubKind: null, active: true, version: 1, minutes: 40, marginPercent: 30, otherCostsCents: 0, insumos: [toxina], cadencia: null },
    { id: 'peeling-ficticio', name: 'Peeling fictício', type: 'procedure', procedureKey: 'peeling', price: 450, sessions: null, clubKind: null, active: true, version: 1, minutes: 30, marginPercent: 30, otherCostsCents: 0, insumos: [{ ...toxina, quantity: 0 }].filter(row => row.quantity > 0), cadencia: null },
  ];
  const writes = [];
  const state = () => ({ items: JSON.parse(JSON.stringify(items)), notice: '', pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 });
  const ui = w.GeanePricingUI.install({
    esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toast: () => {},
    api: async (action, body) => {
      if (action === 'clinic-settings') return state();
      writes.push({ action, body });
      if (action === 'clinic-catalog-delete') {
        if (deleteError) throw Error(deleteError);
        items = items.filter(row => row.id !== body.id);
        return { state: state() };
      }
      const index = items.findIndex(row => row.id === body.id);
      const saved = { ...body.data, id: body.id, version: (items[index]?.version || 0) + 1 };
      if (index >= 0) items[index] = saved; else items.push(saved);
      return { state: state() };
    },
  });
  return { w, d, ui, writes, getItems: () => items };
}

test('sub-abas abrem só o que clicar; lista compacta com selo, tempo, atual e sugerido', async t => {
  const { d, ui } = pricingSetup(t);
  ui.render('gestao');
  await settle(); await settle();
  const section = d.querySelector('#pricing-section');
  assert.deepEqual([...section.querySelectorAll('[data-pricing-subtab]')].map(el => el.textContent), ['Hora clínica', 'Lista de insumos', 'Procedimentos']);
  // Abre em Procedimentos: sem base da hora nem painel de insumos na tela.
  assert.equal(section.querySelector('.pricing-basis'), null);
  assert.equal(section.querySelector('.pricing-supplies-panel'), null);
  const row = section.querySelector('[data-pricing-open="botox-ficticio"]').closest('.pricing-row');
  assert.match(row.textContent, /Avulso/);
  assert.match(row.textContent, /40 min/);
  assert.match(row.textContent, /990/);
  assert.match(row.textContent, /Sugerido/);
  section.querySelector('[data-pricing-subtab="hora"]').click();
  assert.ok(section.querySelector('.pricing-basis'));
  assert.equal(section.querySelector('.pricing-list'), null);
  section.querySelector('[data-pricing-subtab="insumos"]').click();
  assert.ok(section.querySelector('.pricing-supplies-panel'));
  assert.equal(section.querySelector('.pricing-basis'), null);
});

test('painel de insumos edita custo, salva nos procedimentos e adiciona insumo novo', async t => {
  const { d, ui, writes, getItems } = pricingSetup(t);
  ui.render('gestao');
  await settle(); await settle();
  const section = d.querySelector('#pricing-section');
  section.querySelector('[data-pricing-subtab="insumos"]').click();
  section.querySelector('[data-supply-panel-edit="0"]').click();
  const costInput = section.querySelector('[data-supply-edit="cost"]');
  assert.equal(costInput.value, '300');
  costInput.value = '360,00';
  section.querySelector('[data-supply-panel-save="0"]').click();
  await settle(); await settle();
  assert.equal(getItems().find(row => row.id === 'botox-ficticio').insumos[0].unitCostCents, 36000);
  assert.match(section.querySelector('#pricing-notice').textContent, /sugeridos recalculados/);
  // Adicionar insumo novo no peeling.
  section.querySelector('[data-supply-new="name"]').value = 'Ácido fictício';
  section.querySelector('[data-supply-new="unit"]').value = 'ml';
  section.querySelector('[data-supply-new="cost"]').value = '25,50';
  section.querySelector('[data-supply-new="quantity"]').value = '2';
  section.querySelector('[data-supply-new="procedure"]').value = 'peeling-ficticio';
  section.querySelector('[data-supply-panel-add]').click();
  await settle(); await settle();
  const peeling = getItems().find(row => row.id === 'peeling-ficticio');
  assert.equal(peeling.insumos[0].name, 'Ácido fictício');
  assert.equal(peeling.insumos[0].unitCostCents, 2550);
  assert.ok(writes.length >= 2);
});

test('aplicar novo valor só para novos, desativar/reativar e apagar com confirmação', async t => {
  const { d, ui, writes, getItems } = pricingSetup(t);
  ui.render('gestao');
  await settle(); await settle();
  const section = d.querySelector('#pricing-section');
  section.querySelector('[data-pricing-open="botox-ficticio"]').click();
  const price = section.querySelector('[data-field="price"]');
  price.value = '1.100,00';
  price.dispatchEvent(new d.defaultView.Event('input', { bubbles: true }));
  price.dispatchEvent(new d.defaultView.Event('change', { bubbles: true }));
  const apply = section.querySelector('[data-pricing-apply="botox-ficticio"]');
  assert.ok(apply, 'botão Aplicar novo valor aparece ao mudar o preço');
  apply.click();
  assert.match(section.querySelector('.pricing-confirm').textContent, /Contratos e orçamentos já feitos continuam/);
  section.querySelector('[data-pricing-confirm-ok]').click();
  await settle(); await settle();
  assert.equal(getItems().find(row => row.id === 'botox-ficticio').price, 1100);
  assert.match(section.querySelector('#pricing-notice').textContent, /Novo valor aplicado.*novos cadastros e contratações.*Contratos antigos intactos/);
  // Desativar com confirmação.
  section.querySelector('[data-pricing-toggle-active="botox-ficticio"]').click();
  assert.match(section.querySelector('.pricing-confirm').textContent, /some de contratação, agenda e orçamento/);
  section.querySelector('[data-pricing-confirm-ok]').click();
  await settle(); await settle();
  assert.equal(getItems().find(row => row.id === 'botox-ficticio').active, false);
  assert.match(section.textContent, /Desativado/);
  // Reativar direto.
  section.querySelector('[data-pricing-toggle-active="botox-ficticio"]').click();
  await settle(); await settle();
  assert.equal(getItems().find(row => row.id === 'botox-ficticio').active, true);
  // Apagar com confirmação.
  section.querySelector('[data-pricing-delete="peeling-ficticio"], [data-pricing-back]')?.click();
  section.querySelector('[data-pricing-open="peeling-ficticio"]')?.click();
  section.querySelector('[data-pricing-delete="peeling-ficticio"]').click();
  assert.match(section.querySelector('.pricing-confirm').textContent, /Só apaga se não houver histórico/);
  section.querySelector('[data-pricing-confirm-ok]').click();
  await settle(); await settle();
  assert.equal(getItems().some(row => row.id === 'peeling-ficticio'), false);
  assert.ok(writes.some(write => write.action === 'clinic-catalog-delete'));
});

test('apagar com histórico mostra o bloqueio e orienta desativar', async t => {
  const { d, ui } = pricingSetup(t, { deleteError: '"Botox fictício" já tem histórico vinculado (2 registros), então não pode ser apagado. Desative o procedimento.' });
  ui.render('gestao');
  await settle(); await settle();
  const section = d.querySelector('#pricing-section');
  section.querySelector('[data-pricing-open="botox-ficticio"]').click();
  section.querySelector('[data-pricing-delete="botox-ficticio"]').click();
  section.querySelector('[data-pricing-confirm-ok]').click();
  await settle(); await settle();
  assert.match(section.querySelector('#pricing-notice').textContent, /histórico vinculado.*Desative/);
  assert.ok(section.querySelector('[data-pricing-toggle-active="botox-ficticio"]'));
});

// ---- Trava na contratação (procedure-pricing-ui) ----
const procedurePricingUi = await readFile('public/procedure-pricing-ui.js', 'utf8');
test('contratação abaixo do custo bloqueia mostrando custo × valor; cortesia libera', async t => {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(procedurePricingUi);
  const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const field = (name, control) => `<label class="rel-field"><span>${name}</span>${control}</label>`;
  const items = [
    { id: 'botox-ficticio', name: 'Botox fictício', procedureKey: 'botox', price: 990, sessions: null, isCombo: false, source: 'clinic-catalog', costCents: 48100 },
    { id: 'off-ficticio', name: 'Desativado fictício', procedureKey: 'other', price: 100, sessions: null, isCombo: false, source: 'clinic-catalog', active: false },
  ];
  d.body.innerHTML = `<form>${w.GeaneProcedurePricingUI.render({ esc, field })}<input name="amount"><select name="procedureKey"><option value="botox">Botox</option><option value="other">Outros</option></select><input name="chartName"><input name="quantity" value="1"><input name="sessionCount"><input name="chartIsCombo" type="checkbox"><select name="groupId"><option value="">Individual</option><option value="new">Novo</option></select><input name="newGroupName"></form>`;
  const form = d.querySelector('form');
  const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
  const binding = w.GeaneProcedurePricingUI.bind(form, { api: async () => ({ items, source: 'clinic-catalog' }), money });
  await binding.ready;
  // Desativado não aparece nas escolhas novas.
  assert.equal([...form.elements.pricingCatalogId.options].some(option => option.value === 'off-ficticio'), false);
  form.elements.pricingCatalogId.value = 'botox-ficticio';
  form.elements.pricingCatalogId.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(form.elements.amount.value, '990');
  assert.equal(d.querySelector('#procedure-cost-guard').hidden, true);
  form.elements.amount.value = '300';
  form.elements.amount.dispatchEvent(new w.Event('input', { bubbles: true }));
  const guard = d.querySelector('#procedure-cost-guard');
  assert.equal(guard.hidden, false);
  assert.match(guard.textContent, /abaixo do preço de custo: custo R\$\s?481,00 × valor R\$\s?300,00/);
  assert.throws(() => binding.read(), /abaixo do preço de custo/);
  form.elements.pricingCourtesy.checked = true;
  form.elements.pricingCourtesy.dispatchEvent(new w.Event('change', { bubbles: true }));
  const read = binding.read();
  assert.equal(read.courtesy, true);
  assert.equal(read.costCents, 48100);
  assert.equal(read.finalPrice, 300);
});
