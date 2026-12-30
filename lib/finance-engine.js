import {normalizePaymentSettings,normalizePaymentSnapshot} from './payment-settings.js';
import {contractSettlementBreakdown,validateServiceCredits} from './contract-settlements.js';
import {isRecurringReceipt,validateRecurringCalendar} from './recurring-payments.js';
/** Financial rules translated from the six sheets of fluxo atualizado.xlsx.
 * Pure calculations: no database writes, implied receipts or CRM changes.
 */
export const FINANCE_MONTHS=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const KINDS=new Set(['revenue','expense','installment']);
const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const clone=value=>JSON.parse(JSON.stringify(value));
const own=(value,key)=>Object.hasOwn(value,key);
const blank=value=>value===null||value===undefined||value==='';
const numeric=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const amount=value=>numeric(value);
// Source inputs include fractions of cents. Sum decimal inputs exactly instead
// of rounding every receipt to cents and changing the workbook's cash totals.
function addExact(...values){
 const parts=values.filter(value=>numeric(value)!==null).map(value=>{const [base,e='0']=String(value).toLowerCase().split('e'),negative=base.startsWith('-'),unsigned=base.replace(/^[-+]/,''),[whole,fraction='']=unsigned.split('.');let coefficient=BigInt((negative?'-':'')+(whole+fraction)),scale=fraction.length-Number(e);if(scale<0){coefficient*=10n**BigInt(-scale);scale=0;}return {coefficient,scale};});
 if(!parts.length)return 0;const scale=Math.max(...parts.map(p=>p.scale)),units=parts.reduce((total,p)=>total+p.coefficient*10n**BigInt(scale-p.scale),0n),negative=units<0n,digits=String(negative?-units:units).padStart(scale+1,'0');return Number((negative?'-':'')+(scale?digits.slice(0,-scale)+'.'+digits.slice(-scale):digits));
}
const money=number=>Number(number.toFixed(12));
const sum=(rows,key)=>addExact(...rows.map(row=>row[key]));
const ratio=(n,d)=>numeric(n)!==null&&numeric(d)!==null&&d!==0?n/d:null;
export function validFinanceDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||+value.slice(0,4)<1)return false;
 const date=new Date(value+'T12:00:00Z');return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}
const day=value=>typeof value==='string'&&validFinanceDay(value.slice(0,10))?value.slice(0,10):null;
export function financeToday(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
export function addFinanceDays(value,days){if(!validFinanceDay(value)||!Number.isInteger(days))throw new Error('Confira a data e o intervalo.');const date=new Date(value+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);}
/** Always anchor to the initial day: January 31 -> February 28 -> March 31. */
export function addFinanceMonths(value,months){
 if(!validFinanceDay(value)||!Number.isInteger(months))throw new Error('Confira a data e o intervalo mensal.');
 const date=new Date(value+'T12:00:00Z'),anchor=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
 const last=new Date(+date);last.setUTCMonth(last.getUTCMonth()+1);last.setUTCDate(0);date.setUTCDate(Math.min(anchor,last.getUTCDate()));
 return date.toISOString().slice(0,10);
}
const daysBetween=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/86400000);
const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const MONEY_FIELDS={revenue:['quoted','sale','gross','net','feeOverride'],expense:['amount'],installment:['total','downPayment','installmentValueOverride']};
const TEXT_FIELDS={revenue:['patient','procedure','status','paymentMethod','notes'],expense:['description','category','status','paymentMethod','notes'],installment:['patient','description','notes']};
const DATE_FIELDS={revenue:['date'],expense:['date'],installment:['saleDate','firstDueOn']};
const EXPENSE_OVERRIDE_FIELDS=new Set([...MONEY_FIELDS.expense,...TEXT_FIELDS.expense,...DATE_FIELDS.expense]);
const validMonthKey=value=>typeof value==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value)&&value>='2020-01'&&value<='2200-12';
const hasReceiptPlan=data=>data.receiptPlan!==undefined&&data.receiptPlan!==null;
const creditMethod=value=>{const label=fold(value);return /infinite/.test(label)&&!/debito|debit/.test(label)||/credito|credit/.test(label)||/cartao|card/.test(label)&&!/debito|debit/.test(label);};
const infiniteAdvance=data=>/infinite/.test(fold([data?.paymentMethod,data?.paymentSnapshot?.methodName,data?.paymentSnapshot?.bankName].join(' ')))&&data?.receiptPlan?.mode!=='recurring'&&data?.paymentSnapshot?.type!=='debit';
const nextBusinessDay=value=>{let day=addFinanceDays(value,1);while([0,6].includes(new Date(day+'T12:00:00Z').getUTCDay()))day=addFinanceDays(day,1);return day;};
// Canonical payment-method group for the finance report. The saved snapshot
// type wins when present; otherwise the stored label decides. "Cartão" alone
// is credit, matching creditMethod above. Combined labels such as
// "Dinheiro + Cartão de Crédito" count under the card method.
const PAYMENT_METHOD_ORDER=['Pix','Cartão de crédito','Cartão de débito','Dinheiro','Boleto','Transferência','Outro'];
const PAYMENT_METHOD_BY_SNAPSHOT={pix:'Pix',cash:'Dinheiro',debit:'Cartão de débito',credit:'Cartão de crédito',transfer:'Transferência',boleto:'Boleto'};
export function classifyPaymentMethod(value,data={}){
 const snapshot=PAYMENT_METHOD_BY_SNAPSHOT[data?.paymentSnapshot?.type];
 if(snapshot)return snapshot;
 const label=fold(value);
 if(/debito|debit/.test(label))return 'Cartão de débito';
 if(/credito|credit/.test(label))return 'Cartão de crédito';
 if(/pix/.test(label))return 'Pix';
 if(/boleto/.test(label))return 'Boleto';
 if(/transfer/.test(label))return 'Transferência';
 if(/dinheiro/.test(label))return 'Dinheiro';
 if(/cartao|card/.test(label))return 'Cartão de crédito';
 return 'Outro';
}
// Pagamento combinado em duas formas: cada parte é lançada com a sua forma,
// e a soma das partes precisa fechar com o total do pagamento. A taxa do
// cartão vale só sobre a parte do cartão; as demais partes não têm taxa.
const splitMethodKey=part=>String(part?.paymentSnapshot?.type||part?.paymentMethod||'').normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase();
export function validateSplitPayment(parts,total){
 if(!Array.isArray(parts)||parts.length!==2)fail('Informe as duas formas do pagamento combinado.');
 for(const part of parts){
  if(!part||typeof part!=='object'||Array.isArray(part)||typeof part.paymentMethod!=='string'||!part.paymentMethod.trim()||part.paymentMethod.length>1000)fail('Informe a forma de recebimento de cada parte do pagamento.');
  if(numeric(part.gross)===null||receiptCents(part.gross)<=0)fail('Informe um valor maior que zero em cada forma do pagamento.');
  if(part.net!==undefined&&part.net!==null&&(numeric(part.net)===null||part.net<0||part.net>part.gross))fail('O líquido de cada parte deve ficar entre zero e o valor bruto da parte.');
 }
 if(splitMethodKey(parts[0])===splitMethodKey(parts[1]))fail('Escolha duas formas de recebimento diferentes.');
 if(numeric(total)===null||receiptCents(parts[0].gross)+receiptCents(parts[1].gross)!==receiptCents(total))fail('Os valores das duas formas devem somar o valor total do pagamento.');
 return parts;
}
function paymentMethodBreakdown(receipts,revenueRows){
 const groups=new Map();
 const add=(paymentMethod,snapshot,gross,fee,net)=>{
  const name=classifyPaymentMethod(paymentMethod,{paymentSnapshot:snapshot});
  const existing=groups.get(name)??{name,gross:0,fee:0,net:0,count:0};
  existing.gross=addExact(existing.gross,gross??0);
  existing.fee=addExact(existing.fee,fee??0);
  existing.net=addExact(existing.net,net??0);
  existing.count++;
  groups.set(name,existing);
 };
 for(const receipt of receipts)add(receipt.paymentMethod,receipt.paymentSnapshot,receipt.gross,receipt.fee,receipt.net);
 for(const row of revenueRows)if(!row.hasReceiptPlan)add(row.data.paymentMethod,row.data.paymentSnapshot,row.gross,row.fee,row.net);
 return [...groups.values()].sort((a,b)=>PAYMENT_METHOD_ORDER.indexOf(a.name)-PAYMENT_METHOD_ORDER.indexOf(b.name));
}
// New settlement plans use payable cents. Historical workbook amounts never
// enter this conversion, so their original fractional cents remain exact.
function receiptCents(value){
 const [base,exponent='0']=String(value).toLowerCase().split('e'),[whole,fraction='']=base.split('.');
 let units=BigInt(whole+fraction),scale=fraction.length-Number(exponent)-2;
 if(scale>0){const divisor=10n**BigInt(scale);units=(units+divisor/2n)/divisor;}else if(scale<0)units*=10n**BigInt(-scale);
 return Number(units);
}
/** Mudança de valor da mensalidade no meio do contrato: a partir da
 * parcela N, o valor passa a ser outro (ex.: R$ 145 até junho, R$ 155 de
 * julho em diante). O total contratado é a soma dos valores de cada
 * parcela; a parcela em aberto exibe o próprio valor dela, nunca o resto
 * jogado nela. Não combina com parcelas mensais personalizadas. */
