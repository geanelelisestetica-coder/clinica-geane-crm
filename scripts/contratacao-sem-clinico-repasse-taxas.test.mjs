import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
// Contratação sem registro clínico
assert.match(ui,/procedureFields\(null,sourceMeta,\{clinical:false\}\)/);
assert.match(ui,/opts\.clinical===false/);
// Registro clínico continua no atendimento/prontuário
assert.match(ui,/Registro clínico da realização/);
// Repasse de taxas
assert.match(ui,/Cartão de crédito repassando taxas/);
assert.match(ui,/você recebe líquido/);
assert.match(ui,/feePassThrough:pass/);
// Cálculo: base 1887.90, taxa 6.12% -> paciente paga gross, líquido = base
const base=1887.90,percent=6.12,fixed=0;
const gross=Math.round(((base+fixed)/(1-percent/100))*100)/100;
const fee=Math.round(gross*percent)/100;
assert.ok(Math.abs((gross-fee)-base)<0.02,`líquido ${gross-fee} != ${base}`);
console.log('contratacao-sem-clinico-repasse-taxas ok',gross,fee);
assert.match(ui,/1\. Forma de pagamento/);
assert.match(ui,/2\. Banco \/ operadora/);
assert.match(ui,/bindPaymentTwoStep\(form,settings,'agreedPaymentMethod'\)/);
assert.match(ui,/bindPaymentTwoStep\(negForm,paySettings,'paymentMethod'\)/);
assert.doesNotMatch(ui,/bindPaymentOverlay/);
assert.doesNotMatch(ui,/Ir para o pagamento/);
