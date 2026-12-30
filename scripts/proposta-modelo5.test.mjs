import test from 'node:test'; import assert from 'node:assert/strict';
import {validateProposal} from '../lib/proposals.js';
const base={title:'Plano',status:'presented',presentedOn:'2026-12-30',items:[{id:'11111111-1111-4111-8111-111111111111',name:'Preenchimento',procedureKey:'filler',region:'Lábios, malar e mento',unit:'mL',quantity:3,unitPrice:600}],discountType:'amount',discountValue:600,paymentMethod:'Pix',installments:1,downPayment:0};
test('desconto válido até persiste e totais fecham',()=>{const out=validateProposal({...base,discountValidUntil:'2027-01-06'});assert.equal(out.discountValidUntil,'2027-01-06');assert.equal(out.subtotal,1800);assert.equal(out.discount,600);assert.equal(out.total,1200);assert.equal(out.items[0].region,'Lábios, malar e mento');});
test('data inválida é recusada',()=>assert.throws(()=>validateProposal({...base,discountValidUntil:'06/01/2027'}),/validade do desconto/));
test('sem data não inventa prazo',()=>assert.equal(validateProposal(base).discountValidUntil,undefined));

import {readFileSync} from 'node:fs';
test('documento da paciente sem sessoes/unidades/aplicacoes',()=>{
 const src=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
 const label=src.slice(src.indexOf('function proposalItemLabel'),src.indexOf('function proposalGrossLine'));
 assert.ok(!label.includes('qtyText')&&!label.includes('planItemUnit'));
});
