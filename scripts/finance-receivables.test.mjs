import {buildFinanceState,recordFinancePayment} from '../lib/finance-engine.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {buildFinanceReceivables} from '../lib/finance-receivables.js';

const today='2026-11-10';
const ledger={id:'ledger',kind:'installment',version:3,data:{patient:'Pessoa de teste',personId:'person',context:{type:'catalog',id:'modelo'},description:'Contrato A',paymentMethod:'Pix',installments:3,paidCount:1,firstDueOn:'2026-09-01'},balance:185,computed:{remainingSchedule:[{number:2,dueOn:'2026-10-01',remaining:85},{number:3,dueOn:'2026-11-15',remaining:100}]}};
const card={id:'card',kind:'revenue',version:1,data:{patient:'Outra pessoa',personId:'other',procedure:'Contrato B',paymentMethod:'Cartão de crédito',cardSettlementLedgerId:'old-card',receiptPlan:{mode:'monthly'}},receipts:[{number:1,gross:270,expectedNet:259.09,receivedNet:259.09,net:259.09,dueOn:'2026-09-29',receivedOn:'2026-09-29',advance:true},{number:2,gross:270,expectedNet:259.09,net:259.09,dueOn:'2026-11-17'}]};
const recurring={id:'recurring',kind:'revenue',version:1,data:{patient:'Pessoa de teste',personId:'person',procedure:'Contrato C',paymentMethod:'Cartão de crédito',receiptPlan:{mode:'recurring'}},receipts:[{number:1,gross:145,expectedNet:143,net:143,dueOn:'2026-11-19',chargeOn:'2026-11-04',chargeStatus:'approved'},{number:2,gross:145,expectedNet:143,net:143,dueOn:'2026-11-18',chargeOn:'2026-11-01',chargeStatus:'declined'}]};
const open={id:'open',kind:'installment',version:1,data:{patient:'Outra pessoa',personId:'other',context:{type:'catalog',id:'modelo'},description:'Saldo livre',collectionPlan:{mode:'open',payments:[{kind:'barter',amount:660,receiptId:null}]},paymentMethod:'Pix'},computed:{openBalance:true,balance:2640,remainingSchedule:[{number:null,dueOn:null,remaining:2640}]}};
const transferred={id:'old-card',kind:'installment',version:1,cardSettlement:{id:'card'},data:{patient:'Outra pessoa',description:'Contrato B'},computed:{balance:270,remainingSchedule:[{number:2,dueOn:'2026-11-17',remaining:270}]}};
const duplicate={id:'dup',kind:'revenue',data:{duplicateOf:'card',patient:'Outra pessoa',gross:270,net:259.09,status:'Recebido',date:'2026-09-29'}};
const historicalBarter={id:'barter',kind:'revenue',data:{patient:'Outra pessoa',gross:660,net:660,status:'Recebido',date:today,paymentMethod:'Permuta'}};
const archivedLedger={...ledger,id:'archived-ledger',archived:true};
const state={today,year:2026,month:11,settings:{},revenue:[card,recurring,duplicate,historicalBarter],installments:[ledger,open,transferred],archivedItems:[archivedLedger]};

test('worklist keeps overdue balances, confirmed deposits and failed charges separate',()=>{
 const rows=buildFinanceReceivables(state),line=id=>rows.find(row=>row.id===id);
 assert.equal(rows.length,7);
 assert.deepEqual([line('ledger:due:1').gross,line('ledger:due:1').dueOn,line('ledger:due:1').modality],[85,'2026-10-01','Pix parcelado']);
 assert.deepEqual([line('card:receipt:1').receivedNet,line('card:receipt:1').actualFee,line('card:receipt:1').modality],[259.09,10.91,'Cartão parcelado com antecipação']);
 assert.deepEqual([line('card:receipt:2').receivedNet,line('card:receipt:2').dueOn,line('card:receipt:2').origin],[null,'2026-11-17','acquirer']);
 assert.deepEqual([line('recurring:receipt:2').origin,line('recurring:receipt:2').status,line('recurring:receipt:2').dueOn,line('recurring:receipt:2').expectedNet],['patient','declined','2026-11-01',null]);
 assert.equal(line('recurring:receipt:1').origin,'acquirer');
 assert.equal(line('open:due:1').dueOn,null);
 assert.notEqual(line('open:due:1').contractKey,line('ledger:due:1').contractKey);
 assert.equal(rows.filter(row=>row.status==='received').length,1);
 assert.equal(rows.some(row=>row.rootId==='dup'||row.rootId==='old-card'||row.rootId==='barter'),false);
});

