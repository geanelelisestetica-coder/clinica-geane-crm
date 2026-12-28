import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { catalogComponentsTotals, normalizeCatalogComponents } from '../lib/procedure-costing.js';
import { validateClinicCatalogItem } from '../lib/clinic-settings.js';

// 28/12/2026 — Geane precificando: "Tipo o clube do botox: são 1 full face
// e 2 superior completo... aí quero poder adicionar os procedimentos e ir
// modificando pra precificar". Exemplo real dela, dados fictícios de tela:
// full face avulso R$ 1.500 + 2× terço superior completo R$ 990 = R$ 3.480
// no avulso; clube a R$ 2.952 (12× R$ 246) = desconto de R$ 528 (15,2%).

test('a conta da composição: soma no avulso, preço do clube e desconto', () => {
  const totals = catalogComponentsTotals([
    { catalogId: 'botox-full-face', name: 'Botox full face', quantity: 1, unitPriceCents: 150000 },
    { catalogId: 'botox-superior', name: 'Botox terço superior completo', quantity: 2, unitPriceCents: 99000 },
  ], 295200);
  assert.equal(totals.avulsoCents, 348000);
  assert.equal(totals.sessions, 3);
  assert.equal(totals.discountCents, 52800);
  assert.equal(totals.discountPercent, 15.2);
  assert.throws(() => normalizeCatalogComponents([{ catalogId: 'x', name: 'X', quantity: 0, unitPriceCents: 100 }]), /quantidade/);
  assert.throws(() => normalizeCatalogComponents([
    { catalogId: 'x', name: 'X', quantity: 1, unitPriceCents: 100 },
    { catalogId: 'x', name: 'X', quantity: 1, unitPriceCents: 100 },
  ]), /avulsos/);
});

test('salvar o clube persiste a composição; avulso não guarda composição', () => {
  const saved = validateClinicCatalogItem({
    name: 'Glow 365 · Clube do Botox', classification: 'plano-recorrencia', procedureKey: 'botox',
    price: 2952, sessions: 3, clubKind: 'botox', description: '', active: true,
    minutes: 60, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null,
    plan: { validityMonths: 12, monthlyPriceCents: 24600, paymentMethods: ['Pix mensal'] },
    components: [
      { catalogId: 'botox-full-face', name: 'Botox full face', quantity: 1, unitPriceCents: 150000 },
      { catalogId: 'botox-superior', name: 'Botox terço superior completo', quantity: 2, unitPriceCents: 99000 },
    ],
  });
  assert.equal(saved.components.length, 2);
  assert.equal(saved.components[1].quantity, 2);
  const avulso = validateClinicCatalogItem({
    name: 'Botox full face', classification: 'avulso', procedureKey: 'botox', price: 1500,
    sessions: null, clubKind: null, description: '', active: true,
    components: [{ catalogId: 'x', name: 'X', quantity: 1, unitPriceCents: 100 }],
  });
  assert.deepEqual(avulso.components, []);
});

const pricingLib = await readFile('public/pricing-lib.js', 'utf8');
const pricingUi = await readFile('public/pricing-ui.js', 'utf8');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('tela: adicionar avulsos, mudar quantidade, desconto % e salvar persiste', async t => {
  const dom = new JSDOM('<!doctype html><body><div id="records-section"></div></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(pricingLib.replace(/^export /gm, '').replace(/export \{[^}]*\};?/g, ''));
  w.eval(pricingUi);
  let items = [
    { id: 'botox-full-face', name: 'Botox full face', type: 'procedure', procedureKey: 'botox', price: 1500, sessions: null, clubKind: null, active: true, version: 1, minutes: 60, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null },
    { id: 'botox-superior', name: 'Botox terço superior completo', type: 'procedure', procedureKey: 'botox', price: 990, sessions: null, clubKind: null, active: true, version: 1, minutes: 60, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null },
    { id: 'club-botox', name: 'Glow 365 · Clube do Botox', type: 'annual-club', procedureKey: 'botox', price: 2952, sessions: 3, clubKind: 'botox', active: true, version: 1, minutes: 60, marginPercent: 30, otherCostsCents: 0, insumos: [], cadencia: null },
  ];
  const writes = [];
  const ui = w.GeanePricingUI.install({
    esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toast: () => {},
    api: async (action, body) => {
      if (action === 'clinic-settings') return { items, notice: '', pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 };
      writes.push({ action, body });
      // Servidor fictício valida como o real e devolve o estado salvo.
      const data = validateClinicCatalogItem(body.data);
      items = items.map(item => item.id === body.id ? { ...item, ...data, version: item.version + 1 } : item);
      return { state: { items, notice: '', pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 } };
    },
  });
  ui.render('gestao');
  await settle(); await settle();
  d.querySelector('[data-pricing-open="club-botox"]').click();
  await settle();
  const text = () => d.querySelector('[data-pricing-card="club-botox"]').textContent.replace(/\s+/g, ' ');
  assert.match(text(), /Procedimentos avulsos do plano/);

  const add = async id => {
    d.querySelector('[data-component-select="club-botox"]').value = id;
    d.querySelector('[data-component-add="club-botox"]').click();
    await settle();
  };
  await add('botox-full-face');
  await add('botox-superior');
  // Quantidade do terço superior: 1 → 2, recalcula na hora.
  const qty = d.querySelector('[data-field="componentQuantity"][data-index="1"]');
  qty.value = '2';
  qty.dispatchEvent(new w.Event('input', { bubbles: true }));
  await settle();
  assert.match(text(), /Soma no avulso \(3 sessões\)\s*R\$ 3\.480,00/);
  assert.match(text(), /Desconto \/ economia da paciente\s*R\$ 528,00 · 15,2%/);
  assert.match(text(), /Equivale a 12× de\s*R\$ 246,00\/mês/);
  assert.equal(d.querySelector('[data-field="sessions"]').value, '3');

  // Digitar desconto de 20% ajusta preço total e mensal.
  const pct = d.querySelector('[data-field="componentsDiscountPercent"]');
  pct.value = '20';
  pct.dispatchEvent(new w.Event('input', { bubbles: true }));
  await settle();
  assert.equal(d.querySelector('[data-field="price"]').value, '2784,00');
  assert.equal(d.querySelector('[data-field="monthlyPrice"]').value, '232,00');
  // Volta para o preço dela antes de salvar.
  const price = d.querySelector('[data-field="price"]');
  price.value = '2952,00';
  price.dispatchEvent(new w.Event('input', { bubbles: true }));
  await settle();

  d.querySelector('[data-pricing-save="club-botox"]').click();
  await settle(); await settle();
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0].body.data.components)), [
    { catalogId: 'botox-full-face', name: 'Botox full face', quantity: 1, unitPriceCents: 150000 },
    { catalogId: 'botox-superior', name: 'Botox terço superior completo', quantity: 2, unitPriceCents: 99000 },
  ]);
  assert.match(d.querySelector('#pricing-notice').textContent, /salvo/i);
  // Depois de salvar (repintou do estado do servidor), a composição continua.
  assert.match(text(), /Soma no avulso \(3 sessões\)\s*R\$ 3\.480,00/);

  // Remover um avulso recalcula a soma.
  d.querySelector('[data-component-remove="club-botox:0"]').click();
  await settle();
  assert.match(text(), /Soma no avulso \(2 sessões\)\s*R\$ 1\.980,00/);
});