export function installmentValueChanges(data={}){
 if(!Array.isArray(data.installmentValueChanges))return [];
 return [...data.installmentValueChanges]
  .filter(change=>change&&typeof change==='object'&&!Array.isArray(change)&&Number.isInteger(change.fromNumber)&&change.fromNumber>=1&&numeric(change.value)!==null&&change.value>0)
  .sort((a,b)=>a.fromNumber-b.fromNumber||String(a.on||'').localeCompare(String(b.on||'')));
}
export function installmentValueAt(data={},number){
 if(data.schedule==='monthly'&&Array.isArray(data.installmentAmounts)&&data.installmentAmounts[number-1]!==undefined)return amount(data.installmentAmounts[number-1]);
 const changes=installmentValueChanges(data);
 let value=null;
 for(const change of changes)if(change.fromNumber<=number)value=change.value;
 if(value!==null)return value;
 if(changes.length){
  // Com mudança de valor, a base é o que sobra do total para as parcelas
  // antes da primeira mudança, dividido igualmente (ex.: total 1800,
  // 6 parcelas a 155 a partir da 7ª → base 145). O valor por parcela
  // antigo não serve de base: ele já é o valor novo.
  if(!Number.isInteger(data.installments)||data.installments<1||numeric(data.total)===null||numeric(data.downPayment)===null)return null;
  const first=changes[0].fromNumber,baseCount=first-1;
  if(baseCount<=0)return null;
  let changedSum=0;
  for(let n=first;n<=data.installments;n++){let changed=null;for(const change of changes)if(change.fromNumber<=n)changed=change.value;changedSum=addExact(changedSum,changed||0);}
  const basePrincipal=addExact(data.total,-data.downPayment,-changedSum);
  if(basePrincipal<=0)return null;
  return legacyInstallmentCents(receiptCents(basePrincipal),baseCount,number-1)/100;
 }
 if(!blank(data.installmentValueOverride))return amount(data.installmentValueOverride);
 if(!Number.isInteger(data.installments)||data.installments<1||numeric(data.total)===null||numeric(data.downPayment)===null)return null;
 return legacyInstallmentCents(receiptCents(addExact(data.total,-data.downPayment)),data.installments,number-1)/100;
}
export function installmentScheduleTotal(data={}){
 if(!Number.isInteger(data.installments)||data.installments<1)return null;
 let total=0;
 for(let number=1;number<=data.installments;number++){const value=installmentValueAt(data,number);if(value===null)return null;total=addExact(total,value);}
 return addExact(data.downPayment||0,total);
}
function validateReceiptPlan(data,today=financeToday()){
 if(!hasReceiptPlan(data))return;
 const plan=data.receiptPlan;
 if(!plan||typeof plan!=='object'||Array.isArray(plan)||plan.version!==1||Object.keys(plan).some(key=>!['version','mode','installments','confirmations','firstDueOn','calendar'].includes(key)))fail('Confira o plano de recebimento da receita.');
 if(!validFinanceDay(data.date)||typeof data.paymentMethod!=='string'||!data.paymentMethod.trim()||data.paymentMethod.length>1000)fail('Informe a data do pagamento e a forma de recebimento.');
 if(numeric(data.gross)===null||numeric(data.net)===null||data.gross<0||data.net<0||data.gross>999999999999||data.net>data.gross)fail('Informe os valores bruto e líquido do recebimento. O líquido não pode superar o bruto.');
 if(!Number.isInteger(plan.installments)||plan.installments<1||plan.installments>1200)fail('Informe uma quantidade de parcelas entre 1 e 1200.');
 const recurring=isRecurringReceipt(data);
 if(data.paymentSnapshot){const snapshot=normalizePaymentSnapshot(data.paymentSnapshot);if(snapshot.type==='credit'&&((recurring?snapshot.collection!=='recurring':snapshot.mode!==plan.mode&&!(infiniteAdvance(data)&&plan.mode==='advance'))||snapshot.installments!==plan.installments)||snapshot.type!=='credit'&&plan.mode!=='immediate')fail('O calendário deve manter a forma de recebimento escolhida.');const expected=Math.round(receiptCents(data.gross)*snapshot.percent/100)+receiptCents(snapshot.fixed);if(expected!==receiptCents(data.gross)-receiptCents(data.net))fail('O líquido deve corresponder à taxa salva nesta opção de recebimento.');}
 if(data.paymentSnapshot?normalizePaymentSnapshot(data.paymentSnapshot).type==='credit':creditMethod(data.paymentMethod)){
  if(!['advance','monthly','recurring'].includes(plan.mode))fail('Escolha como o cartão será cobrado e repassado.');
 }else if(plan.mode!=='immediate'||plan.installments!==1)fail('Esta forma de recebimento deve ser registrada à vista, em uma parcela.');
 if(!blank(data.feeOverride)&&(numeric(data.feeOverride)===null||data.feeOverride<0||receiptCents(data.feeOverride)!==receiptCents(data.gross)-receiptCents(data.net)))fail('A taxa informada deve corresponder ao valor bruto menos o líquido.');
 const confirmations=plan.confirmations??{},count=plan.mode==='monthly'||recurring?plan.installments:1;
 if(!confirmations||typeof confirmations!=='object'||Array.isArray(confirmations)||Object.keys(confirmations).length>count)fail('Confira as confirmações dos recebimentos.');
 for(const [number,receivedOn]of Object.entries(confirmations)){
  if(!/^[1-9]\d*$/.test(number)||Number(number)>count||!validFinanceDay(receivedOn)||receivedOn<data.date||!validFinanceDay(today)||receivedOn>today)fail('Confirme cada recebimento com uma data real, entre o pagamento e hoje.');
 }
 if(plan.firstDueOn!=null&&(!validFinanceDay(plan.firstDueOn)||plan.firstDueOn<data.date))fail('A previsão de repasse deve ser na data da compra ou depois.');
 if(recurring){validateRecurringCalendar(data,today);return;}
 if(plan.calendar!==undefined){
  if(!['monthly','advance'].includes(plan.mode)||!Array.isArray(plan.calendar)||plan.calendar.length!==count)fail('Confira a agenda da operadora.');
  const grossCents=receiptCents(data.gross);
  for(const [index,entry] of plan.calendar.entries()){
   const gross=(Math.floor(grossCents/count)+(index<grossCents%count?1:0))/100;
   const validNet=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=gross&&receiptCents(value)/100===value;
   if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).some(key=>!['dueOn','expectedNet','receivedNet','advance','divergenceReason','divergenceKind'].includes(key))||
      (entry.dueOn!==null&&(!validFinanceDay(entry.dueOn)||entry.dueOn<data.date))||
      (entry.expectedNet!==null&&!validNet(entry.expectedNet))||
      (entry.advance!==undefined&&typeof entry.advance!=='boolean')||
      (entry.divergenceKind!==undefined&&!['taxa','antecipacao','ajuste','retencao','outro'].includes(entry.divergenceKind))||
      (entry.divergenceReason!==undefined&&typeof entry.divergenceReason!=='string')||
      (confirmations[index+1]?!validNet(entry.receivedNet):entry.receivedNet!=null))fail('Confira previsão, líquido e confirmação de cada repasse.');
  }
 }
}
/** Acquirer settlements are separate from the patient's installment ledger. */
export function calculateFinanceReceipts(data={},today=financeToday()){
 if(data.paymentReversal)return [];
 if(!hasReceiptPlan(data))return [];
 validateReceiptPlan(data,today);
 const plan=data.receiptPlan,recurring=isRecurringReceipt(data),advance=infiniteAdvance(data)||plan.mode==='advance',count=plan.mode==='monthly'&&!advance||recurring?plan.installments:1,grossCents=receiptCents(data.gross),netCents=receiptCents(data.net),feeCents=grossCents-netCents;
 const firstDueOn=infiniteAdvance(data)?nextBusinessDay(data.date):plan.firstDueOn??(data.paymentSnapshot?addFinanceDays(data.date,normalizePaymentSnapshot(data.paymentSnapshot).settlementDays):plan.mode==='advance'?addFinanceDays(data.date,1):plan.mode==='monthly'?addFinanceDays(data.date,30):data.date);
 // Split gross and fees independently, then derive net: every installment and
 // the complete plan obey gross = fee + net, including residual cents.
 const portion=(total,index)=>Math.floor(total/count)+(index<total%count?1:0);
 return Array.from({length:count},(_,index)=>{
  const number=index+1,gross=portion(grossCents,index),fee=portion(feeCents,index),receivedOn=plan.confirmations?.[String(number)]??null;
  if(plan.calendar){
   const {dueOn,expectedNet,receivedNet=null,advance=false,chargeOn,chargeStatus,approvedOn,divergenceReason,divergenceKind}=plan.calendar[index];
   const net=receivedOn?receivedNet:!recurring||chargeStatus==='approved'?expectedNet:null;
   const expectedFee=expectedNet===null?null:(gross-receiptCents(expectedNet))/100,actualFee=receivedNet===null?null:(gross-receiptCents(receivedNet))/100;
   return {number,dueOn,gross:gross/100,fee:receivedOn?actualFee:net===null?null:expectedFee,net,expectedNet,receivedNet,receivedOn,advance,status:receivedOn?'received':'pending',expectedFee,actualFee,...(recurring?{chargeOn,chargeStatus,approvedOn}:{}),...(divergenceReason!==undefined?{divergenceReason}:{}),...(divergenceKind!==undefined?{divergenceKind}:{})};
  }
  return {number,dueOn:plan.mode==='monthly'&&!advance?addFinanceMonths(firstDueOn,index):firstDueOn,gross:gross/100,fee:fee/100,net:(gross-fee)/100,receivedOn,status:receivedOn?'received':'pending'};
 });
}
function validateExpenseRecurrence(data){
 const recurrence=data.recurrence;
 if(recurrence!==null&&recurrence!==undefined){
  if(typeof recurrence!=='object'||Array.isArray(recurrence)||!['infinite','months'].includes(recurrence.mode)||Object.keys(recurrence).some(key=>!['mode','months'].includes(key)))fail('Escolha uma recorrência mensal válida.');
  if(recurrence.mode==='months'&&(!Number.isInteger(recurrence.months)||recurrence.months<1||recurrence.months>1200))fail('Informe uma duração entre 1 e 1200 meses.');
  if(recurrence.mode==='infinite'&&own(recurrence,'months'))fail('A recorrência infinita não tem limite de meses.');
  if(!validFinanceDay(data.date)||numeric(data.amount)===null)fail('Informe a data inicial e o valor da despesa recorrente.');
 }
 if(data.recurrenceOverrides===null||data.recurrenceOverrides===undefined)return;
 if(typeof data.recurrenceOverrides!=='object'||Array.isArray(data.recurrenceOverrides)||Object.keys(data.recurrenceOverrides).length>2172)fail('Confira as alterações mensais da despesa recorrente.');
 for(const [month,patch]of Object.entries(data.recurrenceOverrides)){
  if(!validMonthKey(month)||!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!EXPENSE_OVERRIDE_FIELDS.has(key)))fail('Confira o mês e os campos da despesa recorrente.');
  if(month===data.date?.slice(0,7))fail('Já existe uma despesa salva no mês escolhido. Edite esse mês ou escolha outro início para a recorrência.');
  for(const key of MONEY_FIELDS.expense)if(own(patch,key)&&(numeric(patch[key])===null||patch[key]<0||patch[key]>999999999999))fail('Informe um valor válido para a despesa deste mês.');
  for(const key of TEXT_FIELDS.expense)if(!blank(patch[key])&&(typeof patch[key]!=='string'||patch[key].length>(key==='notes'?12000:1000)))fail('Confira o texto de '+key+'.');
  if(own(patch,'date')&&(!validFinanceDay(patch.date)||patch.date.slice(0,7)!==month))fail('A data da despesa deve permanecer no mês da recorrência.');
 }
}
/** Blank fields remain blank; saving never manufactures an amount or date. */
export function validateFinanceData(kind,data){
 if(!KINDS.has(kind)||!data||typeof data!=='object'||Array.isArray(data))fail('Escolha um lançamento financeiro válido.');
 if(Object.keys(data).some(key=>['__proto__','prototype','constructor'].includes(key)))fail('Campo financeiro inválido.');
 for(const key of MONEY_FIELDS[kind])if(!blank(data[key])&&(numeric(data[key])===null||data[key]<0||data[key]>999999999999))fail('Confira o valor de '+key+'. Use números iguais ou maiores que zero.');
 for(const key of TEXT_FIELDS[kind])if(!blank(data[key])&&(typeof data[key]!=='string'||data[key].length>(key==='notes'?12000:1000)))fail('Confira o texto de '+key+'.');
 for(const key of DATE_FIELDS[kind])if(!blank(data[key])&&(!validFinanceDay(data[key])||data[key]<'2020-01-01'||data[key]>'2035-12-31'))fail('Informe uma data entre 01/01/2020 e 31/12/2035 em '+key+'.');
 if(kind==='revenue'){validateReceiptPlan(data);for(const key of ['cardBrand','cardAuthorization'])if(data[key]!==undefined&&data[key]!==null&&(typeof data[key]!=='string'||data[key].length>40))fail('Confira a bandeira e o código de autorização do cartão.');}
 if(kind==='expense')validateExpenseRecurrence(data);
 if(kind==='installment'){
  const plannedCard=data.plannedCard;
  if(plannedCard!=null){
   if(typeof plannedCard!=='object'||Array.isArray(plannedCard)||!['advance','monthly'].includes(plannedCard.mode)||
    ![plannedCard.percent,plannedCard.fixed].every(x=>x===null||typeof x==='number'&&Number.isFinite(x)&&x>=0)||
    plannedCard.percent>100||plannedCard.fixed>999999999999)fail('Confira a antecipação e a taxa combinadas para o cartão.');
  }
  if(data.plannedPaymentMethod!==undefined&&(typeof data.plannedPaymentMethod!=='string'||data.plannedPaymentMethod.length>240))fail('Confira a forma de pagamento combinada.');
  if(!blank(data.installments)&&(!Number.isInteger(data.installments)||data.installments<1||data.installments>1200))fail('Informe uma quantidade de parcelas entre 1 e 1200.');
  if(!blank(data.paidCount)&&(!Number.isInteger(data.paidCount)||data.paidCount<0||data.paidCount>1200))fail('Informe uma quantidade válida de parcelas pagas.');
  if(!blank(data.paidCount)&&!blank(data.installments)&&data.paidCount>data.installments)fail('A quantidade paga não pode superar o total de parcelas.');
  // I6: a entrada nunca pode superar o valor da venda, mesmo após ajuste
  // do dono (ownerAdjusted). Não há exceção registrada para este caso.
  if(!blank(data.total)&&!blank(data.downPayment)&&data.downPayment>data.total)fail('A entrada não pode superar o valor da venda.');
  if(data.installmentValueChanges!==undefined){
   if(data.schedule==='monthly')fail('A mudança de valor no meio do contrato não combina com parcelas mensais personalizadas. Use uma das duas formas.');
   if(!Array.isArray(data.installmentValueChanges)||data.installmentValueChanges.length>1200)fail('Confira as mudanças de valor da mensalidade.');
   const seen=new Set();
   for(const change of data.installmentValueChanges){
    if(!change||typeof change!=='object'||Array.isArray(change)||!Number.isInteger(change.fromNumber)||change.fromNumber<1||!blank(data.installments)&&change.fromNumber>data.installments||numeric(change.value)===null||change.value<=0||change.value>999999999999||Math.abs(receiptCents(change.value)/100-change.value)>0.00000001)fail('Confira a parcela inicial e o novo valor da mensalidade.');
    if(change.on!==undefined&&change.on!==null&&(!validFinanceDay(change.on)||change.on>financeToday()))fail('Informe a data real da mudança de valor, sem data futura.');
    for(const key of ['by','byName'])if(change[key]!==undefined&&change[key]!==null&&(typeof change[key]!=='string'||change[key].length>200))fail('Confira quem registrou a mudança de valor.');
    if(seen.has(change.fromNumber))fail('Informe uma única mudança de valor por parcela inicial.');
    seen.add(change.fromNumber);
   }
   if(!blank(data.total)&&!blank(data.downPayment)&&!blank(data.installments)){
    const changes=installmentValueChanges(data),first=changes[0].fromNumber;
    let changedSum=0;
    for(let n=first;n<=data.installments;n++){let changed=null;for(const change of changes)if(change.fromNumber<=n)changed=change.value;changedSum=addExact(changedSum,changed||0);}
    if(addExact(data.total,-data.downPayment,-changedSum)<=0)fail('O novo valor da mensalidade não cabe no valor total. Confira o total ou o valor da mudança.');
   }
  }
  if(data.termHistory!==undefined){
   if(!Array.isArray(data.termHistory)||data.termHistory.length>200)fail('Confira o histórico de alterações do parcelamento.');
   for(const entry of data.termHistory){
    if(!entry||typeof entry!=='object'||Array.isArray(entry)||typeof entry.id!=='string'||!entry.id||!validFinanceDay(entry.on||'')||typeof entry.at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(entry.at)||entry.by!==undefined&&entry.by!==null&&typeof entry.by!=='string'||typeof entry.byName!=='string'||!entry.byName||entry.byName.length>200||!Array.isArray(entry.changes)||!entry.changes.length||entry.changes.length>20)fail('Confira o histórico de alterações do parcelamento.');
    for(const change of entry.changes)if(!change||typeof change!=='object'||Array.isArray(change)||typeof change.field!=='string'||!change.field||typeof change.label!=='string'||!change.label||change.label.length>200||change.from!==null&&!['string','number'].includes(typeof change.from)||change.to!==null&&!['string','number'].includes(typeof change.to))fail('Confira o histórico de alterações do parcelamento.');
   }
  }
  if(data.collectionPlan)validateCollectionPlan(data);
  else if(data.settlementCredits!==undefined)validateServiceCredits(data);
  if(data.schedule!==undefined&&!data.collectionPlan){
   if(data.schedule!=='monthly'||!Array.isArray(data.installmentAmounts)||data.installmentAmounts.length!==data.installments||data.installmentAmounts.some(value=>numeric(value)===null||value<0)||receiptCents(sum(data.installmentAmounts.map(amount=>({amount})),'amount'))!==receiptCents(data.total-data.downPayment))fail('Confira os valores e as parcelas mensais do protocolo.');
  }
 }
 return clone(data);
}
export const normalizeFinanceData=validateFinanceData;
export function validateFinanceSettings(settings){
 if(!settings||typeof settings!=='object'||Array.isArray(settings))fail('Configuração financeira inválida.');
 if(!Number.isInteger(settings.year)||settings.year<1900||settings.year>2200)fail('Informe um ano entre 1900 e 2200.');
 for(const key of ['selectedMonth','reportMonth'])if(!blank(settings[key])&&(!Number.isInteger(settings[key])||settings[key]<1||settings[key]>12))fail('Escolha um mês válido.');
 if(settings.installmentIntervalDays!==undefined&&settings.installmentIntervalDays!==30)fail('Os parcelamentos desta planilha usam intervalos de 30 dias.');
 if(settings.weeklyWorkdays!==undefined&&(!Number.isInteger(settings.weeklyWorkdays)||settings.weeklyWorkdays<1||settings.weeklyWorkdays>7))fail('Informe de 1 a 7 dias de trabalho na semana.');
 if(settings.months!==undefined){
  if(!settings.months||typeof settings.months!=='object'||Array.isArray(settings.months))fail('Confira as metas mensais.');
  for(const [key,value]of Object.entries(settings.months)){
   if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(key)||!value||typeof value!=='object'||Array.isArray(value))fail('Confira o mês da meta.');
   if(!blank(value.goal)&&(numeric(value.goal)===null||value.goal<0||value.goal>999999999999))fail('A meta precisa ser um valor positivo ou zero.');
   if(!blank(value.workdays)&&(!Number.isInteger(value.workdays)||value.workdays<0||value.workdays>31))fail('Informe de 0 a 31 dias trabalhados.');
  }
 }
 if(settings.catalogs!==undefined){
  if(!settings.catalogs||typeof settings.catalogs!=='object'||Array.isArray(settings.catalogs))fail('Confira as listas financeiras.');
  for(const values of Object.values(settings.catalogs))if(!Array.isArray(values)||values.length>2000||values.some(value=>typeof value!=='string'||value.length>1000))fail('Confira as opções das listas financeiras.');
 }
 if(settings.paymentSettings!==undefined)normalizePaymentSettings(settings.paymentSettings);
 return clone(settings);
}
export function validateFinanceItem(kind,data){try{return {valid:true,data:validateFinanceData(kind,data),errors:[]};}catch(error){return {valid:false,errors:[error.message]};}}
function issue(item,field,message){return {itemId:item.id,kind:item.kind,field,message,source:item.source??null};}
function enrichRevenue(item,alerts,today=financeToday()){
 const d=item.data??{},computed={date:day(d.date),quoted:amount(d.quoted),sale:amount(d.sale),gross:amount(d.gross),net:amount(d.net)};
 const cancelled=item.integration?.procedureCancelled,transferred=Boolean(d.receiptForecastLedgerId);
 if(cancelled)computed.statusLabel='Cancelado';
 else if(transferred)computed.statusLabel='Saldo no parcelamento';
 else if(d.duplicateOf)computed.statusLabel='Duplicado conciliado';
 if(d.paymentReversal){Object.assign(computed,{gross:0,net:0,fee:0,hasReceiptPlan:true,receipts:[],scheduledNet:0,receivedNet:0,nextReceiptOn:null,statusLabel:'Pagamento excluído',receiptModeLabel:'Pagamento excluído com histórico preservado'});return {...item,...computed,computed};}
 computed.fee=!blank(d.feeOverride)?amount(d.feeOverride):computed.net===null?null:addExact(computed.gross??0,-computed.net);
 for(const key of ['quoted','sale','gross','net','feeOverride'])if(!blank(d[key])&&numeric(d[key])===null)alerts.push(issue(item,key,'Valor original não numérico. Confira este lançamento.'));
 if(!computed.date)alerts.push(issue(item,'date','Receita sem data válida: preservada fora dos totais por mês.'));
 if(blank(d.status))alerts.push(issue(item,'status','Receita sem status informado: confira se foi recebida, está a receber ou agendada.'));
 if(!blank(d.status)&&!['recebido','a receber','agendado','cancelado'].includes(fold(d.status)))alerts.push(issue(item,'status','Status original preservado. Confira se a receita já foi recebida.'));
 if(fold(d.status)==='recebido'&&computed.net===null)alerts.push(issue(item,'net','Receita marcada como recebida sem valor líquido informado.'));
 if(fold(d.status)==='a receber'&&computed.gross===null)alerts.push(issue(item,'gross','Receita a receber sem valor da parcela informado.'));
 if(hasReceiptPlan(d)){
  computed.hasReceiptPlan=true;
  try{computed.receipts=calculateFinanceReceipts(d,today);}catch(error){computed.receipts=[];alerts.push(issue(item,'receiptPlan',error.message));}
  computed.receiptModeLabel=infiniteAdvance(d)?'InfinitePay antecipado · líquido em 1 dia útil':{immediate:'Recebimento à vista',advance:'Crédito antecipado',monthly:'Crédito sem antecipar',recurring:'Cartão recorrente'}[d.receiptPlan?.mode]??'Plano de recebimento incompleto';
  if(cancelled||transferred){
   computed.receipts=computed.receipts.filter(receipt=>receipt.status==='received');
   for(const key of ['gross','net','fee'])computed[key]=sum(computed.receipts,key);
   computed.receiptModeLabel=cancelled?'Procedimento cancelado · créditos confirmados': 'Créditos confirmados · saldo no parcelamento';
  }
  if(d.receiptPlan.calendar){
   if(!isRecurringReceipt(d))computed.receiptModeLabel='Repasses do cartão';
   computed.net=computed.receipts.some(receipt=>receipt.net===null)?null:sum(computed.receipts,'net');
   computed.fee=computed.receipts.some(receipt=>receipt.fee===null)?null:sum(computed.receipts,'fee');
  }
  if(item.integration?.contractCancelled){
   if(isRecurringReceipt(d))computed.receipts=computed.receipts.filter(receipt=>receipt.chargeStatus==='approved');
   computed.statusLabel='Venda cancelada · repasses para conferir';
  }
  computed.nextReceiptOn=computed.receipts.filter(receipt=>receipt.status==='pending'&&receipt.dueOn).map(receipt=>receipt.dueOn).sort()[0]??null;
  computed.scheduledNet=sum(computed.receipts.filter(receipt=>receipt.status==='pending'),'net');
  computed.receivedNet=sum(computed.receipts.filter(receipt=>receipt.status==='received'),'net');
 }
 return {...item,...computed,computed};
}
function enrichExpense(item,alerts){
 const d=item.data??{},computed={date:day(d.date),amount:amount(d.amount)};
 if(item.expenseProgress&&!item.expensePayment)computed.statusLabel='Saldo a pagar';
 if(computed.amount===null)alerts.push(issue(item,'amount','Despesa sem valor numérico informado. O lançamento foi preservado.'));
 if(!computed.date)alerts.push(issue(item,'date','Despesa sem data válida: preservada fora dos totais por mês.'));
 if(blank(d.status))alerts.push(issue(item,'status','Despesa sem status informado: confira se já foi paga.'));
 if(!blank(d.status)&&!['pago','a pagar'].includes(fold(d.status)))alerts.push(issue(item,'status','Status original preservado. Confira se a despesa já foi paga.'));
 return {...item,...computed,computed};
}
/** Read a scheduled or explicitly saved month without persisting synthetic rows. */
export function financeExpenseOccurrence(item,month){
 const d=item?.data??{},recurrence=d.recurrence;
 if(item?.kind!=='expense'||!validMonthKey(month))return null;
 const hasStart=validFinanceDay(d.date),offset=hasStart?(Number(month.slice(0,4))-Number(d.date.slice(0,4)))*12+Number(month.slice(5,7))-Number(d.date.slice(5,7)):null;
 const scheduled=offset!==null&&offset>=1&&(recurrence?.mode==='infinite'||recurrence?.mode==='months'&&Number.isInteger(recurrence.months)&&offset<recurrence.months);
 const {recurrenceOverrides,...base}=d,saved=recurrenceOverrides&&own(recurrenceOverrides,month),patch=saved?recurrenceOverrides[month]:{};
 if(!scheduled&&!saved)return null;
 return {...item,id:`${item.id}:${month}`,rootId:item.id,occurrenceMonth:month,recurrenceIndex:scheduled?offset+1:null,isRecurringOccurrence:true,recurrenceDetached:!scheduled,data:{...base,date:hasStart?addFinanceMonths(d.date,offset):null,status:'A pagar',...patch}};
}

