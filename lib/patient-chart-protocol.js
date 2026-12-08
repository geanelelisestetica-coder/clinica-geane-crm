import {validFinanceDay,addFinanceMonths} from './finance-engine.js';

const fail=message=>{const error=new Error(message);error.status=400;throw error;};
const own=value=>value&&typeof value==='object'&&!Array.isArray(value);
const cents=value=>Math.round((value+Number.EPSILON)*100);
export const CHART_PROTOCOL_PAYMENT_METHODS={pix:'Pix',card:'Cartão de crédito','card-anticipated':'Cartão de crédito','card-recurring':'Cartão recorrente',cash:'Dinheiro',other:'Outro'};

/** Contract dates and payment terms never imply that a session or payment occurred. */
export function validateChartProtocol(value){
 if(value===undefined||value===null)return null;
 if(!own(value)||!['combo','annual-club'].includes(value.type))fail('Escolha um combo com sessões definidas ou um clube anual.');
 if(!validFinanceDay(value.startOn)||value.startOn<'2020-01-01'||value.startOn>'2035-12-31')fail('Informe a data de contratação do protocolo.');
 if(!Object.hasOwn(CHART_PROTOCOL_PAYMENT_METHODS,value.paymentMethod))fail('Escolha como a paciente vai pagar o protocolo.');
 const installments=value.installments??(value.type==='annual-club'?12:1),firstDueOn=value.firstDueOn||value.startOn;
 if(!Number.isInteger(installments)||installments<1||installments>120||!validFinanceDay(firstDueOn)||firstDueOn<'2020-01-01'||firstDueOn>'2035-12-31')fail('Confira a quantidade de parcelas e o primeiro vencimento do protocolo.');
 if(installments>1&&['cash','other'].includes(value.paymentMethod))fail('Para parcelar, escolha Pix ou cartão.');
 if(value.clubKind!==undefined&&value.clubKind!==null&&!['skin','botox'].includes(value.clubKind))fail('Escolha o Clube da Pele ou o Clube do Botox.');
 const endOn=value.type==='annual-club'?value.endOn||addFinanceMonths(value.startOn,12):null;
 if(endOn&&(!validFinanceDay(endOn)||endOn<value.startOn||endOn>'2035-12-31'))fail('Confira a data de término da vigência.');
 return {type:value.type,startOn:value.startOn,endOn,paymentMethod:value.paymentMethod,installments,firstDueOn,...(value.type==='annual-club'&&value.clubKind?{clubKind:value.clubKind}:{})};
}

export function protocolPaymentSchedule(protocol,total){
 const normalized=validateChartProtocol(protocol);if(!normalized)return [];
 if(typeof total!=='number'||!Number.isFinite(total)||total<0||total>99999999999)fail('Informe o valor total do protocolo.');
 const amount=cents(total),base=Math.floor(amount/normalized.installments),residual=amount%normalized.installments;
 return Array.from({length:normalized.installments},(_,index)=>({number:index+1,dueOn:addFinanceMonths(normalized.firstDueOn,index),amount:(base+(index<residual?1:0))/100}));
}

/** Standalone procedure sold on patient-paid installments (Pix, boleto,
 * cash, transfer): the launch form asks the count and first due date once,
 * and this ledger holds the debt so the clinic does not re-enter it in
 * Financeiro. Card installments keep their receipt plan; they never use
 * this ledger. */
const PROCEDURE_INSTALLMENT_METHODS={pix:'Pix',boleto:'Boleto',dinheiro:'Dinheiro',transferencia:'Transferência',outro:'Outro'};
export function chartProcedureInstallmentData({installments,firstDueOn,paymentMethod,total,personId,patient,procedureId,name,saleDate,receipt=null,receiptId=null}){
 if(!Number.isInteger(installments)||installments<2||installments>120||!validFinanceDay(firstDueOn)||firstDueOn<'2020-01-01'||firstDueOn>'2035-12-31')fail('Confira a quantidade de parcelas e o primeiro vencimento do procedimento.');
 const method=PROCEDURE_INSTALLMENT_METHODS[String(paymentMethod||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'')]||null;
 if(!method)fail('Escolha Pix, boleto, dinheiro ou transferência para parcelar o procedimento.');
 if(typeof total!=='number'||!Number.isFinite(total)||total<=0||total>99999999999)fail('Informe o valor total do procedimento.');
 if(!validFinanceDay(saleDate)||firstDueOn<saleDate)fail('O primeiro vencimento deve ser na data do procedimento ou depois.');
 const amount=cents(total),base=Math.floor(amount/installments),residual=amount%installments;
 const schedule=Array.from({length:installments},(_,index)=>({number:index+1,dueOn:addFinanceMonths(firstDueOn,index),amount:(base+(index<residual?1:0))/100}));
 const confirmed=receipt?.receiptPlan?.confirmations?.['1'];
 const firstPaid=Boolean(confirmed&&receipt.gross>0),downPayment=firstPaid?receipt.gross:0;
 if(firstPaid&&cents(downPayment)!==cents(schedule[0].amount))fail('O primeiro pagamento confirmado deve corresponder à primeira parcela.');
 const remaining=firstPaid?schedule.slice(1):schedule;
 return {personId,patient,chartProcedureId:procedureId,context:{type:'procedure',id:procedureId},contextLabel:name||'Procedimento',contextSnapshot:{type:'procedure',id:procedureId,label:name||'Procedimento',catalogType:'procedure',clubKind:null},description:name||'Procedimento',saleDate,total,downPayment,installments:remaining.length,firstDueOn:remaining[0].dueOn,paidCount:0,paymentMethod:method,plannedPaymentMethod:method,schedule:'monthly',scheduleAnchorOn:firstDueOn,installmentAmounts:remaining.map(row=>row.amount),contractInstallments:installments,installmentNumberOffset:firstPaid?1:0,...(firstPaid?{initialReceiptId:receiptId}:{}),notes:'Parcelas do procedimento. Confirmar cada pagamento quando recebido.'};
}

/** Primary receipt carries the sale; this ledger only tracks the remaining debt. */
export function chartProtocolInstallmentData({protocol,total,personId,patient,procedureId,name,receipt=null,receiptId=null}){
 const p=validateChartProtocol(protocol);if(!p||p.paymentMethod!=='pix'||p.installments<2||total===0)return null;
 const schedule=protocolPaymentSchedule(p,total),confirmed=receipt?.receiptPlan?.confirmations?.['1'];
 const firstPaid=Boolean(confirmed&&receipt.gross>0),downPayment=firstPaid?receipt.gross:0;
 if(firstPaid&&cents(downPayment)!==cents(schedule[0].amount))fail('O primeiro Pix confirmado deve corresponder à primeira parcela do protocolo.');
 const remaining=firstPaid?schedule.slice(1):schedule;
 return {personId,patient,chartProcedureId:procedureId,context:{type:'procedure',id:procedureId},contextLabel:name||'Protocolo',contextSnapshot:{type:'procedure',id:procedureId,label:name||'Protocolo',catalogType:p.type==='annual-club'?'annual-club':'combo',clubKind:p.clubKind||null},description:name||'Protocolo',saleDate:p.startOn,total,downPayment,installments:remaining.length,firstDueOn:remaining[0].dueOn,paidCount:0,paymentMethod:'Pix',schedule:'monthly',scheduleAnchorOn:p.firstDueOn,installmentAmounts:remaining.map(row=>row.amount),contractInstallments:p.installments,installmentNumberOffset:firstPaid?1:0,...(firstPaid?{initialReceiptId:receiptId}:{}),notes:'Parcelas do protocolo. Confirmar cada pagamento quando recebido.'};
}