test('a direct receipt uses the actual contract allocation numbers rather than its receipt number',()=>{
 const direct={id:'pix-paid',kind:'revenue',data:{installmentId:ledger.id,paymentMethod:'Pix',receiptPlan:{mode:'immediate'}},receipts:[{number:1,gross:185,net:185,receivedOn:today}]};
 const terms={...ledger.data,collectionPlan:{payments:[{receiptId:direct.id,allocations:[{entryId:'second'},{entryId:'third'}]}],entries:[{id:'second',number:2},{id:'third',number:3}]}};
 const rows=buildFinanceReceivables({revenue:[direct],installments:[{...ledger,data:terms}]});
 const receipt=rows.find(row=>row.rootId===direct.id);
 assert.equal(receipt.paymentLabel,'Parcelas 2, 3');
 assert.equal(receipt.contractKey,'ledger:ledger');
 assert.equal(receipt.modality,'Pix parcelado');
});

test('Recebimentos filters all months, opens the exact ledger and keeps history available',async t=>{
 const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><div id="records-section"></div><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 t.after(()=>w.close());
 w.structuredClone=structuredClone;w.confirm=()=>true;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.eval(await readFile('public/receipt-ui.js','utf8'));w.eval(await readFile('public/finance-ui.js','utf8'));
 const controller=w.GeaneFinanceUI.install({esc:value=>String(value??''),icon:()=>'',toast:()=>{},api:async action=>action.startsWith('finance-history')?{events:[]}:{...structuredClone(state),receivables:buildFinanceReceivables(state)}});
 controller.render('finance');await controller.refresh();
 const click=selector=>{const el=d.querySelector(selector);assert(el,selector);el.click();};
 const select=(key,value)=>{const el=d.querySelector('#finance-receivable-'+key);el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
 const ids=()=>[...d.querySelectorAll('[data-fin-receivable]')].map(el=>el.dataset.finReceivable).sort();
 click('[data-fin-tab="receivables"]');
 assert.equal(d.querySelector('.finance-tabs [data-fin-tab="installment"]'),null);
 click('button[data-fin-tab="installment"]');
 assert.equal(d.querySelector('.finance-tabs [data-fin-tab="receivables"]').getAttribute('aria-pressed'),'true');
 assert(d.querySelector('[data-fin-new="installment"]'));
 click('#finance-archived');
 assert(d.querySelector('[data-fin-archive="archived-ledger"]'));
 assert(d.querySelector('[data-fin-history="archived-ledger"]'));
 click('button[data-fin-tab="receivables"]');
 select('period','overdue');
 assert.deepEqual(ids(),['ledger:due:1','recurring:receipt:2']);
 click('[data-fin-focus-installment="ledger"]');
 assert.deepEqual([...d.querySelectorAll('[data-fin-row]')].map(el=>el.dataset.finRow),['ledger']);
 assert(d.querySelector('[data-fin-history="ledger"]'));
 let openedPatient=null;
 w.addEventListener('geane:open-patient',event=>{openedPatient=event.detail.personId;controller.render('relationship-patients');},{once:true});
 click('[data-fin-patient="person"]');
 assert.equal(openedPatient,'person');
 controller.render('finance');await controller.refresh();
 assert.deepEqual([...d.querySelectorAll('[data-fin-row]')].map(el=>el.dataset.finRow),['ledger']);
 assert(d.querySelector('[data-fin-history="ledger"]'));
 click('[data-fin-tab="receivables"]');click('[data-fin-worklist="acquirer"]');select('period','next7');
 assert.deepEqual(ids(),['card:receipt:2']);
 click('[data-fin-worklist="patient"]');select('period','declined');
 assert.deepEqual(ids(),['recurring:receipt:2']);
 click('[data-fin-worklist="cash"]');
 assert.deepEqual(ids(),['card:receipt:1']);
 assert.match(d.querySelector('[data-fin-receivable]').textContent,/Recebido em 29\/09\/2026/);
 click('[data-fin-worklist="all"]');select('period','open');
 const search=d.querySelector('#finance-receivable-patient');search.value='outra pessoa';search.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.deepEqual(ids(),['card:receipt:2','open:due:1']);
 select('contract','ledger:open');
 assert.deepEqual(ids(),['open:due:1']);
 assert.match(d.querySelector('[data-fin-receivable]').textContent,/sem vencimento/);
 click('[data-fin-pay="open"]');
 assert(d.querySelector('#finance-installment-payment-form'));
 assert.equal(d.querySelector('[name="replanBalance"]'),null);
 d.querySelector('#finance-dialog').close();
 controller.setWorklist({view:'all',personId:'other',patient:'Outra pessoa',ledgerId:'old-card',contractKey:'ledger:old-card'});
 controller.render('finance');
 assert.deepEqual(ids(),['card:receipt:1','card:receipt:2']);
 assert.equal(d.querySelector('#finance-month'),null);
 click('[data-fin-worklist="cash"]');
 assert.deepEqual(ids(),['card:receipt:1']);
});

for(const mode of ['advance','monthly'])test('cartao ja passado muda cobranca para repasses ('+mode+') sem confirmar caixa',async t=>{
 const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><div id="records-section"></div><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 t.after(()=>w.close());w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
 for(const name of ['payment-simulator-ui','receipt-ui','finance-ui'])w.eval(await readFile('public/'+name+'.js','utf8'));
 const d0={patient:'Pessoa de teste',personId:'person',description:'Clube fictício',saleDate:'2026-10-01',installments:12,paidCount:2,firstDueOn:'2026-10-01',total:3240,downPayment:0};
 let original={id:'ledger',kind:'installment',version:4,data:d0}, posted=[],newCredit=null;
 const get=()=>{const built=buildFinanceState([original,...(newCredit?[newCredit]:[])],{year:2026,selectedMonth:11},{today,year:2026,month:11});return {...built,receivables:buildFinanceReceivables(built)}};
 const ui=w.GeaneFinanceUI.install({esc:v=>String(v??''),icon:()=>'',toast:()=>{},api:async(action,body)=>{if(!body)return get();posted.push({action,body:structuredClone(body)});assert.equal(action,'finance-payment');original={...original,version:5,data:recordFinancePayment(original.data,{amount:body.amount,paidOn:body.receiptData.date,paymentId:body.requestId,receiptId:'new-credit'},today)};newCredit={id:'new-credit',kind:'revenue',version:1,data:{...body.receiptData,sale:0,personId:'person',patient:'Pessoa de teste',procedure:'Clube fictício',installmentId:'ledger'}};return {result:{}};}});
 ui.render('finance');await ui.refresh();
 assert.equal(get().receivables.filter(r=>r.origin==='patient').length,10);
 const button=d.querySelector('[data-fin-card-sale="ledger"]');assert(button);button.click();
 const f=d.querySelector('#finance-card-sale-form');assert(f);assert.equal(posted.length,0);assert.equal(f.elements.gross.value,'2700');assert.equal(f.elements.net.value,'');assert.equal(f.elements.date.value,'');
 const field=(name,value)=>{const el=f.elements[name];el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));el.dispatchEvent(new w.Event('change',{bubbles:true}));};
 field('date','2026-11-07');field('receiptMode',mode);field('net','2565');
 f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,30));
 assert.equal(posted.length,1,d.querySelector('#finance-form-error')?.textContent);
 assert.equal(posted[0].body.amount,2700);assert.equal(posted[0].body.receiptData.receiptPlan.installments,12);assert.deepEqual(posted[0].body.receiptData.receiptPlan.confirmations,{});
 const after=get().receivables;assert.equal(after.filter(r=>r.origin==='patient').length,0);
 assert.equal(after.filter(r=>r.origin==='acquirer'&&r.status==='open').length,mode==='advance'?1:12);assert.equal(after.filter(r=>r.status==='received').length,0);
 assert.equal(d.querySelector('[data-fin-worklist="acquirer"]').getAttribute('aria-pressed'),'true');
});

