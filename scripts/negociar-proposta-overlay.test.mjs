import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
// Abre por cima do Planejamento, sem trocar a tela
assert.match(ui,/case 'negotiate':return planningLanding\(\)\+planningNegotiateView\(\)/);
assert.match(ui,/class="neg-overlay" role="dialog" aria-modal="true"/);
assert.match(ui,/button\('Fechar','data-chart-planning-view="landing"'\)/);
// Itens em linhas curtas: nome, quantidade, valor e total lado a lado
assert.match(ui,/neg-item-name/); assert.match(ui,/neg-qty/); assert.match(ui,/neg-price/); assert.match(ui,/neg-line-total/);
assert.match(css,/\.planning-neg-line\{display:grid;grid-template-columns:minmax\(180px,1fr\) 130px 140px 110px/);
// Total e pagamento na coluna fixa da direita
assert.match(ui,/<aside class="neg-side">/);
assert.match(css,/\.neg-side\{position:sticky/);
assert.match(css,/\.neg-cols\{display:grid;grid-template-columns:minmax\(0,1fr\) 300px/);
// Campos compactos, sem esticar de ponta a ponta
assert.match(css,/\.neg-sheet \.rel-field input[^{]*\{[^}]*height:38px/);
assert.match(css,/\.neg-main>\.rel-field\{max-width:460px\}/);
// Formulário e salvamento preservados
assert.match(ui,/id="chart-planning-negotiate-form"/);
assert.match(ui,/data-neg-total/); assert.match(ui,/name="paymentMethod" required/);
// Só dois botões (decisão da Geane 15/12): Apresentar proposta e Salvar rascunho
assert.match(ui,/value="presented">Apresentar proposta/);
assert.match(ui,/value="draft">Salvar rascunho/);
assert.doesNotMatch(ui,/Salvar como nova simulação/);
console.log('negociar-proposta-overlay: ok');
