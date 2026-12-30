import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const settings={version:1,banks:[{id:'b1',name:'Conta clínica',active:true}],methods:[
 {id:'m1',name:'Pix direto',type:'pix',collection:'once',mode:'immediate',bankId:'b1',active:true,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]}
]};

async function setup(){
 const dom=new JSDOM('<form id="form" class="chart-payment-compact"></form>',{runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;
 w.eval(await readFile('public/receipt-ui.js','utf8'));
 const form=w.document.getElementById('form');
 form.innerHTML=w.GeaneReceiptUI.render({date:'2026-12-30',gross:360,net:360,paymentMethod:'Pix'},{simple:true,paymentSettings:settings})
  +'<div class="rel-form-actions"><button class="btn primary">Confirmar pagamento</button></div>';
 w.GeaneReceiptUI.bind(form);
 return {dom,w,form};
}

test('registrar pagamento simples: pares lado a lado na ordem pedida',async()=>{
 const {dom,form}=await setup();
 const css=await readFile('public/estetikhub.css','utf8');
 const finance=await readFile('public/finance.css','utf8');
 for(const sheet of [css,finance]){
  assert.match(sheet,/receipt-fields\{display:flex;flex-wrap:wrap/);
  assert.match(sheet,/label:has\(>\[name="configuredPaymentMethod"\]\)\{order:1\}/);
  assert.match(sheet,/label:has\(>\[name="paymentMethod"\]\)\{order:2\}/);
  assert.match(sheet,/label:has\(>\[name="date"\]\)\{order:8\}/);
  assert.match(sheet,/label:has\(>\[name="gross"\]\)\{order:9\}/);
  assert.match(sheet,/label:has\(>\[name="net"\]\)\{order:10\}/);
  assert.match(sheet,/label:has\(>\[data-receipt-fee\]\)\{order:11\}/);
  assert.match(sheet,/label:has\(>\[name="manualFee"\]\)\{order:12/);
  assert.match(sheet,/\[data-receipt-fee-field\]\{order:13\}/);
  assert.match(sheet,/\.receipt-immediate\{order:14\}/);
 }
 // Banco e Forma existem como campos curtos do par
 assert.ok(form.querySelector('[name="configuredPaymentMethod"]'));
 assert.equal(form.querySelector('[name="paymentMethod"]').value,'Pix');
 assert.equal(form.querySelector('[name="date"]').value,'2026-12-30');
 assert.equal(form.querySelector('[name="gross"]').value,'360');
 dom.window.close();
});

test('taxa, total e entrou no caixa visíveis e organizados, sem sumir no simples',async()=>{
 const {dom,form}=await setup();
 const fee=form.querySelector('[data-receipt-fee]');
 assert.equal(fee.closest('label').hidden,false);
 assert.match(fee.textContent,/R\$\s?0,00/);
 assert.equal(form.querySelector('[name="net"]').closest('label').hidden,false);
 assert.match(form.querySelector('[name="net"]').closest('label').textContent,/Total que a clínica recebe/);
 const immediate=form.querySelector('[data-receipt-immediate]');
 assert.equal(immediate.hidden,false);
 assert.ok(immediate.querySelector('[name="receiptReceived"]'));
 assert.ok(immediate.querySelector('[name="receiptReceivedOn"]'));
 assert.equal(form.querySelector('[name="manualFee"]').closest('label').hidden,false);
 dom.window.close();
});

test('confirmar pagamento no fim, sem sobrepor; estreita empilha',async()=>{
 const css=await readFile('public/estetikhub.css','utf8');
 assert.match(css,/form\.chart-payment-compact \.rel-form-actions\{position:static/);
 assert.match(css,/@media\(max-width:520px\)\{\.chart-payment-compact \.receipt-fields>\*/);
 const finance=await readFile('public/finance.css','utf8');
 assert.match(finance,/@media\(max-width:600px\)\{\.receipt-simple \.receipt-fields>\*/);
});

test('leitura do pagamento continua igual (Pix 360)',async()=>{
 const {dom,w,form}=await setup();
 form.querySelector('[name="receiptReceived"]').value='received';
 const read=w.GeaneReceiptUI.read(form);
 assert.equal(read.gross,360);
 assert.equal(read.net,360);
 assert.equal(read.paymentMethod,'Pix');
 assert.equal(read.receiptPlan.mode,'immediate');
 dom.window.close();
});
