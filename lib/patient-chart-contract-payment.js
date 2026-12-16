import {financeReceiptIdentity,financeSavePayload} from './finance-repository.js';
import {recordFinancePayment,correctFinanceInstallmentTotal,addFinanceMonths,validFinanceDay,financeToday} from './finance-engine.js';
import {validateChartProtocol} from './patient-chart-protocol.js';
import {isRecurringReceipt} from './recurring-payments.js';
const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const cents=value=>Math.round((value+Number.EPSILON)*100);
/** Prepare only: the caller commits the contract and these payloads atomically. */
export async function prepareContractPayment({body,contractId,personId,patient,actor={}}){
 const value=body.data||body,amount=value.amount,title=value.title||'Contrato',contractedOn=value.contractedOn,protocol=validateChartProtocol(value.chartData?.protocol??null),terms=body.payment||{};
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0||!validFinanceDay(contractedOn)||contractedOn>financeToday())fail('Confira o valor e a data da contratação.');
 const open=terms.collection==='open',count=open?null:terms.remainingInstallments??protocol?.installments??terms.installments??1;
 const firstDueOn=open?terms.firstDueOn??null:terms.firstDueOn||protocol?.firstDueOn||contractedOn;
 if(open&&protocol?.type==='annual-club')fail('Clubes anuais precisam manter a contagem das mensalidades.');
 if(!open&&(!Number.isInteger(count)||count<1||count>120)||firstDueOn!==null&&(!validFinanceDay(firstDueOn)||firstDueOn<contractedOn))fail('Confira as parcelas ou o vencimento acordado.');
 if(terms.plannedPaymentMethod!==undefined&&(typeof terms.plannedPaymentMethod!=='string'||!terms.plannedPaymentMethod.trim()||terms.plannedPaymentMethod.length>240))fail('Confira a forma de pagamento combinada.');
 const patientName=typeof patient==='string'?patient:patient?.name||'',requestId=body.requestId,ledgerId=financeReceiptIdentity(contractId+':contract-installment');
 if(body.additionalReceipts!==undefined&&(!Array.isArray(body.additionalReceipts)||body.additionalReceipts.length>10))fail('Confira as formas de recebimento da contratação.');
 const sources=[body.receiptData||body.payment?.receiptData||null,...(body.additionalReceipts||[])];
 const plannedInfinite=/infinite/i.test(terms.plannedPaymentMethod||value.terms?.paymentMethod||'');
 if(plannedInfinite&&!sources.some(source=>source&&/infinite/i.test([source.paymentMethod,source.paymentSnapshot?.methodName,source.paymentSnapshot?.bankName].join(' '))))fail('InfinitePay é antecipado: registre o pagamento autorizado para a paciente não ficar com parcelas em aberto e o líquido cair em 1 dia útil.');
 // M4: pagamento em 2 partes exige duas formas diferentes e soma exata
 // sempre que houver mais de uma fonte — com ou sem multiple=true. Antes,
 // essa validação só existia dentro do `if (terms.multiple === true)`.
 const splitPayment=terms.multiple===true||sources.filter(Boolean).length>1;
 if(splitPayment){
  const method=part=>String(part?.paymentSnapshot?.type||part?.paymentMethod||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const [entry,rest]=sources;
  if(sources.length!==2||sources.some(part=>!part||typeof part.gross!=='number'||!Number.isFinite(part.gross)||cents(part.gross)<=0||!method(part)))fail('Informe a entrada e o restante com duas formas de recebimento.');
  if(method(entry)===method(rest))fail('Escolha duas formas de recebimento diferentes.');
  if(sources.some(part=>!['immediate','monthly','advance'].includes(part.receiptPlan?.mode)||part.receiptPlan.mode==='immediate'&&!part.receiptPlan.confirmations?.['1']))fail('Confirme o recebimento imediato e informe as condições do cartão.');
  // A soma exata só vale para o pagamento integral em 2 partes
  // (multiple=true). Sem ele, as duas fontes podem ser entradas parciais
  // e o restante continua como saldo do parcelamento.
  if(terms.multiple===true&&cents(entry.gross)+cents(rest.gross)!==cents(amount))fail('A entrada e o restante devem somar o valor contratado.');
 }
 const paidParts=[],recurringParts=[];
 const receipts=sources.map((source,index)=>{
  const supplied=source||{},recurring=isRecurringReceipt(supplied),credit=supplied.paymentSnapshot?supplied.paymentSnapshot.type==='credit':(/cart[aã]o|cr[eé]dito|credit|infinite/i.test(supplied.paymentMethod||'')&&!/d[eé]bito/i.test(supplied.paymentMethod||'')),paid=Boolean(source&&!recurring&&(credit||Object.keys(supplied.receiptPlan?.confirmations||{}).length)),gross=paid?supplied.gross:0,id=index===0?contractId:financeReceiptIdentity(contractId+':payment-part:'+index);
  if((paid||recurring)&&(!validFinanceDay(supplied.date)||supplied.date>financeToday()))fail('Informe a data real da contratação ou do pagamento, sem data futura.');
  if(credit&&supplied.paymentSnapshot?.collection==='recurring'&&!recurring)fail('Use o calendário próprio do cartão recorrente.');
  if(recurring){
   if(Object.keys(supplied.receiptPlan.confirmations||{}).length||supplied.receiptPlan.calendar?.some(row=>row.chargeStatus==='approved'))fail('Registre a aprovação de cada cobrança pelo Financeiro depois de salvar a contratação.');
   recurringParts.push(supplied.gross);
  }
  if(source&&credit&&/infinite/i.test([supplied.paymentMethod,supplied.paymentSnapshot?.methodName,supplied.paymentSnapshot?.bankName].join(' '))&&supplied.receiptPlan?.mode!=='recurring'){supplied.receiptPlan={...supplied.receiptPlan,mode:'advance'};delete supplied.receiptPlan.calendar;if(supplied.paymentSnapshot)supplied.paymentSnapshot={...supplied.paymentSnapshot,mode:'advance',settlementDays:1};}
  const pendingMethod=supplied.paymentSnapshot?({pix:'Pix',cash:'Dinheiro',debit:'Débito',transfer:'Transferência',boleto:'Boleto',other:'Outro'}[supplied.paymentSnapshot.type]||'Outro'):supplied.paymentMethod||'Outro';
  const data=paid||recurring?{...supplied}:{date:contractedOn,paymentMethod:source&&!credit?pendingMethod:'Outro',gross:0,net:0,feeOverride:null,receiptPlan:{version:1,mode:'immediate',installments:1,confirmations:{}},status:'A receber'};
  Object.assign(data,{patient:patientName,personId,procedure:title,chartContractId:contractId,sale:index===0?amount:0,quoted:0});
  for(const key of ['crmProcedureId','chartProcedureId','installmentId','installmentReceipt','chartProtocolInstallmentId'])delete data[key];
  if(paid&&gross>0)paidParts.push({id,amount:gross,paidOn:data.date,index,method:data.paymentMethod});
  return financeSavePayload({id,version:0,kind:'revenue',data,requestId:financeReceiptIdentity(requestId+':contract-receipt:'+index)},actor);
 });
 const paidCents=paidParts.reduce((sum,part)=>sum+cents(part.amount),0),recurringCents=recurringParts.reduce((sum,value)=>sum+cents(value),0);
 if(protocol?.paymentMethod==='card-recurring'&&!recurringCents)fail('Configure as cobranças previstas do cartão recorrente nesta contratação.');
 if(paidCents+recurringCents>cents(amount))fail('Os pagamentos e cobranças informados não podem superar o valor contratado.');
 let installment=null;
 if(paidCents+recurringCents<cents(amount)){
  const total=cents(amount)-recurringCents,portion=index=>Math.floor(total/count)+(index<total%count?1:0);
  const collection=open?{collectionPlan:{version:1,mode:'open',baselineReceived:0,paidCountAtPlanStart:0,allocationStart:0,payments:[],entries:[],entitlementAmounts:[total/100],entitlementPaidBaseline:0,entitlementPaidCount:0}}:{schedule:'monthly',scheduleAnchorOn:firstDueOn,installmentAmounts:Array.from({length:count},(_,index)=>portion(index)/100)};
  let data={personId,patient:patientName,chartContractId:contractId,context:{type:'contract',id:contractId},contextLabel:title,contextSnapshot:{type:'contract',id:contractId,label:title,catalogType:protocol?.type==='annual-club'?'annual-club':value.chartData?.sessionCount?'combo':'procedure',clubKind:protocol?.clubKind||null},description:title,saleDate:contractedOn,total:total/100,...(recurringCents?{recurringCommittedAmount:recurringCents/100}:{}),downPayment:0,installments:count,firstDueOn,paidCount:0,...(value.terms?.paymentMethod||terms.plannedPaymentMethod?{plannedPaymentMethod:value.terms?.paymentMethod||terms.plannedPaymentMethod}:{}),...collection,notes:'Saldo da contratação. Pagamentos são registrados pelo valor realmente recebido.'};
  for(const part of paidParts)data=recordFinancePayment(data,{amount:part.amount,paidOn:part.paidOn,paymentId:financeReceiptIdentity(requestId+':initial-payment:'+part.index),receiptId:part.id,method:part.method},financeToday());
  installment=financeSavePayload({id:ledgerId,kind:'installment',version:0,data,requestId:financeReceiptIdentity(requestId+':contract-installment')},actor);
  for(let index=0;index<receipts.length;index++)if(!isRecurringReceipt(receipts[index].data))receipts[index]=financeSavePayload({...receipts[index],data:{...receipts[index].data,chartContractInstallmentId:ledgerId}},actor);
 }
 return {receipt:receipts[0],additionalReceipts:receipts.slice(1),installment,customerPaid:paidCents/100,balance:(cents(amount)-paidCents)/100};
}

