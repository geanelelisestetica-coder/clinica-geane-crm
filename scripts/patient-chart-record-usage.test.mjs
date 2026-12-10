import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRecordUsageQuantity} from '../lib/patient-chart.js';
const item=(over={})=>({id:'botox',name:'Botox',quantity:2,used:0,available:0,...over});
test('registro de utilização com mensalidade em aberto exige confirmação e respeita o contratado',()=>{
 // Sem confirmação, disponibilidade 0 bloqueia.
 assert.throws(()=>validateRecordUsageQuantity({quantity:1},item()),/disponibilidade financeira/);
 // Com confirmação, permite até as sessões restantes.
 assert(validateRecordUsageQuantity({quantity:1},item(),{confirmOpenInstallment:true}));
 assert(validateRecordUsageQuantity({quantity:2},item(),{confirmOpenInstallment:true}));
 // A confirmação nunca amplia o contratado.
 assert.throws(()=>validateRecordUsageQuantity({quantity:3},item(),{confirmOpenInstallment:true}),/contratadas restantes/);
 assert.throws(()=>validateRecordUsageQuantity({quantity:2},item({used:1}),{confirmOpenInstallment:true}),/contratadas restantes/);
 // Com disponibilidade, o comportamento antigo não muda.
 assert(validateRecordUsageQuantity({quantity:1},item({available:1})));
 assert.throws(()=>validateRecordUsageQuantity({quantity:2},item({available:1})),/disponibilidade financeira/);
 // Liberação a conferir (available null) não é liberada pela confirmação.
 assert.throws(()=>validateRecordUsageQuantity({quantity:1},item({available:null}),{confirmOpenInstallment:true}),/disponibilidade financeira/);
 // Quantidade inválida continua recusada.
 assert.throws(()=>validateRecordUsageQuantity({quantity:0},item(),{confirmOpenInstallment:true}),/quantidade/);
 assert.throws(()=>validateRecordUsageQuantity({quantity:1},null,{confirmOpenInstallment:true}),/quantidade/);
});
