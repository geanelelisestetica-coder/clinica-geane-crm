import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/estetikhub.css',import.meta.url),'utf8');
const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
test('registrar pagamento abre folha compacta por cima, sem mudar cálculo',()=>{
 assert.match(chart,/Registrar pagamento',`<form id="chart-payment-form" class="chart-payment-compact">/);
 assert.match(chart,/Confirmar pagamento<\/button><\/div><\/form>`,\{compact:'sheet'\}\)/);
 assert.match(css,/\.chart-payment-compact \.receipt-fields\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/dialog\.relationship-editor\.rel-editor-sheet\[open\]\{width:min\(920px/);
 assert.match(rel,/options\.compact===true\?'Aviso rápido':'EstetikHub · Ficha da paciente'/);
});

test('pagamento uma tela só sem etapas repetidas',()=>{const fin=readFileSync(new URL('../public/finance-ui.js',import.meta.url),'utf8');const rec=readFileSync(new URL('../public/receipt-ui.js',import.meta.url),'utf8');assert.match(chart,/simple:true/);assert.match(fin,/simple:true/);assert.match(rec,/Banco \/ operadora/);assert(!chart.includes('>Ir para o pagamento</button>'));assert.match(chart,/bindPaymentOverlay\(form\)\{return;/);});
