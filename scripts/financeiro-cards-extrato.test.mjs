import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {JSDOM} from 'jsdom';
const chartScript=await readFile('public/patient-chart-ui.js','utf8'),financialScript=await readFile('public/patient-chart-financial.js','utf8'),receiptScript=await readFile('public/receipt-ui.js','utf8');
const personId='10000000-0000-4000-8000-000000000001';
async function setup(){
 const dom=new JSDOM('<!doctype html><body><div id="editor"></div><div id="rel-editor-error"></div></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;w.structuredClone=structuredClone;w.eval(receiptScript);w.eval(chartScript);w.eval(financialScript);
 const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),field=(t,c)=>`<label><span>${t}</span>${c}</label>`;
 const ledger={id:'led1',kind:'installment',version:1,archived:false,nextDueOn:'2026-12-16',nextAmount:1,balance:1,totalReceived:2.09,data:{personId,description:'Capilar',saleDate:'2026-12-15',total:3.09,downPayment:1.09,installments:2,paidCount:1,firstDueOn:'2026-12-15',installmentAmounts:[1,1],paymentMethod:'Pix'}};
 const financeData={installments:[ledger],revenue:[],receipts:[]};
 const data={patient:{id:personId,name:'Paciente teste'},procedures:[],financial:{items:[],receipts:[]}};
 const editor=d.querySelector('#editor');let modalOpts=null,modalTitle='';
 const chart=w.GeanePatientChartUI.install({esc,field,editor,dialog:d.body,detail:()=>data,data:()=>({procedure_catalog:[]}),api:async a=>a.startsWith('patient-chart')?{entries:[],history:[]}:financeData,money:v=>'R$ '+Number(v).toFixed(2),fmt:v=>v||'',today:()=>'2026-12-16',icon:()=>'',modal:(title,html,opts)=>{modalTitle=title;modalOpts=opts;editor.innerHTML=html;return true;},submit:()=>{},toast:()=>{},setTab:()=>{}});
 await chart.load(personId);
 return {w,d,chart,editor,modal:()=>({title:modalTitle,opts:modalOpts})};
}
test('cada card do financeiro abre detalhe próprio compacto',async()=>{
 const t=await setup(),holder=t.d.createElement('div');holder.innerHTML=t.chart.financialSummary();t.d.body.append(holder);
 const seen={};
 for(const mode of ['total','paid','balance','net']){
  holder.querySelector(`[data-chart-financial-detail="${mode}"]`).click();
  const box=t.d.querySelector('#chart-financial-breakdown');assert(box,mode);assert.equal(box.dataset.mode,mode);
  assert.equal(t.modal().opts.compact,'sheet');seen[mode]={title:t.modal().title,text:box.textContent};
 }
 assert.match(seen.total.title,/Procedimentos|Contratações/);assert.match(seen.total.text,/Capilar/);assert.match(seen.total.text,/3\.09/);
 assert.match(seen.paid.title,/Pagamentos/);assert.match(seen.paid.text,/1\.09/);assert.match(seen.paid.text,/Pix/);
 assert.match(seen.balance.title,/Saldo/);assert.match(seen.balance.text,/Vence hoje/);assert.match(seen.balance.text,/1\.00/);
 assert.match(seen.net.title,/Líquido/);
 assert.notEqual(seen.paid.text,seen.balance.text);assert.notEqual(seen.total.text,seen.net.text);
});
test('extrato puxa pagamentos legados e parcela em aberto de hoje',async()=>{
 const t=await setup(),holder=t.d.createElement('div');holder.innerHTML='<button data-chart-finance-statement>Extrato</button>';t.d.body.append(holder);
 holder.querySelector('[data-chart-finance-statement]').click();
 const preview=t.d.querySelector('#chart-finance-statement-preview');assert(preview);
 assert.match(preview.textContent,/Total pagoR\$ 2\.09/);
 assert.match(preview.textContent,/Pagamentos e depósitos no período/);assert.doesNotMatch(preview.textContent,/Nenhum pagamento no período/);
 assert.match(preview.textContent,/Total recebido no período: R\$ 2\.09/);
 assert.match(preview.textContent,/Parcelas em aberto/);assert.doesNotMatch(preview.textContent,/Nenhuma parcela em aberto/);
 assert.match(preview.textContent,/2026-12-16/);
});
test('renegociar abre direto o saldo compacto com forma e parcelas',async()=>{
 const t=await setup(),holder=t.d.createElement('div');holder.innerHTML=t.chart.finance();t.d.body.append(holder);
 const btn=[...holder.querySelectorAll('button')].find(b=>b.textContent.trim()==='Renegociar');assert(btn);
 assert.equal(btn.hasAttribute('data-chart-finance-renegotiate'),true);
 btn.click();
 const form=t.d.querySelector('#chart-finance-replan-form');assert(form);
 assert.equal(t.modal().title,'Renegociar saldo');assert.equal(t.modal().opts.compact,'sheet');
 assert(form.elements.paymentMethod);assert(form.elements.installments);assert(form.elements.firstDueOn);
 assert.match(form.textContent,/Saldo em aberto/);assert.match(form.textContent,/Simulação/);
});

test('histórico financeiro é recolhível e usa nomes humanos, sem código',()=>{
 const ui=chartScript;
 assert.match(ui,/fin-history-details/);
 assert.match(ui,/Histórico da ficha · \$\{history\.length\}/);
 assert.match(ui,/chartHistoryTitle\(event\)/);
 assert.match(ui,/Geane salvou a ficha/);
 assert.doesNotMatch(ui,/event\.title\|\|event\.kind\|\|'Registro'/);
});
