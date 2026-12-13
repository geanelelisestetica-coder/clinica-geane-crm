import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import {
  catalogClassificationOf, withCatalogClassification, birthdayCreditRule,
  planPricingForProcedure, defaultPricingBasis, pricingForProcedure,
} from '../lib/procedure-costing.js';
import { buildClinicCatalog, validateClinicCatalogItem } from '../lib/clinic-settings.js';

// Frente C (13/12/2026): classificação Avulso/Pacote/Plano de recorrência na
// Precificação, benefícios do plano e pagamento personalizado em 2 formas.
// Só dados fictícios.

test('migração defensiva classifica por type e, sem type, só por nome inequívoco', () => {
  assert.equal(catalogClassificationOf({ name: 'Botox', type: 'procedure' }), 'avulso');
  assert.equal(catalogClassificationOf({ name: 'Combo capilar', type: 'combo' }), 'pacote');
  assert.equal(catalogClassificationOf({ name: 'Clube 3x', type: 'annual-club' }), 'plano-recorrencia');
  assert.equal(catalogClassificationOf({ name: 'Glow 365 · Clube do Botox' }), 'plano-recorrencia');
  assert.equal(catalogClassificationOf({ name: 'Clube da Pele em Dia' }), 'plano-recorrencia');
  assert.equal(catalogClassificationOf({ name: 'Pacote full face' }), 'pacote');
  assert.equal(catalogClassificationOf({ name: 'Full face completo' }), 'avulso'); // nome ambíguo: não adivinha
  assert.equal(catalogClassificationOf({ name: 'X', classification: 'pacote', type: 'procedure' }), 'pacote');
});

test('catálogo existente ganha classificação, sessões e benefício padrão sem recadastrar', () => {
  const items = buildClinicCatalog([], { items: [] });
  const byId = new Map(items.map(item => [item.id, item]));
  const glow3 = byId.get('club-botox-3x');
  assert.equal(glow3.classification, 'plano-recorrencia');
  assert.equal(glow3.sessions, 3);
  assert.equal(glow3.plan.validityMonths, 12);
  assert.deepEqual(glow3.benefits.birthdayCredit, {
    enabled: true, amountCents: 20000, validity: 'birthday-month', excludedProcedures: ['Limpeza de pele'],
  });
  assert.equal(byId.get('club-botox-2x').sessions, 2);
  const pele = byId.get('club-skin');
  assert.equal(pele.classification, 'plano-recorrencia');
  assert.equal(pele.sessions, 12);
  assert.equal(pele.benefits.birthdayCredit.enabled, false);
  // Sem duplicar: um item por id, defaults não repetem.
  assert.equal(items.length, new Set(items.map(item => item.id)).size);
});

test('salvar plano persiste classificação, vigência, mensal, formas e benefício editado', () => {
  const saved = validateClinicCatalogItem({
    name: 'Glow 365 · Clube do Botox — 3 aplicações', classification: 'plano-recorrencia',
    procedureKey: 'botox', price: 2520, sessions: 3, clubKind: 'botox', description: '', active: true,
    minutes: 40, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null,
    plan: { validityMonths: 12, monthlyPriceCents: 21000, paymentMethods: ['Pix mensal', 'Boleto'] },
    benefits: { birthdayCredit: { enabled: true, amountCents: 25000, validity: 'birthday-month', excludedProcedures: ['Limpeza de pele', 'Peeling'] } },
  });
  assert.equal(saved.type, 'annual-club');
  assert.equal(saved.plan.monthlyPriceCents, 21000);
  assert.deepEqual(saved.plan.paymentMethods, ['Pix mensal', 'Boleto']);
  assert.equal(saved.benefits.birthdayCredit.amountCents, 25000);
  // Relacionamento/Início leem a regra do próprio item.
  const rule = birthdayCreditRule({ id: 'club-botox-3x', ...saved });
  assert.equal(rule.amountCents, 25000);
  assert.deepEqual(rule.excludedProcedures, ['Limpeza de pele', 'Peeling']);
  assert.equal(rule.validityLabel, 'Mês do aniversário');
  // Caminho antigo (só type, sem campos novos) continua salvando.
  const legacy = validateClinicCatalogItem({
    name: 'Clube 2x', type: 'annual-club', procedureKey: 'botox', price: 1740, sessions: null,
    clubKind: 'botox', description: '', active: true,
  });
  assert.equal(legacy.classification, 'plano-recorrencia');
  assert.equal(legacy.plan.monthlyPriceCents, 14500);
  assert.equal(legacy.benefits.birthdayCredit.amountCents, 20000);
  assert.throws(() => validateClinicCatalogItem({
    name: 'Plano X', classification: 'plano-recorrencia', procedureKey: 'other', price: 100,
    sessions: 2, clubKind: 'other', description: '', active: true,
    plan: { validityMonths: 0 }, benefits: null,
  }), /vigência/);
});

