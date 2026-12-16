import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const ui=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const docs=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
// forma+banco nunca desabilita tudo; banco não é obrigatório escondido
assert.match(ui,/Nunca desabilitar tudo/);assert.match(ui,/bankSel\.required=false/);
// negociar NÃO tem tela de pagamento repetida (Geane 16/12); repasse na mesma tela
assert.doesNotMatch(ui,/data-open-neg-payment/);assert.doesNotMatch(ui,/Ir para o pagamento/);assert.match(ui,/feePassThrough:f\.get/);
// modal de documentos roteia cliques (conferir -> assinar pad)
assert.match(ui,/documentsUI\?\.handleClick\(docTarget\)/);
// documentos geram de qualquer contratação (contract/ledger/procedure)
assert.doesNotMatch(docs,/targetType==='contract'\)/);
assert.match(docs,/status:'awaiting-signature'/);
// clique simulado: forma crédito + banco Sicoob mantém opção habilitada
const dom=new JSDOM(`<form><label class="rel-field"><select name="paymentForm"><option value="">x</option><option value="credit">Crédito</option><option value="pix">Pix</option></select></label><label class="rel-field"><select name="paymentBank"><option value="">x</option><option>Sicoob</option></select></label><select name="paymentMethod" required><option value="">Escolha</option><option>Pix</option><option>Cartão de crédito</option><option>Dinheiro</option></select></form>`);
const {window}=dom;globalThis.Event=window.Event;
const start=ui.indexOf('function bindPaymentTwoStep');const fn=ui.slice(start,ui.indexOf('function bindFeePassThroughNegotiate',start));
const bind=new Function('form','settings','targetName',fn.replace('function bindPaymentTwoStep(form,settings,targetName){','').replace(/}\s*$/,'')+'\n');
const form=window.document.querySelector('form');
bind(form,null,'paymentMethod');
form.elements.paymentForm.value='credit';form.elements.paymentForm.dispatchEvent(new window.Event('change',{bubbles:true}));
form.elements.paymentBank.value='Sicoob';form.elements.paymentBank.dispatchEvent(new window.Event('change',{bubbles:true}));
const enabled=[...form.elements.paymentMethod.options].filter(o=>o.value&&!o.disabled);
assert.ok(enabled.length>=1,'todas opções desabilitadas');
assert.equal(form.elements.paymentMethod.value,'Cartão de crédito');
console.log('regressao-16-12 ok',enabled.map(o=>o.value));
