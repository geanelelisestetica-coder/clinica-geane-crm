/** Payment configuration and estimates. Pure functions, no stored-data writes. */
import {nextBusinessDay,recurringCalendar} from './recurring-payments.js';
const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const own=(object,key)=>Object.hasOwn(object,key),clone=value=>JSON.parse(JSON.stringify(value));
const TYPES=new Set(['pix','cash','debit','credit','transfer','boleto','other']);
const COLLECTIONS=new Set(['once','recurring','installments']);
const MODES=new Set(['immediate','advance','monthly']);
const identifier=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(value);
const number=(value,min,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
const integer=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
const name=value=>typeof value==='string'&&value.trim().length>0&&value.length<=200;
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(+new Date(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
export function paymentCents(value){if(!number(value,0,999999999999))fail('Informe um valor monetário válido.');return Math.round((value+Number.EPSILON)*100);}
export function normalizePaymentSettings(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==undefined&&value.version!==1)fail('Confira as configurações de recebimento.');
 const banks=value.banks??[],methods=value.methods??[];
 if(!Array.isArray(banks)||banks.length>100||!Array.isArray(methods)||methods.length>300)fail('Confira os bancos e as formas de recebimento.');
 const bankIds=new Set(),methodIds=new Set();
 const cleanBanks=banks.map(bank=>{if(!bank||!identifier(bank.id)||bankIds.has(bank.id)||!name(bank.name)||typeof bank.active!=='boolean')fail('Cada banco precisa de identificador, nome e situação válidos.');bankIds.add(bank.id);return {id:bank.id,name:bank.name.trim(),active:bank.active};});
 const cleanMethods=methods.map(method=>{
  if(!method||!identifier(method.id)||methodIds.has(method.id)||!name(method.name)||!TYPES.has(method.type)||!COLLECTIONS.has(method.collection)||!MODES.has(method.mode)||typeof method.active!=='boolean'||!integer(method.maxInstallments,1,120))fail('Confira o nome, tipo e parcelas de cada forma de recebimento.');
  if(method.bankId!==null&&method.bankId!==undefined&&!bankIds.has(method.bankId))fail('Escolha um banco cadastrado para a forma de recebimento.');
  if(method.type!=='credit'&&method.mode!=='immediate')fail('Antecipação e créditos mensais são opções de cartão de crédito.');
  if(method.type==='credit'&&method.mode==='immediate')fail('No cartão de crédito, escolha antecipado ou sem antecipar.');
  const rules=method.feeRules??[];
  if(!Array.isArray(rules)||!rules.length||rules.length>120)fail('Cadastre ao menos uma regra de taxa para cada forma.');
  const counts=new Set(),feeRules=rules.map(rule=>{if(!rule||!integer(rule.from,1,120)||!integer(rule.to,rule.from,120)||!number(rule.percent,0,100)||!number(rule.fixed,0,999999999)||!integer(rule.settlementDays,0,365))fail('Confira a faixa de parcelas, taxa e prazo de crédito.');for(let count=rule.from;count<=rule.to;count++){if(counts.has(count))fail('As faixas de parcelas da mesma forma não podem se sobrepor.');counts.add(count);}return {from:rule.from,to:rule.to,percent:rule.percent,fixed:rule.fixed,settlementDays:rule.settlementDays};});
  methodIds.add(method.id);return {id:method.id,name:method.name.trim(),type:method.type,collection:method.collection,bankId:method.bankId??null,active:method.active,mode:method.mode,maxInstallments:method.maxInstallments,feeRules};
 });
 // Taxas oficiais do Link InfinitePay (plano 1 dia útil, foto da Geane
 // em 16/12/2026): método sempre cadastrado/atualizado, distinto do
 // InfinitePay presencial. Gabrielly R$ 2.090 em 6x: taxa R$ 202,10,
 // líquido R$ 1.887,90.
 const linkRates=[4.20,6.09,7.01,7.91,8.80,9.67,12.59,13.42,14.25,15.06,15.87,16.66];
 const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 let infiniteBank=cleanBanks.find(bank=>fold(bank.name).includes('infinite'));
 if(!infiniteBank){infiniteBank={id:'infinitepay',name:'InfinitePay',active:true};cleanBanks.push(infiniteBank);}
 const linkMethod={id:'link-infinitepay',name:'Link InfinitePay · 1 dia útil',type:'credit',collection:'installments',bankId:infiniteBank.id,active:true,mode:'advance',maxInstallments:12,feeRules:linkRates.map((percent,index)=>({from:index+1,to:index+1,percent,fixed:0,settlementDays:1}))};
 const existingLink=cleanMethods.findIndex(method=>method.id===linkMethod.id||fold(method.name).includes('link')&&fold(method.name).includes('infinite'));
 if(existingLink>=0)cleanMethods[existingLink]={...linkMethod,id:cleanMethods[existingLink].id};else cleanMethods.push(linkMethod);
 return {version:1,banks:cleanBanks,methods:cleanMethods};
}
function addDays(value,days){const day=new Date(value+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+days);return day.toISOString().slice(0,10);}
function addMonths(value,months){const day=new Date(value+'T12:00:00Z'),anchor=day.getUTCDate();day.setUTCDate(1);day.setUTCMonth(day.getUTCMonth()+months);const last=new Date(+day);last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);day.setUTCDate(Math.min(anchor,last.getUTCDate()));return day.toISOString().slice(0,10);}
export function normalizePaymentSnapshot(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.version!==1||!identifier(value.methodId)||!name(value.methodName)||!TYPES.has(value.type)||!COLLECTIONS.has(value.collection)||!MODES.has(value.mode)||!integer(value.installments,1,120)||!number(value.percent,0,100)||!number(value.fixed,0,999999999)||!integer(value.settlementDays,0,365)||value.bankId!==null&&!identifier(value.bankId)||value.bankName!==null&&!name(value.bankName))fail('Confira as condições salvas da forma de recebimento.');
 return clone(value);
}
export function simulatePayment(value,input={}){
 const settings=normalizePaymentSettings(value),method=settings.methods.find(row=>row.id===input.methodId);
 if(!method||!method.active)fail('Escolha uma forma de recebimento ativa.');
 const bank=method.bankId?settings.banks.find(row=>row.id===method.bankId):null;if(bank&&!bank.active)fail('O banco desta forma está inativo. Escolha outra opção.');
 const installments=input.installments??1;if(!integer(installments,1,method.maxInstallments))fail('Confira a quantidade de parcelas desta forma.');
 if(method.collection==='once'&&installments!==1)fail('Esta forma está configurada para pagamento único.');
 const rule=method.feeRules.find(row=>installments>=row.from&&installments<=row.to);if(!rule)fail('Cadastre a taxa para esta quantidade de parcelas.');
 if(!validDay(input.paidOn))fail('Informe a data do pagamento para simular o crédito.');
 const grossCents=paymentCents(input.amount),feeCents=Math.round(grossCents*rule.percent/100)+paymentCents(rule.fixed);if(feeCents>grossCents)fail('A taxa não pode superar o valor recebido.');
 const recurring=method.type==='credit'&&method.collection==='recurring',firstChargeOn=input.firstChargeOn||input.paidOn,infiniteAdvance=method.type==='credit'&&!recurring&&/infinite/.test((method.name+' '+(bank?.name||'')).toLowerCase()),effectiveMode=infiniteAdvance?'advance':method.mode,effectiveSettlementDays=infiniteAdvance?1:rule.settlementDays;
 if(recurring&&(!validDay(firstChargeOn)||firstChargeOn<input.paidOn))fail('A primeira cobrança deve ser na data da compra ou depois.');
 const count=effectiveMode==='monthly'||recurring?installments:1,part=(total,index)=>Math.floor(total/count)+(index<total%count?1:0),first=effectiveMode==='advance'&&effectiveSettlementDays===1?nextBusinessDay(input.paidOn):addDays(input.paidOn,effectiveSettlementDays);
 const snapshot={version:1,methodId:method.id,methodName:method.name,bankId:bank?.id??null,bankName:bank?.name??null,type:method.type,collection:method.collection,mode:effectiveMode,installments,percent:rule.percent,fixed:rule.fixed,settlementDays:effectiveSettlementDays};
 const calendar=recurring?recurringCalendar({gross:grossCents/100,net:(grossCents-feeCents)/100,installments,firstChargeOn}):null;
 const receipts=Array.from({length:count},(_,index)=>{const gross=part(grossCents,index),fee=part(feeCents,index);return {number:index+1,dueOn:recurring?null:effectiveMode==='monthly'?addMonths(first,index):first,gross:gross/100,fee:fee/100,net:(gross-fee)/100,...(recurring?{chargeOn:calendar[index].chargeOn,chargeStatus:'scheduled'}:{})};});
 return {gross:grossCents/100,fee:feeCents/100,net:(grossCents-feeCents)/100,installments,receipts,snapshot,patientInstallment:receipts[0].gross};
}
export function paymentReceiptData(settings,input={}){
 const result=simulatePayment(settings,input),credit=result.snapshot.type==='credit',recurring=credit&&result.snapshot.collection==='recurring';
 const confirmations=recurring?{}:clone(input.confirmations||{});
 const calendar=recurring?recurringCalendar({gross:result.gross,net:result.net,installments:result.installments,firstChargeOn:input.firstChargeOn||input.paidOn}):null;
 const receiptPlan={version:1,mode:recurring?'recurring':credit?result.snapshot.mode:'immediate',installments:credit?result.installments:1,confirmations,...(calendar?{calendar}:result.snapshot.mode==='advance'&&result.snapshot.settlementDays===1?{firstDueOn:result.receipts[0].dueOn}:{})};
 return {date:input.paidOn,paymentMethod:result.snapshot.methodName,gross:result.gross,net:result.net,feeOverride:result.fee,paymentSnapshot:result.snapshot,receiptPlan,status:Object.keys(confirmations).length===result.receipts.length?'Recebido':'A receber'};
}
