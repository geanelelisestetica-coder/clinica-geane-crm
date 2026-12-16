import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import {
  defaultPricingBasis, pricingForProcedure, validatePricingSupplies,
  supplyUnitCostFromPackage, applySupplyEdit, removeSupply, aggregateSupplies,
} from '../lib/procedure-costing.js';
import { validateClinicCatalogItem } from '../lib/clinic-settings.js';

// Insumos (13/12/2026): editar/apagar e embalagem de compra (caixa com 100)
// calculando o custo por unidade de consumo (unidade, ml, sessão).
const basis = defaultPricingBasis();
const agulha = { name: 'Agulha fictícia', quantity: 3, unit: 'unidade', unitCostCents: 12 };
const items = () => ([
  { id: 'a', name: 'Proc A', minutes: 40, marginPercent: 30, insumos: [agulha, { name: 'Gase fictícia', quantity: 1, unit: 'unidade', unitCostCents: 50 }], otherCostsCents: 0 },
  { id: 'b', name: 'Proc B', minutes: 30, marginPercent: 30, insumos: [{ ...agulha, quantity: 1 }], otherCostsCents: 0 },
  { id: 'c', name: 'Proc C', minutes: 30, marginPercent: 30, insumos: [], otherCostsCents: 0 },
]);

test('embalagem calcula o custo por unidade de consumo', () => {
  assert.equal(supplyUnitCostFromPackage(1200, 100), 12); // caixa R$ 12,00 / 100
  assert.equal(supplyUnitCostFromPackage(4500, 500), 9); // frasco R$ 45,00 / 500 ml
  const [row] = validatePricingSupplies([{ name: 'Álcool fictício', quantity: 10, unit: 'ml', unitCostCents: 0, packagePriceCents: 1500, packageQuantity: 1000, packageUnit: 'frasco' }]);
  assert.equal(row.unitCostCents, 1.5);
  assert.equal(row.packageUnit, 'frasco');
  assert.throws(() => validatePricingSupplies([{ name: 'X', quantity: 1, unit: 'unidade', unitCostCents: 0, packagePriceCents: 100, packageQuantity: 0 }]), /embalagem/);
  // Persiste na validação do catálogo (servidor).
  const saved = validateClinicCatalogItem({ name: 'Proc fictício', type: 'procedure', procedureKey: 'other', price: 100, sessions: null, description: '', active: true, insumos: [{ name: 'Agulha fictícia', quantity: 1, unit: 'unidade', unitCostCents: 0, packagePriceCents: 1200, packageQuantity: 100, packageUnit: 'caixa' }] });
  assert.equal(saved.insumos[0].unitCostCents, 12);
  assert.equal(saved.insumos[0].packageUnit, 'caixa');
});

test('editar nome, unidade e embalagem vale para todos os usos e recalcula', () => {
  const before = pricingForProcedure(items()[0], basis).suggestedPriceCents;
  const changed = applySupplyEdit(items(), { name: 'agulha fictícia', unit: 'unidade', newName: 'Agulha 30g fictícia', newUnit: 'unidade', packagePriceCents: 2400, packageQuantity: 100, packageUnit: 'caixa' });
  assert.deepEqual(changed.map(row => row.id), ['a', 'b']);
  assert.equal(changed[0].insumos[0].name, 'Agulha 30g fictícia');
  assert.equal(changed[0].insumos[0].unitCostCents, 24);
  assert.equal(changed[0].insumos[1].unitCostCents, 50); // outro insumo intacto
  assert.ok(pricingForProcedure(changed[0], basis).suggestedPriceCents > before);
  const panel = aggregateSupplies(changed);
  const entry = panel.find(row => row.name === 'Agulha 30g fictícia');
  assert.deepEqual(entry.packages, [{ packagePriceCents: 2400, packageQuantity: 100, packageUnit: 'caixa' }]);
  // Voltar ao custo direto limpa a embalagem.
  const direct = applySupplyEdit(changed, { name: 'Agulha 30g fictícia', unit: 'unidade', unitCostCents: 15 });
  assert.equal(direct[0].insumos[0].packagePriceCents, undefined);
  assert.equal(direct[0].insumos[0].unitCostCents, 15);
});

test('apagar remove da composição de todos, sem quebrar o resto', () => {
  const changed = removeSupply(items(), { name: 'Agulha fictícia', unit: 'unidade' });
  assert.deepEqual(changed.map(row => row.id), ['a', 'b']);
  assert.deepEqual(changed[0].insumos.map(row => row.name), ['Gase fictícia']);
  assert.deepEqual(changed[1].insumos, []);
});

