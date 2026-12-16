import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {prepareContractPayment} from '../lib/patient-chart-contract-payment.js';
import {validateContractTerms} from '../lib/contract-control.js';
import {paymentReceiptData} from '../lib/payment-settings.js';
import {calculateFinanceReceipts} from '../lib/finance-engine.js';

test('InfinitePay 6x: paciente quitada, um repasse líquido em 1 dia útil',async()=>{
 const settings={version:1,banks:[{id:'b1',name:'InfinitePay',active:true}],methods:[{id:'infinite',name:'InfinitePay',type:'credit',collection:'installments',mode:'monthly',bankId:'b1',active:true,maxInstallments:12,feeRules:[{from:2,to:6,percent:8.28,fixed:0,settlementDays:30}]}]};
 const source=paymentReceiptData(settings,{methodId:'infinite',amount:1500,installments:6,paidOn:'2026-12-15'});
 assert.equal(source.receiptPlan.mode,'advance');
 assert.equal(source.paymentSnapshot.settlementDays,1);
 const result=await prepareContractPayment({contractId:randomUUID(),personId:randomUUID(),patient:{name:'Paciente teste'},body:{requestId:randomUUID(),data:{amount:1500,title:'Preenchimento 4 mL',contractedOn:'2026-12-15',chartData:{quantity:4}},payment:{installments:6,plannedPaymentMethod:'InfinitePay'},receiptData:source}});
 assert.equal(result.customerPaid,1500);assert.equal(result.balance,0);assert.equal(result.installment,null);
 const expected=calculateFinanceReceipts(result.receipt.data,'2026-12-15');
 assert.equal(expected.length,1);
 assert.equal(expected[0].dueOn,'2026-12-16');
 assert.ok(expected[0].net<1500);
});

test('InfinitePay planejado sem pagamento autorizado é barrado com explicação',async()=>{
 await assert.rejects(prepareContractPayment({contractId:randomUUID(),personId:randomUUID(),patient:{name:'Paciente teste'},body:{requestId:randomUUID(),data:{amount:1500,title:'Preenchimento',contractedOn:'2026-12-15',chartData:{}},payment:{installments:6,plannedPaymentMethod:'InfinitePay'}}}),/1 dia útil/);
});

test('repasse de taxas é preservado nos termos',()=>{
 const terms=validateContractTerms({type:'package',items:[{id:'primary',name:'Preenchimento',quantity:1}],release:'immediate',paymentMethod:'InfinitePay',feePassThrough:{baseAmount:1500,patientTotal:1635.51,fee:135.51,percent:8.28,fixed:0,installments:6,methodName:'InfinitePay',perInstallment:272.59}});
 assert.equal(terms.feePassThrough.patientTotal,1635.51);
 assert.equal(terms.feePassThrough.baseAmount,1500);
});

test('sem tela de pagamento repetida; documentos sem corrida; pad força abertura',()=>{
 const ui=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
 assert.doesNotMatch(ui,/Ir para o pagamento|bindPaymentOverlay|bindNegotiatePaymentOverlay/);
 assert.match(ui,/neg-actions neg-footer/);
 const docs=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(docs,/templatesPromise/);
 assert.match(docs,/\{force:true\}/);
 const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
 assert.match(rel,/item\.contractedQuantity>1&&item\.unit==='mL'/);
});

test('Duda: 4 mL é 1 atendimento, não 4 sessões',async()=>{
 const {buildContractControl}=await import('../lib/contract-control.js');
 const contractId=randomUUID(),procedureId=randomUUID();
 const agreement={id:contractId,kind:'contract',version:1,data:{title:'Preenchimento',amount:1500,contractedOn:'2026-12-15',procedureKey:'filler',procedureId,chartData:{name:'Preenchimento',quantity:4,sessionCount:null,procedureKey:'filler'},terms:{type:'package',items:[{id:'primary',name:'Preenchimento',quantity:4}],release:'immediate',paymentMethod:'InfinitePay'}}};
 const [row]=buildContractControl({entries:[agreement],procedures:[{id:procedureId,status:'active',procedure_key:'filler',performed_on:'2026-12-15'}],today:'2026-12-16'}).contracts;
 assert.equal(row.count,1);assert.equal(row.used,1);
 assert.equal(row.items[0].quantity,1);
 assert.equal(row.items[0].contractedQuantity,4);
 assert.equal(row.items[0].unit,'mL');
 const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
 assert.match(rel,/preenchimento\|filler\|hialur/);
 assert.match(rel,/balance\.contracted<balance\.executed/);
 const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
 assert.match(chart,/quantityUnit\?1:chartData\.quantity/);
});