export function prepareContractPriceCorrection({agreement,ledger,sale,amount,requestId,actor}){
 if(!ledger||!sale||ledger.archived||sale.archived)fail('Confira a venda e o saldo vinculados antes de corrigir o valor.');
 const old=agreement.data;
 if(!Number.isFinite(ledger.data.total)||cents(sale.data.sale)!==cents(old.amount))fail('A venda e o saldo precisam estar conciliados com a contratação.');
 const reserved=cents(old.amount)-cents(ledger.data.total);
 if(reserved<0||reserved!==cents(ledger.data.recurringCommittedAmount||0))fail('Confira as cobranças vinculadas antes de corrigir o valor contratado.');
 const total=(cents(amount)-reserved)/100;
 const data=correctFinanceInstallmentTotal(ledger.data,total);
 const pricing=old.chartData?.pricing;
 const chartData=pricing?{...old.chartData,pricing:{...pricing,unitPrice:amount,agreedPrice:amount,finalPrice:amount,priceOverride:cents(pricing.listPrice)!==cents(amount),discountType:'amount',discountValue:0}}:old.chartData;
 return {
  data:{...old,amount,chartData},
  ledger:financeSavePayload({id:ledger.id,kind:'installment',version:ledger.version,data,requestId:financeReceiptIdentity(requestId+':price-debt')},actor,ledger),
  sale:{id:sale.id,kind:'revenue',version:sale.version,data:{...sale.data,sale:amount},requestId:financeReceiptIdentity(requestId+':price-sale'),fingerprint:requestId,eventId:financeReceiptIdentity(requestId+':price-sale-event'),actorName:actor?.actorName||'Equipe'}
 };
}
