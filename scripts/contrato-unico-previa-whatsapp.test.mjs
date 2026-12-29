import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildContractDocument,groupContractControlsByDay,validatePatientDocument,whatsappHref} from '../lib/patient-chart-documents.js';

// Geane, 17/12/2026: contrato único do dia, campos automáticos,
// prévia aprovada antes de enviar, WhatsApp direto na paciente,
// termo de imagem com Sim/Não no link.
const controls=[
 {targetId:'11111111-1111-4111-8111-111111111111',title:'Botox',total:990,purchaseOn:'2026-12-17',items:[{id:'a',name:'Botox terço superior',quantity:1,unitPrice:990}]},
 {targetId:'22222222-2222-4222-8222-222222222222',title:'Lábio',total:1100,purchaseOn:'2026-12-17',items:[{id:'b',name:'Preenchimento lábio',quantity:1,unit:'mL',unitPrice:1100}]},
 {targetId:'33333333-3333-4333-8333-333333333333',title:'Outro dia',total:500,purchaseOn:'2026-12-18',items:[{id:'c',name:'Limpeza',quantity:1,unitPrice:500}]},
];
const groups=groupContractControlsByDay(controls);
assert.equal(groups.length,2);
assert.equal(groups[0].items.length,2);
assert.equal(groups[0].total,2090);

const template={id:'contrato',version:1,body:'{{name}} {{contractedItems}} {{finalAmount}} {{paymentMethod}} {{installments}}',clauses:[]};
const doc=buildContractDocument({patient:{name:'Paciente Teste'},clinic:{},today:'2026-12-17',template,
 contract:{id:controls[0].targetId,contractIds:groups[0].controls.map(c=>c.targetId),title:'Botox + Lábio',contractedOn:'2026-12-17',total:2090,items:groups[0].items,paymentSummary:'Botox · Pix; Lábio · Link InfinitePay · 6x de R$ 183,33',installmentsSummary:'Lábio: 6 parcelas'}});
assert.equal(doc.status,'awaiting-review','contrato nasce aguardando aprovação da prévia');
assert.match(doc.body,/Botox terço superior/);
assert.match(doc.body,/Preenchimento lábio/);
assert.match(doc.fields.finalAmount,/2\.090/);
assert.match(doc.fields.paymentMethod,/Link InfinitePay/);
const saved=validatePatientDocument({...doc,previewApprovedOn:'2026-12-17',previewApprovedBy:'Dra. Geane'});
assert.deepEqual(saved.contractIds,doc.contractIds);
assert.equal(saved.previewApprovedOn,'2026-12-17');

assert.equal(whatsappHref('(31) 99999-0000','oi'),'https://wa.me/5531999990000?text=oi');
assert.equal(whatsappHref('','oi'),'');
assert.equal(whatsappHref('123','oi'),'');

const ui=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
assert.match(ui,/Conferir contrato inteiro antes de enviar/);assert.match(ui,/Editar e reenviar/);assert.match(ui,/paymentTerms/);
assert.match(ui,/pendingPreview/);
assert.match(ui,/Enviar no WhatsApp da paciente/);
assert.doesNotMatch(ui,/buildContractDocument\([^)]*\)\},status:'awaiting-signature'/);
const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
assert.doesNotMatch(chart,/wa\.me\/\?text/);
const server=readFileSync(new URL('../lib/patient-chart.js',import.meta.url),'utf8');
assert.match(server,/Aprove a prévia do contrato antes de enviar/);
const assinar=readFileSync(new URL('../public/assinar.js',import.meta.url),'utf8');
assert.match(assinar,/purpose-.*granted|value="granted"/);
assert.match(assinar,/Responda Sim ou Não em cada pergunta de divulgação/);
console.log('contrato-unico-previa-whatsapp: ok');
