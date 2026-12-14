import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const settings=()=>({version:1,banks:[{id:'b1',name:'Conta clínica',active:true}],methods:[
 {id:'m1',name:'Crédito Sicoob',type:'credit',collection:'installments',mode:'monthly',bankId:'b1',active:true,maxInstallments:21,feeRules:[{from:1,to:1,percent:3.15,fixed:0,settlementDays:30},{from:2,to:6,percent:3.78,fixed:0,settlementDays:30},{from:7,to:21,percent:4.04,fixed:0,settlementDays:30}]},
 {id:'m2',name:'Asaas — boleto/Pix programado',type:'boleto',collection:'recurring',mode:'immediate',bankId:null,active:true,maxInstallments:12,feeRules:[{from:1,to:12,percent:0,fixed:1.99,settlementDays:1}]},
 {id:'m3',name:'Pix direto',type:'pix',collection:'once',mode:'immediate',bankId:'b1',active:false,maxInstallments:1,feeRules:[{from:1,to:1,percent:0,fixed:0,settlementDays:0}]}
]});

async function setup(){
 const dom=new JSDOM('<form id="form"></form>',{runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.eval(await readFile('public/payment-simulator-ui.js','utf8'));
 const form=w.document.getElementById('form');
 form.innerHTML=w.GeanePaymentUI.settingsRender(settings());
 let changes=0;
 w.GeanePaymentUI.settingsBind(form,()=>changes++);
 return {dom,w,form,P:w.GeanePaymentUI,changes:()=>changes};
}

test('formas aparecem compactas em uma linha, com nome, tipo e resumo das taxas',async()=>{
 const {dom,form}=await setup();
 const rows=[...form.querySelectorAll('[data-payment-method]')];
 assert.equal(rows.length,3);
 for(const row of rows){
  assert.equal(row.querySelector('[data-payment-method-body]').hidden,true);
  assert.equal(row.querySelector('[data-payment-toggle]').getAttribute('aria-expanded'),'false');
 }
 assert.match(rows[0].querySelector('[data-payment-summary-name]').textContent,/Crédito Sicoob/);
 assert.match(rows[0].querySelector('[data-payment-summary]').textContent,/Cartão de crédito · Parcelado · 1x 3,15% · 2–6x 3,78% · 7–21x 4,04% · cai em 30 dias/);
 assert.match(rows[1].querySelector('[data-payment-summary]').textContent,/1,99/);
 assert.equal(rows[2].querySelector('[data-payment-summary-badge]').textContent,'Inativa');
 dom.window.close();
});

test('clicar expande só a forma clicada e clicar de novo recolhe',async()=>{
 const {dom,w,form}=await setup();
 const rows=[...form.querySelectorAll('[data-payment-method]')];
 rows[0].querySelector('[data-payment-toggle]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 assert.equal(rows[0].querySelector('[data-payment-method-body]').hidden,false);
 assert.equal(rows[1].querySelector('[data-payment-method-body]').hidden,true);
 rows[1].querySelector('[data-payment-toggle]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 assert.equal(rows[0].querySelector('[data-payment-method-body]').hidden,true);
 assert.equal(rows[1].querySelector('[data-payment-method-body]').hidden,false);
 rows[1].querySelector('[data-payment-toggle]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 assert.equal(rows[1].querySelector('[data-payment-method-body]').hidden,true);
 dom.window.close();
});

test('editar dentro do expandido atualiza o resumo e a leitura para salvar',async()=>{
 const {dom,w,form,P}=await setup();
 const row=form.querySelector('[data-payment-method]');
 row.querySelector('[data-payment-toggle]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 const name=row.querySelector('[name=name]');name.value='Crédito novo nome';
 name.dispatchEvent(new w.Event('input',{bubbles:true}));
 const percent=row.querySelector('[data-payment-fee-rule] [name=percent]');percent.value='2.99';
 percent.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(row.querySelector('[data-payment-summary-name]').textContent,'Crédito novo nome');
 assert.match(row.querySelector('[data-payment-summary]').textContent,/1x 2,99%/);
 const read=P.settingsRead(form);
 assert.equal(read.methods[0].name,'Crédito novo nome');
 assert.equal(read.methods[0].feeRules[0].percent,2.99);
 assert.equal(read.methods.length,3);
 dom.window.close();
});

test('adicionar forma abre expandida; campo inválido recolhido expande para corrigir',async()=>{
 const {dom,w,form}=await setup();
 form.querySelector('[data-payment-add-asaas-cartao]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 const rows=[...form.querySelectorAll('[data-payment-method]')];
 assert.equal(rows.length,4);
 assert.equal(rows[3].querySelector('[data-payment-method-body]').hidden,false);
 assert.equal(rows[0].querySelector('[data-payment-method-body]').hidden,true);
 const invalid=rows[0].querySelector('[name=name]');
 invalid.dispatchEvent(new w.Event('invalid',{bubbles:true,cancelable:true}));
 assert.equal(rows[0].querySelector('[data-payment-method-body]').hidden,false);
 dom.window.close();
});