test('4 mL executado não infla sessões; rascunho mantém repasse; documentos geram',async()=>{
 const {buildContractControl}=await import('../lib/contract-control.js');
 const contractId=randomUUID(),procedureId=randomUUID();
 const agreement={id:contractId,kind:'contract',version:1,data:{title:'Preenchimento',amount:1500,contractedOn:'2026-12-15',procedureKey:'filler',chartData:{name:'Preenchimento',quantity:4,procedureKey:'filler'},terms:{type:'package',items:[{id:'primary',name:'Preenchimento',quantity:4}],release:'immediate',paymentMethod:'InfinitePay'}}};
 const use={id:randomUUID(),kind:'planning',version:1,data:{mode:'contract-use',targetType:'contract',targetId:contractId,itemId:'primary',procedureId,quantity:4,linked:true}};
 const [row]=buildContractControl({entries:[agreement,use],procedures:[{id:procedureId,status:'active',procedure_key:'filler',performed_on:'2026-12-15'}],today:'2026-12-16'}).contracts;
 assert.equal(row.count,1);assert.equal(row.used,1);assert.equal(row.items[0].used,1);
 assert.equal(row.uses[0].executedQuantity,4);assert.equal(row.uses[0].executedUnit,'mL');
 const chart=readFileSync(new URL('../public/patient-chart-ui.js',import.meta.url),'utf8');
 assert.match(chart,/feePassThroughHtml\(Boolean\(proposal\?\.data\.feePassThrough\)\)/);
 assert.match(chart,/paymentTwoStepHtml\(proposal\?\.data\.paymentMethod/);
 const docs=readFileSync(new URL('../public/patient-chart-documents-ui.js',import.meta.url),'utf8');
 assert.match(docs,/imageDocMissing/);
 assert.match(docs,/prepareConsentTerms\(\{forceRenew:true\}\)/);
 assert.match(docs,/data-doc-cycle-open-wa/);
});

test('baixa parcial: 2 de 4 mL deixa saldo de 2 mL',async()=>{
 const {buildContractControl}=await import('../lib/contract-control.js');
 const contractId=randomUUID(),procedureId=randomUUID();
 const agreement={id:contractId,kind:'contract',version:1,data:{title:'Preenchimento',amount:1500,contractedOn:'2026-12-15',procedureKey:'filler',chartData:{name:'Preenchimento',quantity:4,procedureKey:'filler'},terms:{type:'package',items:[{id:'primary',name:'Preenchimento',quantity:4}],release:'immediate',paymentMethod:'Pix'}}};
 const use={id:randomUUID(),kind:'planning',version:1,data:{mode:'contract-use',targetType:'contract',targetId:contractId,itemId:'primary',procedureId,quantity:1,linked:true}};
 const detail={id:randomUUID(),kind:'procedure-detail',version:1,data:{procedureId,name:'Preenchimento',quantity:1,volumeMl:2}};
 const [row]=buildContractControl({entries:[agreement,use,detail],procedures:[{id:procedureId,status:'active',procedure_key:'filler',performed_on:'2026-12-16'}],today:'2026-12-16'}).contracts;
 assert.equal(row.items[0].executedQuantity,2);
 assert.equal(row.items[0].remainingQuantity,2);
 const rel=readFileSync(new URL('../public/relationship-ui.js',import.meta.url),'utf8');
 assert.match(rel,/pode executar tudo ou fracionar/);
 assert.match(rel,/saldo fica/);
 const chart=readFileSync(new URL('../public/../lib/patient-chart.js',import.meta.url),'utf8');
 assert.match(chart,/partialBalance/);
});

test('Link InfinitePay 1 dia útil: taxas cadastradas e Gabrielly 2090 6x',async()=>{
 const {normalizePaymentSettings,simulatePayment}=await import('../lib/payment-settings.js');
 const settings=normalizePaymentSettings({version:1,banks:[{id:'b1',name:'InfinitePay',active:true}],methods:[{id:'infinite',name:'InfinitePay 1 dia útil Visa/Master',type:'credit',collection:'installments',mode:'advance',bankId:'b1',active:true,maxInstallments:12,feeRules:[{from:6,to:6,percent:8.28,fixed:0,settlementDays:1}]}]});
 const link=settings.methods.find(m=>m.name.includes('Link InfinitePay'));
 assert.deepEqual(link.feeRules.map(r=>r.percent),[4.20,6.09,7.01,7.91,8.80,9.67,12.59,13.42,14.25,15.06,15.87,16.66]);
 const result=simulatePayment(settings,{amount:2090,paidOn:'2026-12-16',methodId:link.id,installments:6});
 assert.equal(result.fee,202.10);assert.equal(result.net,1887.90);
});
test('repasse da negociação preservado na proposta salva',async()=>{
 const {validateProposal}=await import('../lib/proposals.js');
 const proposal=validateProposal({title:'Lábio e toxina',status:'presented',presentedOn:'2026-12-16',items:[{id:'00000000-0000-4000-8000-000000000001',name:'Preenchimento',procedureKey:'filler',quantity:1,unitPrice:2090}],paymentMethod:'Link InfinitePay',feePassThrough:true,installments:6,downPayment:0});
 assert.equal(proposal.feePassThrough,true);
});