export function recordExpensePayment(root,{occurrenceMonth,amount:requested,paidOn,dueOn,paymentMethod='',paymentId},today=financeToday()){
 const occurrence=occurrenceMonth?financeExpenseOccurrence(root,occurrenceMonth):root;
 if(!occurrence||root.archived||root.kind!=='expense'||fold(occurrence.data?.status)!=='a pagar')
  fail('Escolha uma despesa em aberto para registrar o pagamento.');
 if(!validFinanceDay(paidOn)||paidOn>today||paidOn<'2020-01-01')fail('Informe a data em que o pagamento foi realizado, até hoje.');
 if(typeof paymentMethod!=='string'||paymentMethod.length>1000)fail('Confira a forma de pagamento.');
 if(numeric(requested)===null||requested<=0||receiptCents(requested)/100!==requested)
  fail('Informe um valor pago maior que zero, com até duas casas decimais.');
 const key=occurrenceMonth||'base',settlements=root.data.expenseSettlements||{},previous=settlements[key];
 const total=previous?.total??numeric(occurrence.data.amount),payments=previous?.payments||[];
 const balance=total===null?null:addExact(total,-sum(payments,'amount'));
 if(balance===null||balance<=0||requested>receiptCents(balance)/100)fail('O pagamento deve caber no saldo em aberto da despesa.');
 // A quitação encerra também uma eventual fração de centavo da importação.
 const paid=receiptCents(balance)===receiptCents(requested)?balance:requested;
 const remaining=addExact(balance,-paid);
 if(remaining>0&&(!validFinanceDay(dueOn)||dueOn<paidOn||dueOn>'2200-12-31'))
  fail('Informe a nova data para pagar o saldo, a partir da data do pagamento.');
 if(payments.length>=1200)fail('Este lançamento atingiu o limite de pagamentos registrados.');
 const settlement={total,originalOn:previous?.originalOn??occurrence.data.date??null,
  dueOn:remaining>0?dueOn:null,payments:[...payments,{id:paymentId,amount:paid,paidOn,paymentMethod:paymentMethod.trim()}]};
 const data={...root.data,expenseSettlements:{...settlements,[key]:settlement}};
 if(occurrenceMonth){
  // Freeze this occurrence when the template is edited or its series ends.
  const original=Object.fromEntries([...EXPENSE_OVERRIDE_FIELDS].filter(field=>occurrence.data[field]!==undefined)
   .map(field=>[field,occurrence.data[field]]));
  data.recurrenceOverrides={...data.recurrenceOverrides,[occurrenceMonth]:original};
 }
 return validateFinanceData('expense',data);
}

