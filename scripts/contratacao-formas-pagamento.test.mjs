import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const ui=await readFile(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');

test('contratação mostra link Asaas, link InfinitePay, InfinitePay e Sicoob mesmo sem método ativo cadastrado',()=>{
  assert.match(ui,/function contractPaymentMethods\(settings\)/);
  for(const label of ['Pix','Link de pagamento (Asaas)','Link InfinitePay','InfinitePay','Sicoob','Cartão de crédito'])
    assert.ok(ui.includes(`['${label}'`),label);
  // os dois caminhos de contratar usam a lista completa
  assert.ok((ui.match(/contractPaymentMethods\(settings\)/g)||[]).length>=3);
  // negociar também oferece link/InfinitePay/Sicoob
  assert.match(ui,/\['Pix','Link de pagamento \(Asaas\)','Link InfinitePay','InfinitePay','Sicoob'/);
  // Link InfinitePay cadastrado não esconde Link Asaas nem InfinitePay comum
  assert.ok(ui.includes("name.includes('link')&&!name.includes('infinite')"));
  assert.ok(ui.includes("name.includes('infinite')&&!name.includes('link')"));
});

test('excluir planejamento usa modal da página, não confirm nativo',()=>{
  assert.match(ui,/chartDeletePlanning[\s\S]{0,300}B\.askConfirm/);
  assert.doesNotMatch(ui,/chartDeletePlanning[\s\S]{0,300}confirm\(/);
});