test('I4: Pix de parcela única é Pix à vista, mesmo vinculado a um parcelamento',()=>{
 const single={id:'pix1',kind:'installment',version:1,data:{patient:'Pessoa de teste',personId:'person',description:'Contrato único',paymentMethod:'Pix',installments:1,paidCount:0,firstDueOn:'2026-11-01'},balance:100,computed:{remainingSchedule:[{number:1,dueOn:'2026-11-01',remaining:100}]}};
 const rows=buildFinanceReceivables({revenue:[],installments:[single]});
 assert.equal(rows.find(row=>row.id==='pix1:due:1').modality,'Pix à vista');
 const direct={id:'pix-paid-1',kind:'revenue',data:{installmentId:'pix1',paymentMethod:'Pix',receiptPlan:{mode:'immediate',installments:1}},receipts:[{number:1,gross:100,net:100,receivedOn:today}]};
 const paid=buildFinanceReceivables({revenue:[direct],installments:[{...single,data:{...single.data,collectionPlan:{payments:[{receiptId:direct.id,allocations:[]}],entries:[{id:'only',number:1}]}}}]});
 assert.equal(paid.find(row=>row.rootId===direct.id).modality,'Pix à vista');
});

test('Gestão: parcelamento quitado mostra Pago de total e placeholder mostra contratado e saldo (regressão Layza)',async t=>{
 const dom=new JSDOM('<!doctype html><body><aside class="sidebar"><nav></nav></aside><div id="records-section"></div><h1 id="page-title"></h1><p id="page-subtitle"></p><span id="breadcrumb"></span></body>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
 t.after(()=>w.close());w.structuredClone=structuredClone;w.confirm=()=>true;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.eval(await readFile('public/receipt-ui.js','utf8'));w.eval(await readFile('public/finance-ui.js','utf8'));
 const items=[
  {id:'quitado',kind:'installment',version:1,data:{patient:'Pessoa fictícia',personId:'person',description:'Clube fictício',saleDate:'2026-01-16',total:1740,downPayment:0,installments:12,paidCount:12,firstDueOn:'2026-01-16'}},
  {id:'ledger-900',kind:'installment',version:1,data:{patient:'Pessoa fictícia',personId:'person',chartContractId:'contract-900',description:'Contrato fictício',saleDate:'2026-11-01',total:900,downPayment:0,installments:3,paidCount:0,firstDueOn:'2026-12-01'}},
  {id:'placeholder',kind:'revenue',version:1,data:{patient:'Pessoa fictícia',personId:'person',chartContractId:'contract-900',procedure:'Contrato fictício',date:'2026-11-01',quoted:900,sale:900,gross:0,net:0,status:'A receber',paymentMethod:'Outro',receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}}}},
 ];
 const built=buildFinanceState(items,{year:2026,selectedMonth:11},{today,year:2026,month:11});
 // A nota é só leitura: totais continuam os do placeholder bruto zero.
 assert.equal(built.totals.sales,900);
 assert.equal(built.installmentTotals.balance,900);
 const ui=w.GeaneFinanceUI.install({esc:value=>String(value??''),icon:()=>'',toast:()=>{},api:async()=>({...structuredClone(built),receivables:buildFinanceReceivables(built)})});
 ui.render('gestao');await ui.refresh();
 const click=selector=>{const el=d.querySelector(selector);assert(el,selector);el.click();};
 click('button[data-fin-tab="installment"]');
 const settled=d.querySelector('[data-fin-row="quitado"]');
 assert(settled);
 assert.match(settled.textContent,/Saldo em aberto\s*R\$\s*0,00/);
 assert.match(settled.textContent,/Pago: R\$\s*1\.740,00 de R\$\s*1\.740,00 · Quitado/);
 assert.match(settled.textContent,/12 de 12 parcelas pagas/);
 click('[data-fin-tab="panel"]');click('[data-fin-tab="revenue"]');
 const placeholder=d.querySelector('[data-fin-row="placeholder"]');
 assert(placeholder);
 assert.match(placeholder.textContent,/Valor bruto\s*R\$\s*0,00/);
 assert.match(placeholder.textContent,/Valor contratado: R\$\s*900,00 · Saldo do parcelamento: R\$\s*900,00/);
});