function expensePaymentRows(row){
 const rootId=row.rootId||row.id,key=row.isRecurringOccurrence?row.occurrenceMonth:'base';
 const {expenseSettlements,...data}=row.data??{},settlement=expenseSettlements?.[key];
 if(!settlement)return expenseSettlements?[{...row,data}]:[row];
 const {total,payments,dueOn,originalOn}=settlement,paid=sum(payments,'amount'),balance=addExact(total,-paid);
 const progress={total,paid,balance,dueOn,originalOn};
 const rows=payments.map(payment=>({...row,id:`${row.id}:paid:${payment.id}`,rootId,
  expensePayment:true,expenseProgress:progress,data:{...data,date:payment.paidOn,
   amount:payment.amount,status:'Pago',paymentMethod:payment.paymentMethod}}));
 if(balance>0)rows.push({...row,rootId,expenseProgress:progress,data:{...data,date:dueOn,amount:balance,status:'A pagar'}});
 return rows;
}

function expandFinanceExpenses(items,year){
 return items.flatMap(item=>{
  const recurrence=item.data?.recurrence;
  if(!recurrence&&!Object.keys(item.data?.recurrenceOverrides??{}).length)return expensePaymentRows(item);
  const rows=[{...item,rootId:item.id,occurrenceMonth:day(item.data?.date)?.slice(0,7)??null,recurrenceIndex:recurrence?1:null,isRecurringOccurrence:false,recurrenceDetached:false}];
  const months=new Set(Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`));
  for(const [month,settlement] of Object.entries(item.data.expenseSettlements||{})){
   if(settlement.dueOn?.startsWith(year+'-')||settlement.payments.some(payment=>payment.paidOn.startsWith(year+'-')))months.add(month);
  }
  for(const month of months){
   const occurrence=financeExpenseOccurrence(item,month);
   if(occurrence)rows.push(occurrence);
  }
  return rows.flatMap(expensePaymentRows);
 });
}
const activeCollectionPayments=payments=>payments.filter(payment=>!payment.reversedOn);
const collectedAmount=(plan,end)=>addExact(plan.baselineReceived,...activeCollectionPayments(plan.payments.slice(0,end)).map(payment=>payment.amount));
const outstanding=(total,received)=>Math.max(0,addExact(total,-received));
function ensurePaymentAllocations(plan){
 const used=new Map(plan.entries.map(entry=>[entry.id,0]));
 for(const payment of plan.payments.slice(plan.allocationStart)){
  if(!payment.allocations){let left=payment.amount;payment.allocations=[];for(const entry of plan.entries){const value=Math.min(left,Math.max(0,addExact(entry.amount,-used.get(entry.id))));if(value>0){payment.allocations.push({entryId:entry.id,amount:value});left=addExact(left,-value);}if(left<=0.00000001)break;}if(left>0.00000001)fail('Confira a distribuição dos pagamentos no calendário.');}
  if(!payment.reversedOn)for(const allocation of payment.allocations)if(used.has(allocation.entryId))used.set(allocation.entryId,addExact(used.get(allocation.entryId),allocation.amount));
 }
 return used;
}
function validateCollectionPlan(data){
 const plan=data.collectionPlan,open=plan?.mode==='open',cancelled=plan?.mode==='cancelled',isAmount=v=>numeric(v)!==null&&v>=0&&v<=999999999999;
 if(!plan||plan.version!==1||!isAmount(plan.baselineReceived)||!Number.isInteger(plan.paidCountAtPlanStart)||plan.paidCountAtPlanStart<0||!Array.isArray(plan.payments)||plan.payments.length>2000||!Array.isArray(plan.entries)||plan.entries.length>1200||!Number.isInteger(plan.allocationStart)||plan.allocationStart<0||plan.allocationStart>plan.payments.length)fail('Confira o histórico e o calendário deste parcelamento: o plano está incompleto ou inválido.');
 if(plan.mode!==undefined&&!open&&!cancelled||open&&(plan.entries.length>0||plan.entitlementPaidAtConversion!==undefined&&(!Number.isInteger(plan.entitlementPaidAtConversion)||plan.entitlementPaidAtConversion<0)))fail('Confira o controle de saldo livre: o plano aberto não pode ter calendário nem contagem de direito na conversão.');
 const ids=new Set();for(const payment of plan.payments){
  const barter=payment?.kind==='barter',historical=barter&&payment.historical===true&&payment.paidOn===null;
  if(!payment||typeof payment.id!=='string'||(barter?payment.receiptId!==null:typeof payment.receiptId!=='string')||!isAmount(payment.amount)||payment.amount<=0||!historical&&!validFinanceDay(payment.paidOn))fail('Confira os pagamentos registrados deste parcelamento: há pagamento sem identificador, recibo, valor ou data válidos.');
  if(ids.has(payment.id))fail('Confira os pagamentos registrados deste parcelamento: há dois pagamentos com o mesmo identificador.');
  ids.add(payment.id);
 }
 for(const entry of plan.entries)if(!entry||typeof entry.id!=='string'||!validFinanceDay(entry.dueOn)||!isAmount(entry.amount))fail('Confira os vencimentos deste parcelamento: há parcela sem identificador, data ou valor válidos.');
 const receivedBeforePlan=collectedAmount(plan,plan.allocationStart),planned=addExact(...plan.entries.map(entry=>entry.amount));
 const adjusted=plan.ownerAdjusted===true;
 if(adjusted&&(!Number.isInteger(plan.entitlementPaymentStart)||plan.entitlementPaymentStart<0||plan.entitlementPaymentStart>plan.allocationStart))fail('Confira o início da contagem das parcelas ajustadas pelo dono.');
 const scheduled=adjusted?outstanding(data.total,receivedBeforePlan):addExact(data.total,-receivedBeforePlan);
 if(!open&&!cancelled&&Math.abs(addExact(planned,-scheduled))>0.00000001)fail('O calendário deve somar exatamente o saldo em aberto: o total menos o que já foi recebido.');
 if(!open&&!cancelled&&plan.paidCountAtPlanStart+plan.entries.length!==data.installments)fail('A quantidade de parcelas pagas mais as parcelas do calendário deve ser igual ao total de parcelas.');
 if(!adjusted&&collectedAmount(plan)>data.total+0.00000001)fail('Os pagamentos registrados superam o valor total da venda. Confira o histórico.');
 const entitlementBase=adjusted?collectedAmount(plan,plan.entitlementPaymentStart):plan.baselineReceived;
 const entitlementTotal=adjusted?outstanding(data.total,entitlementBase):addExact(data.total,-entitlementBase);
 if(!Array.isArray(plan.entitlementAmounts)||plan.entitlementAmounts.some(value=>!isAmount(value))||!Number.isInteger(plan.entitlementPaidBaseline)||plan.entitlementPaidBaseline<0||!cancelled&&Math.abs(addExact(...plan.entitlementAmounts,-entitlementTotal))>0.00000001)fail('Confira os valores que liberam os atendimentos do clube: a soma deve ser igual ao saldo que libera os atendimentos.');
 if(plan.entitlementPaidCount!==collectionEntitlements(plan))fail('Confira a contagem de atendimentos liberados do clube: ela não corresponde aos pagamentos registrados.');
 validateServiceCredits(data);
 return plan;
}
function collectionEntitlements(plan){if(plan.mode==='cancelled')return plan.entitlementPaidAtConversion??plan.entitlementPaidBaseline;if(plan.mode==='open')return plan.entitlementPaidAtConversion??plan.entitlementPaidBaseline;let paid=addExact(...activeCollectionPayments(plan.payments.slice(plan.entitlementPaymentStart||0)).map(payment=>payment.amount)),completed=plan.entitlementPaidBaseline;for(const [index,amount]of plan.entitlementAmounts.entries()){if(paid+0.00000001<amount)break;if(plan.ownerAdjusted&&amount===0)continue;paid=addExact(paid,-amount);completed+=plan.entitlementCredits?.[index]??1;}return completed;}
function collectionProgress(data,today){
 const plan=validateCollectionPlan(data),totalReceived=collectedAmount(plan),balance=plan.mode==='cancelled'?0:outstanding(data.total,totalReceived),credit=contractSettlementBreakdown(data);
 if(plan.mode==='cancelled')return {...credit,clubCancelled:true,cancelledOn:data.clubCancellation?.on||null,totalReceived,balance:0,paidCount:plan.paidCountAtPlanStart,entitlementPaidCount:plan.entitlementPaidCount,installments:data.installments,installmentValue:null,nextNumber:null,nextLabel:'Clube cancelado',nextDueOn:null,nextAmount:null,remainingSchedule:[],paymentHistory:clone(plan.payments),status:'cancelled',statusLabel:'Clube cancelado',daysUntilDue:null};
 if(plan.mode==='open'){
  const dueOn=day(data.firstDueOn),pending=balance>0.00000001,daysUntilDue=dueOn&&validFinanceDay(today)?daysBetween(today,dueOn):null;
  const status=!pending?'paid':daysUntilDue===null?'current':daysUntilDue<0?'overdue':daysUntilDue<=7?'due_soon':'current';
  const statusLabel=!pending?'Quitado':daysUntilDue===null?'Em aberto · sem vencimento':{overdue:'Atrasada',due_soon:'Vence em breve',current:'Em dia'}[status];
  return {...credit,openBalance:true,totalReceived,balance,paidCount:plan.paidCountAtPlanStart,entitlementPaidCount:plan.entitlementPaidCount,installments:null,installmentValue:null,nextNumber:null,nextLabel:pending?'Saldo livre':'Quitado',nextDueOn:pending?dueOn:null,nextAmount:pending?balance:null,remainingSchedule:pending?[{id:'open',number:null,dueOn,amount:balance,remaining:balance}]:[],paymentHistory:clone(plan.payments),status,statusLabel,daysUntilDue};
 }
 const used=ensurePaymentAllocations(clone(plan));let completed=0;
 const schedule=plan.entries.map((entry,index)=>{const paid=Math.min(entry.amount,used.get(entry.id)||0),remaining=addExact(entry.amount,-paid);if(remaining<=0.00000001&&(!plan.ownerAdjusted||entry.amount>0))completed++;return {...entry,number:entry.number??plan.paidCountAtPlanStart+index+1,paidAmount:paid,remaining};}),next=schedule.find(entry=>entry.remaining>0.00000001),paidCount=plan.paidCountAtPlanStart+completed,daysUntilDue=next&&validFinanceDay(today)?daysBetween(today,next.dueOn):null,status=balance<=0.00000001?'paid':daysUntilDue===null?'incomplete':daysUntilDue<0?'overdue':daysUntilDue<=7?'due_soon':'current';
 return {...credit,totalReceived,balance,paidCount,entitlementPaidCount:plan.entitlementPaidCount,installments:data.installments,installmentValue:plan.entries[0]?.amount??0,nextNumber:next?.number??null,nextLabel:next?`${next.number}ª de ${data.installments}`:'Quitado',nextDueOn:next?.dueOn??null,nextAmount:next?.remaining??null,nextOriginalAmount:next?.amount??null,partialAmount:next?.paidAmount??0,remainingSchedule:schedule.filter(entry=>entry.remaining>0.00000001),paymentHistory:clone(plan.payments),status,statusLabel:{paid:'Quitado',overdue:'Atrasada',due_soon:'Vence em breve',current:'Em dia',incomplete:'Dados incompletos'}[status],daysUntilDue};
}
function initialCollectionPlan(data,today,allowMissingDue=false){
 const progress=calculateFinanceInstallment(data,today);if(progress.balance===null||progress.totalReceived===null||!progress.firstDueOn&&!allowMissingDue)fail('Complete os valores e os vencimentos antes de registrar um pagamento.');
 const entries=[],monthly=data.schedule==='monthly'&&Array.isArray(data.installmentAmounts),offset=Number(data.installmentNumberOffset||0);let left=progress.balance;
 for(let index=data.paidCount;index<data.installments&&left>0;index++){const last=index===data.installments-1,value=last?left:Math.min(left,monthly?data.installmentAmounts[index]:installmentValueAt(data,index+1)??progress.installmentValue),dueOn=monthly?addFinanceMonths(day(data.scheduleAnchorOn)||day(data.firstDueOn)||today,index+(data.scheduleAnchorOn?offset:0)):addFinanceDays(day(data.firstDueOn)||today,index*30);entries.push({id:'original:'+index,number:index+1,dueOn,amount:value});left=addExact(left,-value);}
 return {version:1,baselineReceived:progress.totalReceived,paidCountAtPlanStart:Number(data.paidCount||0),allocationStart:0,payments:[],entries,entitlementAmounts:entries.map(entry=>entry.amount),entitlementPaidBaseline:Number(data.paidCount||0),entitlementPaidCount:Number(data.paidCount||0),originalTerms:{installments:data.installments,paidCount:data.paidCount,downPayment:data.downPayment,firstDueOn:data.firstDueOn,installmentValue:progress.installmentValue,installmentNumberOffset:data.installmentNumberOffset||0}};
}
/** A partial amount reduces debt immediately; only fully covered slices count as paid. */
export function recordFinancePayment(value,input={},today=financeToday()){
 const data=clone(value),progress=calculateFinanceInstallment(data,today),amount=input.amount;
 if(numeric(amount)===null||amount<=0||!Number.isSafeInteger(receiptCents(amount))||Math.abs(receiptCents(amount)/100-amount)>0.00000001||progress.balance===null||amount>progress.balance+0.00000001)fail('Informe o valor realmente pago, maior que zero e dentro do saldo em aberto.');
 if(!validFinanceDay(input.paidOn)||input.paidOn>today)fail('Informe a data real do pagamento, sem data futura.');
 const barter=input.kind==='barter';
 if(typeof input.paymentId!=='string'||(barter?input.receiptId!==null||typeof input.creditId!=='string':typeof input.receiptId!=='string'))fail('Reabra o pagamento para registrá-lo com segurança.');
 data.collectionPlan=data.collectionPlan||initialCollectionPlan(data,today);
 if(data.collectionPlan.payments.some(payment=>payment.id===input.paymentId))fail('Este pagamento já está no histórico. Atualize o parcelamento.');
 data.collectionPlan.payments.push({id:input.paymentId,receiptId:input.receiptId,amount,paidOn:input.paidOn,...(barter?{kind:'barter',creditId:input.creditId}:input.method?{kind:'cash',method:input.method}:{})});
 if(data.collectionPlan.mode!=='open')ensurePaymentAllocations(data.collectionPlan);
 data.collectionPlan.entitlementPaidCount=collectionEntitlements(data.collectionPlan);
 const current=collectionProgress(data,today);data.paidCount=current.paidCount;
 if(input.replan)return replanFinanceInstallment(data,input.replan,today);
 return validateFinanceData('installment',data);
}
/** Retire the fixed calendar and carry over all paid history and the same debt. */
export function openFinanceInstallment(value,{dueOn=null}={},today=financeToday()){
 const data=clone(value),progress=calculateFinanceInstallment(data,today);
 if(progress.balance===null||progress.balance<=0)fail('Escolha um saldo conhecido e em aberto.');
 if(dueOn!==null&&(!validFinanceDay(dueOn)||data.saleDate&&dueOn<data.saleDate))fail('Informe o vencimento acordado ou deixe sem data.');
 if(!data.collectionPlan){
  data.collectionPlan=data.firstDueOn?initialCollectionPlan(data,today):{version:1,baselineReceived:progress.totalReceived,paidCountAtPlanStart:progress.paidCount,allocationStart:0,payments:[],entries:[],entitlementAmounts:[progress.balance],entitlementPaidBaseline:progress.paidCount,entitlementPaidCount:progress.paidCount,originalTerms:{installments:data.installments,paidCount:data.paidCount,downPayment:data.downPayment,firstDueOn:null,installmentValue:progress.installmentValue,installmentNumberOffset:data.installmentNumberOffset||0}};
 }
 const plan=data.collectionPlan;
 if(plan.mode!=='open'){
  if(plan.entries.length)plan.closedSchedules=[...(plan.closedSchedules||[]),{allocationStart:plan.allocationStart,allocationEnd:plan.payments.length,entries:clone(plan.entries)}];
  Object.assign(plan,{mode:'open',entitlementPaidAtConversion:plan.entitlementPaidCount,allocationStart:plan.payments.length,paidCountAtPlanStart:progress.paidCount,entries:[]});
 }
 data.firstDueOn=dueOn;
 data.installments=null;
 return validateFinanceData('installment',data);
}
/** Cancelar clube (30/12/2026): encerra o clube e cancela só as
 * parcelas futuras. Pagamentos, devoluções e histórico ficam como estão;
 * o calendário futuro sai da cobrança e fica guardado no histórico. */
export function cancelFinanceClubInstallment(value,input={},today=financeToday()){
 const reason=typeof input.reason==='string'?input.reason.trim():'';
 if(!reason||reason.length>1000)fail('Informe o motivo do cancelamento do clube.');
 if(value.collectionPlan?.mode==='cancelled'||value.clubCancellation)fail('Este clube já foi cancelado.',409);
 const data=clone(value),progress=calculateFinanceInstallment(data,today);
 if(progress.balance===null||progress.totalReceived===null)fail('Confira os valores do clube antes de cancelar.');
 if(!data.collectionPlan)data.collectionPlan=data.firstDueOn?initialCollectionPlan(data,today):{version:1,baselineReceived:progress.totalReceived,paidCountAtPlanStart:progress.paidCount||0,allocationStart:0,payments:[],entries:[],entitlementAmounts:[progress.balance],entitlementPaidBaseline:progress.paidCount||0,entitlementPaidCount:progress.paidCount||0,originalTerms:{installments:data.installments,paidCount:data.paidCount,downPayment:data.downPayment,firstDueOn:null,installmentValue:progress.installmentValue,installmentNumberOffset:data.installmentNumberOffset||0}};
 const plan=data.collectionPlan,current=collectionProgress(data,today),future=(current.remainingSchedule||[]).map(entry=>({id:entry.id,number:entry.number??null,dueOn:entry.dueOn||null,amount:entry.remaining??entry.amount}));
 if(plan.entries?.length)plan.closedSchedules=[...(plan.closedSchedules||[]),{allocationStart:plan.allocationStart,allocationEnd:plan.payments.length,entries:clone(plan.entries),cancelledOn:today,cancelReason:reason}];
 Object.assign(plan,{mode:'cancelled',entitlementPaidAtConversion:plan.entitlementPaidCount,allocationStart:plan.payments.length,paidCountAtPlanStart:current.paidCount,entries:[]});
 data.paidCount=current.paidCount;
 data.status='Cancelado';
 data.clubCancellation={on:today,reason,originalTotal:data.total,originalBalance:progress.balance,cancelledInstallments:future,refundedTotal:addExact(...(data.refunds||[]).map(row=>Number(row.amount||0)))};
 return validateFinanceData('installment',data);
}
/** Change only the unpaid calendar; the historical baseline and receipts remain immutable. */
export function replanFinanceInstallment(value,input={},today=financeToday()){
 if(value.collectionPlan?.mode==='open')fail('Ajuste o vencimento na opção Saldo livre.');
 const data=clone(value);data.collectionPlan=data.collectionPlan||initialCollectionPlan(data,today);const current=collectionProgress(data,today),count=input.installments;
 if(current.balance<=0)fail('Este parcelamento já está quitado.');
 if(!Number.isInteger(count)||count<1||count+current.paidCount>1200||count>receiptCents(current.balance)||!validFinanceDay(input.firstDueOn)||!['monthly','days30'].includes(input.schedule))fail('Informe as parcelas restantes e o primeiro vencimento do novo calendário, sem parcelas de valor zero.');
 const cents=receiptCents(current.balance),replanCount=(data.collectionPlan.replanCount||0)+1,part=index=>Math.floor(cents/count)+(index<cents%count?1:0),entries=Array.from({length:count},(_,index)=>({id:'plan:'+data.collectionPlan.payments.length+':'+replanCount+':'+index,dueOn:input.schedule==='monthly'?addFinanceMonths(input.firstDueOn,index):addFinanceDays(input.firstDueOn,index*30),amount:index===count-1?addExact(current.balance,-Array.from({length:index},(_,n)=>part(n)/100).reduce((sum,value)=>addExact(sum,value),0)):part(index)/100}));
 data.collectionPlan.closedSchedules=[...(data.collectionPlan.closedSchedules||[]),{allocationStart:data.collectionPlan.allocationStart,allocationEnd:data.collectionPlan.payments.length,entries:clone(data.collectionPlan.entries)}];
 Object.assign(data.collectionPlan,{replanCount,allocationStart:data.collectionPlan.payments.length,paidCountAtPlanStart:current.paidCount,entries});Object.assign(data,{installments:current.paidCount+count,paidCount:current.paidCount,firstDueOn:input.firstDueOn});if(typeof input.paymentMethod==='string'&&input.paymentMethod.trim()&&input.paymentMethod.trim().length<=100)data.paymentMethod=input.paymentMethod.trim();
 return validateFinanceData('installment',data);
}

export const INSTALLMENT_TERMS=['total','downPayment','installments','paidCount','firstDueOn','installmentValueOverride','installmentValueChanges'];

/** Amend the current terms without creating receipts or rewriting booked payments. */
export function adjustFinanceInstallment(value,terms,today=financeToday(),{priceOnly=false}={}){
 const data={...clone(value),...Object.fromEntries(INSTALLMENT_TERMS.map(key=>[key,terms[key]]))};
 const progress=calculateFinanceInstallment(value,today);
 const open=value.collectionPlan?.mode==='open';
 if(!Number.isFinite(data.total)||!Number.isFinite(data.downPayment)||!Number.isInteger(data.paidCount)
   ||!open&&(!Number.isInteger(data.installments)||data.installments<1||data.paidCount>data.installments||!validFinanceDay(data.firstDueOn)))
  fail('Confira o valor, a quantidade paga e o primeiro vencimento.');
 const oldPlan=value.collectionPlan;
 const plan=oldPlan?clone(oldPlan):progress.totalReceived===null?{
  version:1,baselineReceived:0,payments:[],entries:[],allocationStart:0
 }:initialCollectionPlan(value,today,true);
 if(!plan.ownerAdjusted&&progress.totalReceived!==null)ensureHistoricalPayments(value,plan);
 const countChange=priceOnly?0:data.paidCount-(progress.paidCount??0);
 const entryChange=data.downPayment-(value.downPayment??0);
 const nominal=data.installmentValueOverride??(progress.installmentValue||plan.originalTerms?.installmentValue||
  (open?0:Math.max(0,data.total-data.downPayment)/data.installments));
 const paidBefore=collectedAmount(plan)-plan.baselineReceived;
 const priorBaseline=plan.baselineReceived;
 // Mudança de valor no meio do contrato: o histórico é reconstruído a
 // partir do valor real de cada parcela já paga. A base passa a ser a
 // entrada + a soma dos valores das parcelas pagas, menos os pagamentos
 // individuais já registrados para elas. Pagamento parcial da próxima
 // parcela continua como dinheiro recebido além das parcelas pagas.
 const valueChanges=installmentValueChanges(data);
 let baseline;
 if(!open&&valueChanges.length){
  const paidValues=Array.from({length:data.paidCount},(_,index)=>installmentValueAt(data,index+1)).reduce((sum,amount)=>addExact(sum,amount||0),0);
  const individualPaid=activeCollectionPayments(plan.payments).reduce((sum,payment)=>addExact(sum,payment.amount),0);
  // A sobra para a próxima parcela é recalculada contra os NOVOS valores
  // de cada parcela, nunca a partir das alocações antigas: elas foram
  // feitas com os valores antigos e podem apontar dinheiro para uma
  // parcela que o pagamento já cobre integralmente pelo valor novo
  // (ex.: Pix de R$ 155 alocado como 145 na 11ª + 10 na 12ª, quando a
  // 11ª passou a valer 155 e o Pix a cobre sozinha — nada sobra para
  // a 12ª). Só sobra o que o total já recebido supera o valor novo
  // das parcelas pagas.
  // Reabrir parcela paga (ex.: quitado 12 -> 11) não é sobra: o valor
  // das parcelas reabertas sai do recebido e volta a ser saldo. Sem
  // isso o excesso sobre as 11 pagas era mantido como parcial da 12ª
  // e o parcelamento continuava quitado com saldo zero. Sobra real
  // além das reabertas (pagamento maior) continua parcial da próxima.
  const reopenedValues=countChange<0?Array.from({length:-countChange},(_,index)=>installmentValueAt(data,data.paidCount+index+1)).reduce((sum,amount)=>addExact(sum,amount||0),0):0;
  const partialTowardNext=Math.max(0,addExact(collectedAmount(plan),-data.downPayment,-paidValues,-reopenedValues));
  baseline=addExact(data.downPayment,paidValues,-individualPaid,partialTowardNext);
 }else{
  // M5: baseline em centavos inteiros, para o histórico reconstruído não
  // carregar fração de centavo (ex.: R$ 166,666666666667).
  baseline=outstanding((receiptCents(priorBaseline)+receiptCents(entryChange)+countChange*receiptCents(nominal))/100,0);
 }
 plan.baselineReceived=baseline;
 if(!open&&data.paidCount===data.installments&&outstanding(data.total,baseline+paidBefore)>0){
  if(priceOnly)data.paidCount--;
  else plan.baselineReceived=outstanding(data.total,paidBefore);
 }
 if(plan.baselineReceived!==priorBaseline||!plan.historicalPayments){
  const historicalDown=Math.min(data.downPayment,plan.baselineReceived);
  const historicalCount=plan.baselineReceived>historicalDown?Math.max(1,data.paidCount):0;
  plan.historicalPayments=[];
  if(historicalDown>0)plan.historicalPayments.push({id:'legacy:down-payment',kind:'down-payment',number:0,amount:historicalDown,paidOn:null,receiptId:value.initialReceiptId||null,historical:true});
  const remaining=addExact(plan.baselineReceived,-historicalDown);
  const remainingCents=receiptCents(remaining);
  let coveredCents=0,covered=0;
  for(let index=0;index<historicalCount;index++){
   const number=index+1;
   let amount;
   if(valueChanges.length){
    // O baseline pode ser menor que a soma das parcelas pagas quando
    // parte delas veio de pagamento individual (ex.: reabrir a 12ª
    // mantendo os pagamentos registrados). Cada parcela histórica é
    // limitada ao que falta do baseline, para o histórico somar o
    // baseline em vez de passar dele e jogar o excesso negativo na
    // última parcela.
    amount=index===historicalCount-1?addExact(remaining,-covered):Math.min(installmentValueAt(data,number)??0,Math.max(0,addExact(remaining,-covered)));
    covered=addExact(covered,amount);
   }else{
    const amountCents=index===historicalCount-1?remainingCents-coveredCents:Math.floor(remainingCents/historicalCount)+(index<remainingCents%historicalCount?1:0);
    coveredCents+=amountCents;
    amount=amountCents/100;
   }
   if(amount>0)plan.historicalPayments.push({id:'legacy:installment:'+number,kind:'installment',number,amount,paidOn:null,receiptId:null,historical:true});
  }
 }
 if(plan.entries.length)plan.closedSchedules=[...(plan.closedSchedules||[]),{
  allocationStart:plan.allocationStart,allocationEnd:plan.payments.length,entries:plan.entries
 }];
 const remaining=outstanding(data.total,collectedAmount(plan)),count=open?0:data.installments-data.paidCount;
 // Reabrir parcela de parcelamento quitado: não há próximo vencimento
 // no progresso, e cair no firstDueOn jogaria a parcela reaberta para
 // o mês da primeira (jan em vez de dez). O vencimento dela é o do
 // calendário mensal do contrato: firstDueOn + parcelas pagas meses
 // (16/01 + 11 meses = 16/12 para a 12ª), ancorado no firstDueOn.
 const reopenedSettled=!open&&count>0&&countChange<0&&!progress.nextDueOn&&data.firstDueOn===value.firstDueOn;
 const monthly=value.schedule==='monthly'||reopenedSettled;
 const first=open?null:reopenedSettled?addFinanceMonths(data.firstDueOn,data.paidCount+Number(value.installmentNumberOffset||0)):oldPlan?(data.firstDueOn===value.firstDueOn?progress.nextDueOn||data.firstDueOn:data.firstDueOn):monthly
  ?addFinanceMonths(data.firstDueOn,data.paidCount+Number(value.installmentNumberOffset||0))
  :addFinanceDays(data.firstDueOn,data.paidCount*30);
 const cents=receiptCents(remaining),override=data.installmentValueOverride;
 let left=remaining;
 plan.entries=Array.from({length:count},(_,index)=>{
  const regular=valueChanges.length?installmentValueAt(data,data.paidCount+index+1):override??(Math.floor(cents/count)+(index<cents%count?1:0))/100;
  const amount=index===count-1?left:Math.min(left,regular);
  left=outstanding(left,amount);
  return {id:'adjusted:'+plan.payments.length+':'+(plan.closedSchedules?.length||0)+':'+index,number:data.paidCount+index+1,
   dueOn:reopenedSettled?addFinanceMonths(data.firstDueOn,data.paidCount+Number(value.installmentNumberOffset||0)+index):monthly?addFinanceMonths(first,index):addFinanceDays(first,index*30),amount};
 });
 Object.assign(plan,{
  ownerAdjusted:true,allocationStart:plan.payments.length,paidCountAtPlanStart:data.paidCount,
  entitlementPaymentStart:plan.payments.length,entitlementPaidBaseline:data.paidCount,
  entitlementPaidCount:data.paidCount,entitlementAmounts:open?[remaining]:plan.entries.map(entry=>entry.amount)
 });
 delete plan.entitlementCredits;
 if(open)plan.entitlementPaidAtConversion=data.paidCount;
 data.collectionPlan=plan;
 return validateFinanceData('installment',data);
}

/** Resize outstanding principal while preserving payment allocations and due dates. */
export function correctFinanceInstallmentTotal(value,total,today=financeToday()){
 const data=clone(value);
 const progress=calculateFinanceInstallment(data,today);
 if(progress.balance===null||progress.totalReceived===null)fail('Escolha um parcelamento com valores conferidos.');
 if(!Number.isFinite(total)||total<0||total>999999999999||Math.abs(receiptCents(total)/100-total)>0.00000001)fail('Informe o novo valor com até duas casas decimais.');
 if(installmentValueChanges(data).length&&installmentScheduleTotal(data)!==null&&receiptCents(installmentScheduleTotal(data))!==receiptCents(total))fail('Este parcelamento tem mudança de valor no meio do contrato. Ajuste o valor da mensalidade para corrigir o total.');
 const remaining=receiptCents(total)-receiptCents(progress.totalReceived);
 if(value.collectionPlan?.ownerAdjusted||progress.balance<=0||remaining<0)
  return adjustFinanceInstallment(value,{...value,total},today,{priceOnly:true});
 const plan=data.collectionPlan||initialCollectionPlan(data,today);
 function resize(amounts,paid){
  const pending=amounts.filter((amount,index)=>receiptCents(amount)>paid[index]).length;
  if(remaining>0&&(pending===0||remaining<pending))fail('Confira o valor restante para as parcelas previstas.');
  const portion=pending?Math.floor(remaining/pending):0;
  let extra=pending?remaining%pending:0;
  return amounts.map((amount,index)=>{
   if(receiptCents(amount)<=paid[index])return amount;
   const cent=extra>0?1:0;
   extra-=cent;
   return (paid[index]+portion+cent)/100;
  });
 }
 if(plan.mode!=='open'){
  const used=ensurePaymentAllocations(plan);
  const amounts=plan.entries.map(entry=>entry.amount);
  const adjusted=resize(amounts,plan.entries.map(entry=>Math.min(receiptCents(entry.amount),receiptCents(used.get(entry.id)||0))));
  plan.entries=plan.entries.map((entry,index)=>({...entry,amount:adjusted[index]}));
 }
 let paid=receiptCents(addExact(progress.totalReceived,-plan.baselineReceived));
 const entitlementPaid=plan.entitlementAmounts.map(amount=>{
  const allocated=Math.min(receiptCents(amount),paid);paid-=allocated;return allocated;
 });
 plan.entitlementAmounts=resize(plan.entitlementAmounts,entitlementPaid);
 plan.entitlementPaidCount=collectionEntitlements(plan);
 Object.assign(data,{total,collectionPlan:plan});
 data.paidCount=collectionProgress(data,today).paidCount;
 return validateFinanceData('installment',data);
}
function ensureHistoricalPayments(data,plan){
 if(plan.historicalPayments)return;
 const original=plan.originalTerms||{},count=original.paidCount??plan.entitlementPaidBaseline,down=original.downPayment??data.downPayment??0,rows=[];let covered=0;
 if(down>0)rows.push({id:'legacy:down-payment',kind:'down-payment',number:0,amount:down,paidOn:null,receiptId:data.initialReceiptId||null,historical:true});
 // M5: parcelas históricas em centavos inteiros, com o residual na última
 // (mesma técnica do replanejamento); o nominal antigo podia ter fração.
 const remainingCents=receiptCents(addExact(plan.baselineReceived,-down));
 for(let number=1;number<=count;number++){const amount=number===count?addExact(plan.baselineReceived,-down,-covered):data.schedule==='monthly'&&data.installmentAmounts?.[number-1]!==undefined?data.installmentAmounts[number-1]:installmentValueChanges(data).length?installmentValueAt(data,number):legacyInstallmentCents(remainingCents,count,number-1)/100;covered=addExact(covered,amount);rows.push({id:'legacy:installment:'+number,kind:'installment',number,amount,paidOn:null,receiptId:null,historical:true});}
 plan.historicalPayments=rows;
}
/** Exposes history without manufacturing a cash receipt for an informed old count. */
export function financeReversiblePayments(value,today=financeToday()){
 const data=clone(value),plan=data.collectionPlan||initialCollectionPlan(data,today,true);ensureHistoricalPayments(data,plan);return clone([...(plan.historicalPayments||[]),...plan.payments]);
}
/** Correction is a tombstone plus a reopened debt, never deletion of history. */
export function reverseFinancePayment(value,input={},today=financeToday()){
 if(typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>2000||typeof input.reversalId!=='string')fail('Descreva o motivo da correção do pagamento.');
 const data=clone(value);data.collectionPlan=data.collectionPlan||initialCollectionPlan(data,today,true);const plan=data.collectionPlan;ensureHistoricalPayments(data,plan);if(plan.mode!=='open')ensurePaymentAllocations(plan);
 const index=plan.payments.findIndex(payment=>payment.id===input.paymentId),historical=index<0,payment=historical?plan.historicalPayments.find(payment=>input.legacyDownPayment?payment.kind==='down-payment':payment.kind==='installment'&&payment.number===input.legacyNumber):plan.payments[index];
 if(!payment||payment.reversedOn)fail('Este pagamento não está mais disponível para desmarcar. Atualize o parcelamento.');
 const oldEntitled=plan.entitlementPaidCount,beforeStart=historical||index<plan.allocationStart;
 const edited=plan.ownerAdjusted===true;
 const beforeCalendar=edited?outstanding(data.total,collectedAmount(plan,plan.allocationStart)):null;
 const beforeEntitlements=edited?outstanding(data.total,collectedAmount(plan,plan.entitlementPaymentStart)):null;
 Object.assign(payment,{reversedOn:today,reversalId:input.reversalId,reason:input.reason.trim()});
 if(historical){plan.baselineReceived=addExact(plan.baselineReceived,-payment.amount);let credit=1;if(payment.kind==='installment')plan.entitlementPaidBaseline=Math.max(0,plan.entitlementPaidBaseline-1);else{credit=Number(data.installmentNumberOffset||0)>0?1:0;if(credit)data.installmentNumberOffset=Math.max(0,Number(data.installmentNumberOffset)-1);data.downPayment=outstanding(data.downPayment,payment.amount);}if(!edited){plan.entitlementCredits=[credit,...(plan.entitlementCredits||plan.entitlementAmounts.map(()=>1))];plan.entitlementAmounts.unshift(payment.amount);}}
 if(edited){
  const reopened=outstanding(outstanding(data.total,collectedAmount(plan,plan.entitlementPaymentStart)),beforeEntitlements);
  if(reopened>0){
   const credit=historical&&payment.kind==='down-payment'?0:1;
   plan.entitlementCredits=[credit,...(plan.entitlementCredits||plan.entitlementAmounts.map(()=>1))];
   plan.entitlementAmounts.unshift(reopened);
  }
 }
 plan.entitlementPaidCount=collectionEntitlements(plan);
 if(beforeStart&&plan.mode!=='open'){const oldSchedule=(plan.closedSchedules||[]).find(schedule=>index>=schedule.allocationStart&&index<schedule.allocationEnd),covered=entry=>addExact(...plan.payments.filter(p=>!p.reversedOn).flatMap(p=>(p.allocations||[]).filter(a=>a.entryId===entry.id).map(a=>a.amount))),lost=historical&&payment.kind==='installment'?1:oldSchedule?oldSchedule.entries.filter(entry=>covered(entry)<entry.amount&&covered(entry)+addExact(...(payment.allocations||[]).filter(a=>a.entryId===entry.id).map(a=>a.amount))>=entry.amount).length:Math.max(0,oldEntitled-plan.entitlementPaidCount);
  const reopened=edited?outstanding(outstanding(data.total,collectedAmount(plan,plan.allocationStart)),beforeCalendar):payment.amount;
  const dropped=Math.min(plan.paidCountAtPlanStart,lost);
  plan.paidCountAtPlanStart-=dropped;
  if(reopened>0||dropped>0)plan.entries.unshift({id:'reopened:'+input.reversalId,number:historical&&payment.number>0?payment.number:undefined,dueOn:input.reopenedDueOn||plan.entries.find(entry=>entry.dueOn)?.dueOn||today,amount:reopened});
  data.installments=plan.paidCountAtPlanStart+plan.entries.length;
 }
 data.paidCount=collectionProgress(data,today).paidCount;data.paymentCorrections=[...(data.paymentCorrections||[]),{id:input.reversalId,paymentId:payment.id,amount:payment.amount,on:today,reason:input.reason.trim()}];
 return {data:validateFinanceData('installment',data),payment:clone(payment),historical};
}
/** C3: rateio legado em centavos inteiros, com o residual na última parcela
 * (mesma técnica de proposals.js / replanFinanceInstallment). A parcela
 * legada de R$ 1.000 em 3x passa a ser 333,33 + 333,33 + 333,34, e cada
 * parcela pode ser paga em centavos exatos. */
function legacyInstallmentCents(principalCents,count,index){
 return Math.floor(principalCents/count)+(index<principalCents%count?1:0);
}
/** PARCELAS!I:P use the source's exact equal fractions and 30-day intervals. */
export function calculateFinanceInstallment(data={},today=financeToday()){
 const total=amount(data.total),downPayment=amount(data.downPayment),installments=Number.isInteger(data.installments)&&data.installments>0?data.installments:null,paidCount=Number.isInteger(data.paidCount)&&data.paidCount>=0?data.paidCount:null;
 const saleDate=day(data.saleDate),firstDueOn=day(data.firstDueOn),valid=total!==null&&downPayment!==null&&installments!==null&&paidCount!==null&&paidCount<=installments&&downPayment<=total;
 const base={saleDate,firstDueOn,total,downPayment,installments,paidCount,installmentValue:null,totalReceived:null,balance:null,nextNumber:null,nextLabel:'Dados incompletos',nextDueOn:null,nextAmount:null,status:'incomplete',statusLabel:'Dados incompletos',daysUntilDue:null};
 if(data.collectionPlan){try{return {...base,...collectionProgress(data,today)};}catch{return base;}}
 if(!valid)return base;
 const principal=addExact(total,-downPayment),hasOverride=!blank(data.installmentValueOverride),principalCents=receiptCents(principal),installmentValue=installmentValueAt(data,1);
 if(installmentValue===null)return base;
 const monthly=data.schedule==='monthly'&&Array.isArray(data.installmentAmounts)&&data.installmentAmounts.length===installments,paid=paidCount>=installments,paidPrincipalCents=monthly?receiptCents(addExact(...data.installmentAmounts.slice(0,paidCount))):Array.from({length:paidCount},(_,index)=>receiptCents(installmentValueAt(data,index+1))).reduce((sum,value)=>sum+value,0),totalReceived=monthly?addExact(downPayment,...data.installmentAmounts.slice(0,paidCount)):!hasOverride&&!installmentValueChanges(data).length&&paid?total:addExact(downPayment,paidPrincipalCents/100),balance=addExact(total,-totalReceived);
 const offset=monthly?Number(data.installmentNumberOffset||0):0,nextDueOn=!paid&&firstDueOn?(monthly?addFinanceMonths(day(data.scheduleAnchorOn)||firstDueOn,paidCount+(data.scheduleAnchorOn?offset:0)):addFinanceDays(firstDueOn,30*paidCount)):null,nextNumber=paid?null:paidCount+1,daysUntilDue=nextDueOn&&validFinanceDay(today)?daysBetween(today,nextDueOn):null;
 const status=paid?'paid':daysUntilDue===null?'incomplete':daysUntilDue<0?'overdue':daysUntilDue<=7?'due_soon':'current';
 return {...base,installmentValue:monthly?data.installmentAmounts[0]:installmentValue,installmentAmounts:monthly?[...data.installmentAmounts]:Array.from({length:installments},(_,index)=>installmentValueAt(data,index+1)),totalReceived,balance,nextNumber,nextLabel:paid?'Quitado':`${nextNumber+offset}ª de ${installments+offset}`,nextDueOn,nextAmount:paid?null:monthly?data.installmentAmounts[paidCount]:installmentValueAt(data,paidCount+1),status,statusLabel:{paid:'Quitado',overdue:'Atrasada',due_soon:'Vence em breve',current:'Em dia',incomplete:'Data da primeira parcela pendente'}[status],daysUntilDue};
}
function enrichInstallment(item,today,alerts){
 if(item.cardSettlement){
  const {id,version,data}=item.cardSettlement,receipts=calculateFinanceReceipts(data,today);
  const settled=receipts.filter(row=>row.receivedOn),pending=receipts.filter(row=>!row.receivedOn),next=pending[0];
  const computed={saleDate:data.date,total:data.gross,paidCount:settled.length,installments:receipts.length,totalReceived:sum(settled,'net'),balance:sum(pending,'gross'),nextDueOn:next?.dueOn??null,nextAmount:next?.expectedNet??null,nextNumber:next?.number??null,nextLabel:next?`${next.number}ª de ${receipts.length}`:'Repasses concluídos',status:next?'acquirer_pending':'paid',statusLabel:next?'Repasse pendente':'Repasses concluídos',reversiblePayments:[]};
  return {...item,...computed,computed,cardSettlement:{id,version,data,receipts}};
 }
 const computed=calculateFinanceInstallment(item.data,today);try{computed.reversiblePayments=financeReversiblePayments(item.data,today);}catch{computed.reversiblePayments=[];}if(computed.status==='incomplete')alerts.push(issue(item,'installments','Parcelamento com dados incompletos. Confira valores, quantidade e vencimento.'));return {...item,...computed,computed};
}
function monthSummary(revenue,expenses,settings,year,month,settlements=[],commercialRows){
 const key=`${year}-${String(month).padStart(2,'0')}`,r=revenue.filter(row=>row.date?.slice(0,7)===key),e=expenses.filter(row=>row.date?.slice(0,7)===key),m=settings.months?.[key]??{};
 const receipts=r.filter(row=>!row.hasReceiptPlan&&fold(row.data.status)==='recebido'),due=r.filter(row=>!row.hasReceiptPlan&&fold(row.data.status)==='a receber'),paid=e.filter(row=>fold(row.data.status)==='pago'),settled=settlements.filter(row=>row.status==='received'&&row.receivedOn?.slice(0,7)===key),scheduled=settlements.filter(row=>row.status==='pending'&&row.dueOn?.slice(0,7)===key);
 const q=commercialRows===undefined?r.filter(row=>row.quoted>0):commercialRows.filter(row=>row.date?.slice(0,7)===key);
 const goal=amount(m.goal),workdays=Number.isInteger(m.workdays)?m.workdays:null,sales=sum(r,'sale'),received=addExact(sum(receipts,'net'),sum(settled,'net')),receivable=addExact(sum(due,'gross'),sum(scheduled,'net')),expenseTotal=sum(e,'amount'),paidExpenses=sum(paid,'amount'),quoted=commercialRows===undefined?sum(r,'quoted'):sum(q,'quoted'),closedRows=q.filter(row=>row.sale>0),closedValue=sum(q,'sale'),appointments=q.length,closed=closedRows.length,fees=addExact(sum(receipts,'fee'),sum(settled,'fee'));
 const dailyGoal=goal!==null&&workdays>0?goal/workdays:null;
 const weeklyWorkdays=Number.isInteger(settings.weeklyWorkdays)&&settings.weeklyWorkdays>=1&&settings.weeklyWorkdays<=7?settings.weeklyWorkdays:5;
 return {key,month,year,label:FINANCE_MONTHS[month-1],goal,workdays,sales,received,receivable,expenses:expenseTotal,paidExpenses,payable:addExact(expenseTotal,-paidExpenses),cashBalance:addExact(received,-paidExpenses),cumulativeBalance:0,appointments,closed,conversion:ratio(closed,appointments),quoted,closedValue,ticket:closed>0?closedValue/closed:null,goalGap:goal===null?null:Math.max(0,addExact(goal,-sales)),dailyGoal,weeklyGoal:dailyGoal===null?null:dailyGoal*weeklyWorkdays,fees,feeRate:ratio(fees,addExact(fees,received)),goalAchievement:ratio(sales,goal),revenueCount:r.length,expenseCount:e.length};
}
function annualSummary(rows,year){
 const fields=['sales','received','receivable','expenses','paidExpenses','payable','cashBalance','quoted','closedValue','fees','goalGap'];
 const total={year,label:'Total do ano',key:String(year),month:null};for(const key of fields)total[key]=sum(rows,key);
 total.goal=rows.every(row=>row.goal===null)?null:sum(rows,'goal');total.workdays=rows.every(row=>row.workdays===null)?null:rows.reduce((n,row)=>n+(row.workdays??0),0);
 for(const key of ['appointments','closed','revenueCount','expenseCount'])total[key]=rows.reduce((n,row)=>n+row[key],0);
 total.cumulativeBalance=rows.at(-1)?.cumulativeBalance??0;total.conversion=ratio(total.closed,total.appointments);total.ticket=total.closed>0?total.closedValue/total.closed:null;total.feeRate=ratio(total.fees,addExact(total.fees,total.received));total.goalAchievement=ratio(total.sales,total.goal);total.dailyGoal=null;total.weeklyGoal=null;
 return total;
}
function breakdown(rows,key,amountKey,known=[],valueKey='amount'){
 // SUMIFS compares text without case sensitivity, while distinct spaces and
 // accented source labels remain separate. Original item text is untouched.
 const comparison=value=>value.toLocaleLowerCase('pt-BR'),values=new Map(known.filter(value=>typeof value==='string'&&value.trim()).map(value=>[comparison(value),{name:value,[valueKey]:0,count:0}]));
 for(const row of rows){const original=String(row.data[key]??''),name=original.trim()?original:'Não informado',match=comparison(name),existing=values.get(match)??{name,[valueKey]:0,count:0};existing[valueKey]=addExact(existing[valueKey],row[amountKey]??0);existing.count++;values.set(match,existing);}
 return [...values.values()].sort((a,b)=>b[valueKey]-a[valueKey]||a.name.localeCompare(b.name,'pt-BR'));
}

/** New analytical periods are independent of the imported worksheet totals. */
export function buildFinanceInsights(items=[],options={}){
 const today=validFinanceDay(options.today)?options.today:financeToday(),year=Number.isInteger(options.year)?options.year:Number(today.slice(0,4)),month=Number.isInteger(options.month)&&options.month>=1&&options.month<=12?options.month:Number(today.slice(5,7)),first=`${year}-${String(month).padStart(2,'0')}-01`,nextFirst=addFinanceMonths(first,1),next30End=addFinanceDays(today,29);
 const periods={month:{key:'month',label:FINANCE_MONTHS[month-1]+' de '+year,from:first,to:addFinanceDays(nextFirst,-1)},year:{key:'year',label:'Ano de '+year,from:`${year}-01-01`,to:`${year}-12-31`},next30:{key:'next30',label:'Próximos 30 dias',from:today,to:next30End},nextMonth:{key:'nextMonth',label:FINANCE_MONTHS[Number(nextFirst.slice(5,7))-1]+' de '+nextFirst.slice(0,4),from:nextFirst,to:addFinanceDays(addFinanceMonths(nextFirst,1),-1)}};
 const latest=new Map();for(const [index,row]of items.entries()){const key=row.id??'row:'+index,old=latest.get(key);if(!old||Number(row.version||0)>=Number(old.version||0))latest.set(key,row);}const active=[...latest.values()].filter(row=>!row.archived),revenue=active.filter(row=>row.kind==='revenue').map(row=>enrichRevenue(row,[],today)),expenseRoots=active.filter(row=>row.kind==='expense'),ledgers=active.filter(row=>row.kind==='installment'&&!row.cardSettlement);
 const cancelled=value=>/^(?:cancelad[oa]|cancelled|canceled|anulad[oa]|estornad[oa])$/.test(fold(value)),inPeriod=(value,period)=>Boolean(value&&value>=period.from&&value<=period.to),cashRows=[];
 let unknownRevenueDateCount=0,invalidPlanCount=0;
 for(const row of revenue){
  if(row.hasReceiptPlan){
   if(!row.receipts.length)invalidPlanCount++;
   for(const receipt of row.receipts)if((receipt.gross!==0||receipt.net!==0)&&(receipt.receivedOn||!cancelled(row.data.status)))cashRows.push({...receipt,rootId:row.id,date:receipt.receivedOn||receipt.dueOn,confirmed:Boolean(receipt.receivedOn)});
  }else{
   const status=fold(row.data.status),confirmed=status==='recebido',pending=['a receber','agendado'].includes(status),quoteOnly=(row.gross===null||row.gross===0)&&(row.net===null||row.net===0)&&(row.sale===null||row.sale===0)&&row.quoted>0;
   if(!confirmed&&!pending||cancelled(status)||quoteOnly||row.gross===0&&row.net===0)continue;
   if(!row.date){unknownRevenueDateCount++;continue;}
   const fee=!blank(row.data.feeOverride)?numeric(row.data.feeOverride):row.gross===null||row.net===null?null:addExact(row.gross,-row.net);
   cashRows.push({rootId:row.id,date:row.date,dueOn:row.date,receivedOn:confirmed?row.date:null,confirmed,gross:row.gross,net:row.net,fee});
  }
 }
 // Expand every year touched by a requested period, then deduplicate the
 // source month. This includes saved exceptions when a series was stopped.
 const years=[...new Set(Object.values(periods).flatMap(period=>[Number(period.from.slice(0,4)),Number(period.to.slice(0,4))]))],expenseMap=new Map();
 for(const selectedYear of years)for(const row of expandFinanceExpenses(expenseRoots,selectedYear))expenseMap.set(row.id,row);
 const expenses=[...expenseMap.values()].filter(row=>!cancelled(row.data?.status)).map(row=>enrichExpense(row,[])),unknownExpenseDateCount=expenses.filter(row=>!row.date).length,installmentRows=[];
 let unknownInstallmentCount=0;
 for(const row of ledgers){
  if(row.data?.collectionPlan){const progress=calculateFinanceInstallment(row.data,today);if(progress.balance===null||!progress.remainingSchedule){unknownInstallmentCount++;continue;}for(const entry of progress.remainingSchedule)installmentRows.push({rootId:row.id,number:entry.number,dueOn:entry.dueOn,gross:entry.remaining});continue;}
  const d=row.data||{},progress=calculateFinanceInstallment(d,today),count=Number.isInteger(d.installments)&&d.installments>0&&d.installments<=1200?d.installments:null,paid=Number.isInteger(d.paidCount)&&d.paidCount>=0?d.paidCount:null;
  if(count!==null&&paid!==null&&paid===count)continue;
  if(count===null||paid===null||paid>count||!progress.firstDueOn||progress.nextAmount===null||progress.nextAmount<0||progress.balance===null){unknownInstallmentCount++;continue;}
  const monthly=d.schedule==='monthly'&&Array.isArray(d.installmentAmounts)&&d.installmentAmounts.length===count,anchor=day(d.scheduleAnchorOn)||progress.firstDueOn,offset=monthly&&d.scheduleAnchorOn?Number(d.installmentNumberOffset||0):0;
  for(let index=paid;index<count;index++){
   const value=monthly?numeric(d.installmentAmounts[index]):progress.installmentValue;if(value===null||value<0){unknownInstallmentCount++;break;}
   const dueOn=monthly?addFinanceMonths(anchor,index+offset):addFinanceDays(progress.firstDueOn,30*index);installmentRows.push({rootId:row.id,number:index+1,dueOn,gross:value});
  }
 }
 const result={periods,revenue:{},expense:{},installment:{},today};
 for(const [key,period]of Object.entries(periods)){
  const rows=cashRows.filter(row=>inPeriod(row.date,period)),received=rows.filter(row=>row.confirmed),pending=rows.filter(row=>!row.confirmed),overdue=pending.filter(row=>row.dueOn<today),sales=revenue.filter(row=>inPeriod(row.date,period)&&!row.data?.installmentId&&!row.data?.chartProcedureId&&!cancelled(row.data?.status)),netReceived=sum(received,'net'),netPending=sum(pending,'net');
  result.revenue[key]={...period,sales:sum(sales,'sale'),quoted:options.commercialRows===undefined?sum(sales,'quoted'):sum(options.commercialRows.filter(row=>inPeriod(row.date,period)),'quoted'),gross:sum(rows,'gross'),netExpected:addExact(netReceived,netPending),netReceived,netPending,fees:sum(rows,'fee'),feesReceived:sum(received,'fee'),feesPending:sum(pending,'fee'),receivedGross:sum(received,'gross'),pendingGross:sum(pending,'gross'),count:rows.length,receivedCount:received.length,pendingCount:pending.length,overdueGross:sum(overdue,'gross'),overdueNet:sum(overdue,'net'),overdueCount:overdue.length,unknownNetCount:rows.filter(row=>row.net===null).length,unknownGrossCount:rows.filter(row=>row.gross===null).length,unknownReceivedNetCount:received.filter(row=>row.net===null).length,unknownPendingNetCount:pending.filter(row=>row.net===null).length,unknownReceivedGrossCount:received.filter(row=>row.gross===null).length,unknownPendingGrossCount:pending.filter(row=>row.gross===null).length,unknownOverdueNetCount:overdue.filter(row=>row.net===null).length,unknownOverdueGrossCount:overdue.filter(row=>row.gross===null).length,unknownFeeCount:rows.filter(row=>row.fee===null).length,unknownDateCount:unknownRevenueDateCount,invalidPlanCount};
  const dueExpenses=expenses.filter(row=>inPeriod(row.date,period)),paidExpenses=dueExpenses.filter(row=>fold(row.data.status)==='pago'),pendingExpenses=dueExpenses.filter(row=>fold(row.data.status)==='a pagar'),overdueExpenses=pendingExpenses.filter(row=>row.date<today);
  result.expense[key]={...period,total:sum(dueExpenses,'amount'),paid:sum(paidExpenses,'amount'),pending:sum(pendingExpenses,'amount'),overdue:sum(overdueExpenses,'amount'),count:dueExpenses.length,paidCount:paidExpenses.length,pendingCount:pendingExpenses.length,overdueCount:overdueExpenses.length,unknownAmountCount:dueExpenses.filter(row=>row.amount===null).length,unknownPaidAmountCount:paidExpenses.filter(row=>row.amount===null).length,unknownPendingAmountCount:pendingExpenses.filter(row=>row.amount===null).length,unknownOverdueAmountCount:overdueExpenses.filter(row=>row.amount===null).length,unknownStatusCount:dueExpenses.filter(row=>!['pago','a pagar'].includes(fold(row.data.status))).length,unknownDateCount:unknownExpenseDateCount};
  const dueInstallments=installmentRows.filter(row=>inPeriod(row.dueOn,period)),overdueInstallments=dueInstallments.filter(row=>row.dueOn<today);
  result.installment[key]={...period,pendingGross:sum(dueInstallments,'gross'),pendingCount:dueInstallments.length,overdueGross:sum(overdueInstallments,'gross'),overdueCount:overdueInstallments.length,unknownCount:unknownInstallmentCount};
 }
 return result;
}
export function buildFinanceState(items=[],settings={},options={}){
 const today=validFinanceDay(options.today)?options.today:financeToday(),year=Number.isInteger(options.year)?options.year:Number.isInteger(settings.year)?settings.year:Number(today.slice(0,4)),month=Number.isInteger(options.month)&&options.month>=1&&options.month<=12?options.month:Number.isInteger(settings.selectedMonth)?settings.selectedMonth:Number(today.slice(5,7)),alerts=[];
 const active=items.filter(item=>!item.archived),revenue=active.filter(item=>item.kind==='revenue').map(item=>enrichRevenue(item,alerts,today)),expenses=expandFinanceExpenses(active.filter(item=>item.kind==='expense'),year).map(item=>enrichExpense(item,alerts)),installments=active.filter(item=>item.kind==='installment').map(item=>enrichInstallment(item,today,alerts)),archivedItems=items.filter(item=>item.archived).map(item=>item.kind==='revenue'?enrichRevenue(item,[],today):item.kind==='expense'?enrichExpense(item,[]):item.kind==='installment'?enrichInstallment(item,today,[]):clone(item));
 const receipts=revenue.flatMap(row=>(row.receipts??[]).map(receipt=>({...receipt,id:`${row.id}:receipt:${receipt.number}`,rootId:row.id,rootVersion:row.version,date:receipt.receivedOn||receipt.dueOn,transactionOn:row.date,patient:row.data.patient??'',procedure:row.data.procedure??'',paymentMethod:row.data.paymentMethod,paymentSnapshot:row.data.paymentSnapshot??null,receiptModeLabel:row.receiptModeLabel,cardSettlement:Boolean(row.data.receiptPlan.calendar),mode:row.data.receiptPlan.mode,installments:row.data.receiptPlan.installments})));
 let cumulative=0;const summary=Array.from({length:12},(_,index)=>{const row=monthSummary(revenue,expenses,settings,year,index+1,receipts,options.commercialRows);cumulative=addExact(cumulative,row.cashBalance);row.cumulativeBalance=cumulative;return row;}),totals=summary[month-1],annual=annualSummary(summary,year),catalogs=clone(settings.catalogs??{}),selectedKey=`${year}-${String(month).padStart(2,'0')}`;
 const breakdowns={procedures:breakdown(revenue.filter(row=>row.date?.slice(0,7)===selectedKey),'procedure','sale',catalogs.procedures,'sales'),categories:breakdown(expenses.filter(row=>row.date?.slice(0,7)===selectedKey),'category','amount',catalogs.categories)};
 const patientDebts=installments.filter(row=>!row.cardSettlement);
 const installmentTotals={balance:sum(patientDebts,'balance'),active:patientDebts.filter(row=>row.status!=='paid').length,overdue:sum(patientDebts.filter(row=>row.status==='overdue'),'nextAmount'),dueSoon:sum(patientDebts.filter(row=>row.status==='due_soon'),'nextAmount'),totalReceived:sum(patientDebts,'totalReceived'),total:sum(patientDebts,'total'),paid:patientDebts.filter(row=>row.status==='paid').length,incomplete:patientDebts.filter(row=>row.status==='incomplete').length};
 // The monthly report is a date range: the whole report month by default, or
 // the requested period (options.reportFrom/reportTo). The period only applies
 // when both dates are valid; otherwise the whole month is used, and an
 // inverted range is ordered instead of failing.
 const reportMonth=Number.isInteger(options.reportMonth)&&options.reportMonth>=1&&options.reportMonth<=12?options.reportMonth:Number.isInteger(settings.reportMonth)?settings.reportMonth:month,reportKey=`${year}-${String(reportMonth).padStart(2,'0')}`,monthFrom=`${reportKey}-01`,monthTo=addFinanceDays(addFinanceMonths(monthFrom,1),-1),requestedFrom=validFinanceDay(options.reportFrom)?options.reportFrom:null,requestedTo=validFinanceDay(options.reportTo)?options.reportTo:null,reportFrom=requestedFrom&&requestedTo?requestedFrom:monthFrom,reportTo=requestedFrom&&requestedTo?requestedTo:monthTo,[from,to]=reportFrom<=reportTo?[reportFrom,reportTo]:[reportTo,reportFrom],inReportPeriod=value=>typeof value==='string'&&value>=from&&value<=to,reportRevenue=revenue.filter(row=>inReportPeriod(row.date)),reportExpenses=expenses.filter(row=>inReportPeriod(row.date)),reportReceipts=receipts.filter(row=>inReportPeriod(row.date)),reportReceived=addExact(sum(reportRevenue.filter(row=>!row.hasReceiptPlan),'net'),sum(reportReceipts.filter(row=>!row.cardSettlement||row.receivedOn),'net')),reportExpenseTotal=sum(reportExpenses,'amount');
 // Ver por Mês sums every displayed row, independently of paid/received status.
 const report={month:reportMonth,year,key:reportKey,from,to,revenue:reportRevenue,receipts:reportReceipts,expenses:reportExpenses,received:reportReceived,expensesTotal:reportExpenseTotal,balance:addExact(reportReceived,-reportExpenseTotal)};
 breakdowns.paymentMethods=paymentMethodBreakdown(reportReceipts,reportRevenue);
 return {today,year,month,months:[...FINANCE_MONTHS],items:clone(items),archivedItems,revenue,receipts,expenses,installments,summary,annual,totals,commercialRows:clone(options.commercialRows||[]),breakdowns,installmentTotals,report,insights:buildFinanceInsights(items,{today,year,month,commercialRows:options.commercialRows}),settings:clone(settings),catalogs,alerts,years:[...new Set([year,...(options.commercialRows||[]).map(row=>Number(row.date?.slice(0,4))),...revenue.map(row=>Number(row.date?.slice(0,4))),...expenses.map(row=>Number(row.date?.slice(0,4))),...installments.map(row=>Number(row.saleDate?.slice(0,4))),...receipts.flatMap(row=>[Number(row.dueOn?.slice(0,4)),Number(row.receivedOn?.slice(0,4))])].filter(value=>Number.isInteger(value)&&value>0))].sort((a,b)=>a-b)};
}