// ---- UI (jsdom) ----
const pricingLib = await readFile('public/pricing-lib.js', 'utf8');
const pricingUi = await readFile('public/pricing-ui.js', 'utf8');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('tela: editar pela embalagem, prévia do cálculo e apagar com confirmação', async t => {
  const dom = new JSDOM('<!doctype html><body><div id="records-section"></div></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(pricingLib.replace(/^export /gm, ''));
  w.eval(pricingUi);
  let catalog = items().map(row => ({ ...row, type: 'procedure', procedureKey: 'other', price: 500, sessions: null, clubKind: null, active: true, version: 1, cadencia: null }));
  const state = () => ({ items: JSON.parse(JSON.stringify(catalog)), pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 });
  const ui = w.GeanePricingUI.install({
    esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toast: () => {},
    api: async (action, body) => {
      if (action === 'clinic-settings') return state();
      const index = catalog.findIndex(row => row.id === body.id);
      catalog[index] = { ...body.data, id: body.id, version: catalog[index].version + 1 };
      return { state: state() };
    },
  });
  ui.render('gestao');
  await settle(); await settle();
  const section = d.querySelector('#pricing-section');
  section.querySelector('[data-pricing-subtab="insumos"]').click();
  assert.match(section.textContent, /Agulha fictícia/);
  section.querySelector('[data-supply-panel-edit="0"]').click();
  const editor = section.querySelector('[data-supply-editor="0"]');
  assert.ok(editor);
  editor.querySelector('[data-supply-edit="packageUnit"]').value = 'caixa';
  const price = editor.querySelector('[data-supply-edit="packagePrice"]');
  price.value = '24,00';
  price.dispatchEvent(new w.Event('input', { bubbles: true }));
  const quantity = editor.querySelector('[data-supply-edit="packageQuantity"]');
  quantity.value = '100';
  quantity.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.match(editor.querySelector('[data-supply-package-result]').textContent, /Custo calculado: R\$\s?0,24 por unidade/);
  section.querySelector('[data-supply-panel-save="0"]').click();
  await settle(); await settle(); await settle();
  assert.equal(catalog[0].insumos[0].unitCostCents, 24);
  assert.equal(catalog[1].insumos[0].packageUnit, 'caixa');
  assert.match(section.querySelector('#pricing-notice').textContent, /sugeridos recalculados/);
  // Apagar com confirmação reforçada listando onde é usado.
  section.querySelector('[data-supply-panel-edit="0"]').click();
  section.querySelector('[data-supply-panel-delete="0"]').click();
  assert.match(section.querySelector('.pricing-supply-delete').textContent, /Proc A, Proc B/);
  section.querySelector('[data-supply-panel-delete-ok="0"]').click();
  await settle(); await settle(); await settle();
  assert.equal(catalog[0].insumos.map(row => row.name).join(','), 'Gase fictícia');
  assert.equal(catalog[1].insumos.length, 0);
  assert.match(section.querySelector('#pricing-notice').textContent, /apagado de 2 procedimentos/);
});

test('autocomplete: digitar canula puxa Cânula cadastrada e preenche unidade e custo', async t => {
  const dom = new JSDOM('<!doctype html><body><div id="records-section"></div></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const w = dom.window, d = w.document;
  w.structuredClone = structuredClone;
  w.eval(pricingLib.replace(/^export /gm, ''));
  w.eval(pricingUi);
  let catalog = [
    { id: 'a', name: 'Proc A', type: 'procedure', procedureKey: 'other', price: 500, sessions: null, clubKind: null, active: true, version: 1, cadencia: null, minutes: 40, marginPercent: 30, otherCostsCents: 0,
      insumos: [{ name: 'Cânula fictícia', quantity: 1, unit: 'Unidades', unitCostCents: 1390 }] },
    { id: 'b', name: 'Argibenone fictício', type: 'procedure', procedureKey: 'other', price: 1100, sessions: null, clubKind: null, active: true, version: 1, cadencia: null, minutes: 60, marginPercent: 35, otherCostsCents: 0, insumos: [] },
  ];
  const state = () => ({ items: JSON.parse(JSON.stringify(catalog)), pricingBasis: w.GeanePricingLib.defaultPricingBasis(), pricingBasisVersion: 1 });
  const ui = w.GeanePricingUI.install({
    esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    toast: () => {},
    api: async (action, body) => {
      if (action === 'clinic-settings') return state();
      const index = catalog.findIndex(row => row.id === body.id);
      catalog[index] = { ...body.data, id: body.id, version: catalog[index].version + 1 };
      return { state: state() };
    },
  });
  ui.render('gestao');
  await settle(); await settle();
  const section = d.querySelector('#pricing-section');
  section.querySelector('[data-pricing-open="b"]').click();
  section.querySelector('[data-supply-add="b"]').click();
  const name = section.querySelector('[data-field="supplyName"]');
  name.value = 'canula';
  name.dispatchEvent(new w.Event('input', { bubbles: true }));
  const suggestion = section.querySelector('[data-supply-suggestion="0"]');
  assert.ok(suggestion, 'sugestão aparece ao digitar sem acento');
  assert.match(suggestion.textContent, /Cânula fictícia/);
  assert.match(suggestion.textContent, /13,90 \/ Unidades/);
  suggestion.click();
  assert.equal(section.querySelector('[data-field="supplyName"]').value, 'Cânula fictícia');
  assert.equal(section.querySelector('[data-field="supplyUnit"]').value, 'Unidades');
  assert.equal(section.querySelector('[data-field="supplyCost"]').value, '13,9');
  section.querySelector('[data-pricing-save="b"]').click();
  await settle(); await settle(); await settle();
  assert.equal(catalog[1].insumos.map(row => [row.name, row.unit, row.unitCostCents].join('|')).join(','), 'Cânula fictícia|Unidades|1390');
});
