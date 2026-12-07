import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const source=await readFile('public/finance-ui.js','utf8');
const settle=()=>new Promise(resolve=>setTimeout(resolve,30));
test('currency presentation preserves exact text, negative signs and NBSP while leaving form payloads untouched',async t=>{
 const dom=new JSDOM('<body><section id="host"><strong>Saldo -R$&nbsp;12.345,67 · pago R$&nbsp;300,00</strong><form><input name="amount" value="12345.67"><textarea name="notes">R$ 1.000,00 digitados</textarea><select><option>R$ 100,00 da opção</option></select><div contenteditable="true">R$ 200,00 editáveis</div></form></section></body>',{runScripts:'outside-only'}),w=dom.window;w.eval(source);const root=w.document.querySelector('#host'),before=root.textContent,form=root.querySelector('form'),payload=[...new w.FormData(form)],binding=w.GeaneFinanceCurrency.install(root);t.after(()=>{binding.clear();w.close();});await settle();
 assert.equal(root.textContent,before);assert.equal(root.querySelectorAll('.finance-money-number').length,2);assert.equal(root.querySelector('.finance-money-prefix').textContent,'-R$\u00a0');assert.equal(root.querySelector('.finance-money-number').textContent,'12.345,67');assert.deepEqual([...new w.FormData(form)],payload);for(const selector of ['input','textarea','option','[contenteditable]'])assert.equal(root.querySelector(selector).querySelector('[data-finance-money]'),null);
});
test('async updates are grouped once and disposing observers stops subsequent presentation changes',async t=>{
 const dom=new JSDOM('<body><section id="host"><strong>R$ 10,00</strong></section></body>',{runScripts:'outside-only'}),w=dom.window;w.eval(source);const root=w.document.querySelector('#host'),binding=w.GeaneFinanceCurrency.install(root);t.after(()=>{binding.clear();w.close();});await settle();binding.refresh();await settle();assert.equal(root.querySelectorAll('[data-finance-money]').length,1);assert.equal(root.querySelectorAll('[data-finance-money] [data-finance-money]').length,0);
 root.querySelector('strong').textContent='R$\u00a099.999.999,99';await settle();assert.equal(root.querySelector('.finance-money-number').textContent,'99.999.999,99');binding.clear();root.querySelector('strong').textContent='R$ 20,00';await settle();assert.equal(root.querySelector('[data-finance-money]'),null);
});
