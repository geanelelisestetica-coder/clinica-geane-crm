import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/patient-chart.css',import.meta.url),'utf8');
test('Gabrielly: negociar sem tela de pagamento redundante',()=>{
 assert.doesNotMatch(ui,/Ir para o pagamento/);
 assert.doesNotMatch(ui,/data-close-neg-payment|data-close-payment/);
 assert.doesNotMatch(ui,/bindPaymentOverlay|bindNegotiatePaymentOverlay/);
});
test('rodapé fixo Apresentar/Salvar/Contratar e Confirmar contratação',()=>{
 assert.match(ui,/neg-actions neg-footer"><button type="submit" class="btn primary" name="submitMode" value="presented">Apresentar proposta/);
 assert.match(ui,/value="draft">Salvar rascunho/);
 assert.match(ui,/value="contract">Contratar/);
 assert.match(ui,/neg-actions neg-footer"><button type="submit" class="btn primary">Confirmar contratação/);
 assert.match(css,/\.neg-footer\{position:sticky;bottom:/);
 assert.match(css,/\.neg-sheet\{max-height:calc\(100dvh/);
});
test('confirmar salva, fecha e não trava após erro',()=>{
 // Contratar salva a proposta e abre a revisão; revisão abre contratação e volta p/ propostas
 assert.match(ui,/submitMode==='contract'&&savedId\?\{mode:'review',proposalId:savedId\}/);
 assert.match(ui,/contractEditor\(null,\{\.\.\.defaults,item,quotedAmount\}\);planningView=\{mode:'proposals'\}/);
 // formulário destrava no finally (antes: erro = cliques seguintes ignorados)
 assert.match(ui,/finally\{delete form\.dataset\.saving;form\.querySelectorAll\('button\[type="submit"\]'\)/);
 // data da contratação pré-preenchida (campo obrigatório vazio travava o confirmar)
 assert.match(ui,/input\('contractedOn',today\(\),'date'/);
});
test('Contratar vem preenchido da negociação, editável, compacto por cima',()=>{
 assert.match(ui,/paymentTwoStepHtml\(defaults\.paymentMethod\|\|source\?\.data\?\.paymentMethod/);
 assert.match(ui,/paymentTwoStepHtml\(selection\?\.paymentMethod\|\|selection\?\.proposal\?\.data\?\.paymentMethod/);
 assert.match(ui,/feePassThroughHtml\(Boolean\(selection\?\.proposal\?\.data\?\.feePassThrough\)\)/);
 assert.match(ui,/feePassThroughHtml\(Boolean\(typeof source!=='undefined'&&source\?\.data\?\.feePassThrough\)\)/);
 assert.match(ui,/negCount=String\(source\?\.data\?\.installments/);
 assert.match(ui,/negInstallments=String\(selection\?\.proposal\?\.data\?\.installments/);
 assert.match(ui,/input\('contractedOn',today\(\),'date'/);
 assert.match(ui,/Salvar contratação<\/button><\/div><\/form>`,\{compact:'sheet'\}\)/);
});