test('a conta do plano é a mesma por sessão, multiplicada, com margem visível', () => {
  const basis = defaultPricingBasis();
  const input = { minutes: 40, marginPercent: 30, insumos: [{ name: 'Toxina fictícia', quantity: 1, unit: 'un', unitCostCents: 30000 }], otherCostsCents: 0 };
  const one = pricingForProcedure(input, basis);
  const plan = planPricingForProcedure({ ...input, sessions: 3, currentPriceCents: 252000 }, basis);
  assert.equal(plan.perSessionBaseCents, one.baseCents);
  assert.equal(plan.sessionsBaseCents, one.baseCents * 3);
  assert.equal(plan.suggestedPriceCents, one.suggestedPriceCents * 3);
  assert.equal(plan.chargedMarginCents, 252000 - plan.sessionsBaseCents - Math.round(252000 * 0.2));
  assert.ok(plan.chargedMarginPercent > 0);
  assert.equal(planPricingForProcedure({ ...input, sessions: 0 }, basis), null);
});

const pricingLib = await readFile('public/pricing-lib.js', 'utf8');
const pricingUi = await readFile('public/pricing-ui.js', 'utf8');
const receiptUi = await readFile('public/receipt-ui.js', 'utf8');

function pricingSetup(t) {
  const dom = new JSDOM('<!doctype html><body><div id="records-section"></div></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(pricingLib.replace(/^export /gm, '').replace(/export \{[^}]*\};?/g, ''));
  // pricing-lib é ESM; no navegador ele expõe GeanePricingLib. Aqui o eval
  // acima roda o corpo e o bloco globalThis registra a lib.
  w.eval(pricingUi);
  const items = [
    { id: 'botox-avulso', name: 'Botox sessão avulsa', type: 'procedure', procedureKey: 'botox', price: 990, sessions: null, clubKind: null, active: true, version: 1, minutes: 40, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null },
    { id: 'club-botox-3x', name: 'Clube 3x', type: 'annual-club', procedureKey: 'botox', price: 2520, sessions: null, clubKind: 'botox', active: true, version: 2, minutes: 40, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null },
    { id: 'combo-capilar', name: 'Combo capilar', type: 'combo', procedureKey: 'hair', price: 900, sessions: 6, clubKind: null, active: true, version: 1, minutes: 30, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null },
  ];
  const writes = [];
  const ui = w.GeanePricingUI.install({
    esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toast: () => {},
    api: async (action, body) => {
      if (action === 'clinic-settings') return { items, notice: '', pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 };
      writes.push({ action, body });
      return { state: { items, notice: '', pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 } };
    },
  });
  return { w, d, ui, writes };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('Precificação mostra selo, filtro e editor do plano com benefícios', async t => {
  const { d, ui, writes } = pricingSetup(t);
  ui.render('gestao');
  await settle(); await settle();
  const text = d.querySelector('#pricing-section').textContent;
  assert.match(text, /Avulso/);
  assert.match(text, /Pacote/);
  assert.match(text, /Plano de recorrência/);
  // Filtro de planos deixa só o Glow.
  d.querySelector('[data-pricing-filter="plano-recorrencia"]').click();
  const cards = d.querySelectorAll('.pricing-summary');
  assert.equal(cards.length, 1);
  assert.match(cards[0].textContent, /3 aplicações/);
  assert.match(cards[0].textContent, /cuidado de 1 ano/);
  // Abre o plano: sessões inferidas, vigência 12, mensal e benefícios.
  d.querySelector('[data-pricing-open="club-botox-3x"]').click();
  const card = d.querySelector('[data-pricing-card="club-botox-3x"]');
  assert.ok(card);
  assert.equal(card.querySelector('[data-field="sessions"]').value, '3');
  assert.equal(card.querySelector('[data-field="validityMonths"]').value, '12');
  assert.equal(card.querySelector('[data-field="monthlyPrice"]').value, '210,00');
  assert.equal(card.querySelector('[data-field="birthdayAmount"]').value, '200,00');
  assert.equal(card.querySelector('[data-field="birthdayExcluded"]').value, 'Limpeza de pele');
  assert.match(card.textContent, /Custo das 3 sessões/);
  assert.match(card.textContent, /Margem do plano/);
  // Edita o benefício e salva: persiste no item, sem duplicar cadastro.
  const amount = card.querySelector('[data-field="birthdayAmount"]');
  amount.value = '250,00';
  amount.dispatchEvent(new d.defaultView.Event('input', { bubbles: true }));
  card.querySelector('[data-pricing-save="club-botox-3x"]').click();
  await settle(); await settle();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.id, 'club-botox-3x');
  assert.equal(writes[0].body.data.classification, 'plano-recorrencia');
  assert.equal(writes[0].body.data.type, 'annual-club');
  assert.equal(writes[0].body.data.benefits.birthdayCredit.amountCents, 25000);
  assert.equal(writes[0].body.data.plan.monthlyPriceCents, 21000);
});

test('pagamento personalizado em 2 formas confere o total e valida com clareza', async t => {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(receiptUi);
  const form = d.createElement('form');
  form.innerHTML = w.GeaneReceiptUI.render({ date: '2026-12-13', gross: 5240, net: 5240 }, { allowSplit: true });
  d.body.append(form);
  w.GeaneReceiptUI.bind(form);
  assert.match(form.textContent, /Personalizada · combina 2 formas/);
  const checkbox = form.querySelector('[name="splitPayment"]');
  checkbox.checked = true;
  checkbox.dispatchEvent(new w.Event('change', { bubbles: true }));
  const parts = [...form.querySelectorAll('[data-receipt-split-part]')];
  const first = parts[0].querySelector('[name="gross"]');
  first.value = '2000';
  first.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(parts[1].querySelector('[name="gross"]').value, '3240');
  assert.match(form.querySelector('[data-receipt-split-total]').textContent, /conferido/);
  const secondMethod = parts[1].querySelector('[name="paymentMethod"]');
  secondMethod.value = 'Cartão de crédito';
  secondMethod.dispatchEvent(new w.Event('change', { bubbles: true }));
  const mode = parts[1].querySelector('[name="receiptMode"]');
  mode.value = 'monthly';
  mode.dispatchEvent(new w.Event('change', { bubbles: true }));
  const read = w.GeaneReceiptUI.read(form);
  assert.equal(read.gross, 2000);
  assert.equal(read.additionalReceipts[0].gross, 3240);
  assert.equal(read.gross + read.additionalReceipts[0].gross, 5240);
  // Primeira forma cobrindo tudo: segunda zera e a leitura recusa.
  first.value = '6000';
  first.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(parts[1].querySelector('[name="gross"]').value, '0');
  assert.throws(() => w.GeaneReceiptUI.read(form), /maior que zero|somar o valor total/);
});
