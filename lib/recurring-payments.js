const states=new Set(['scheduled','approved','declined','pending']);
const cents=value=>Math.round((value+Number.EPSILON)*100);
const split=(total,count,index)=>Math.floor(total/count)+(index<total%count?1:0);
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const isoDay=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
};
const validNet=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&cents(value)/100===value;
const inGross=(value,gross)=>validNet(value)&&value<=gross;

/** The default skips weekends. The operator forecast can always replace it. */
export function nextBusinessDay(day){
 const date=new Date(day+'T12:00:00Z');
 do date.setUTCDate(date.getUTCDate()+1);while([0,6].includes(date.getUTCDay()));
 return date.toISOString().slice(0,10);
}
function firstRecurringSettlement(data,approvedOn){
 const days=data.paymentSnapshot?.settlementDays??30;
 if(data.paymentSnapshot?.mode==='advance'&&days===1)return nextBusinessDay(approvedOn);
 const date=new Date(approvedOn+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);
 return date.toISOString().slice(0,10);
}

export function recurringChargeDate(day,index){
 const date=new Date(day+'T12:00:00Z'),anchor=date.getUTCDate();
 date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+index);
 const end=new Date(+date);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 date.setUTCDate(Math.min(anchor,end.getUTCDate()));
 return date.toISOString().slice(0,10);
}

export function recurringCalendar({gross,net,installments,firstChargeOn}){
 if(!Number.isInteger(installments)||installments<1||installments>120||!isoDay(firstChargeOn))fail('Informe as cobranças e o primeiro vencimento da recorrência.');
 if(typeof gross!=='number'||!Number.isFinite(gross)||gross<=0||!inGross(net,gross)||cents(gross)<installments)fail('Informe os valores válidos da recorrência.');
 const total=cents(gross),fee=total-cents(net);
 return Array.from({length:installments},(_,index)=>({chargeOn:recurringChargeDate(firstChargeOn,index),chargeStatus:'scheduled',approvedOn:null,dueOn:null,expectedNet:(split(total,installments,index)-split(fee,installments,index))/100}));
}

export const isRecurringReceipt=data=>data?.receiptPlan?.mode==='recurring';

export function validateRecurringCalendar(data,today){
 const plan=data.receiptPlan,count=plan.installments,total=cents(data.gross);
 if(count>120||data.gross<=0||total<count||!Array.isArray(plan.calendar)||plan.calendar.length!==count||plan.firstDueOn!=null)fail('Confira o calendário de cobranças recorrentes.');
 for(const [index,row] of plan.calendar.entries()){
  const gross=split(total,count,index)/100,receivedOn=plan.confirmations?.[index+1];
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!['chargeOn','chargeStatus','approvedOn','dueOn','expectedNet','receivedNet','advance'].includes(key)))fail('Confira os dados da cobrança recorrente.');
  if(!isoDay(row.chargeOn)||row.chargeOn<data.date||!states.has(row.chargeStatus))fail('Confira a data prevista e a situação da cobrança.');
  if(row.expectedNet!==null&&!inGross(row.expectedNet,gross)||row.advance!==undefined&&typeof row.advance!=='boolean')fail('Confira o líquido previsto da cobrança.');
  if(row.chargeStatus==='approved'){
   if(!isoDay(row.approvedOn)||row.approvedOn<data.date||row.approvedOn>today)fail('Informe a data real da aprovação da cobrança.');
   if(row.dueOn!==null&&(!isoDay(row.dueOn)||row.dueOn<row.approvedOn))fail('A previsão de repasse deve ser na data da aprovação ou depois.');
   if(receivedOn&&(receivedOn<row.approvedOn||!inGross(row.receivedNet,gross)))fail('Confira a data real e o líquido efetivamente recebido.');
   if(!receivedOn&&row.receivedNet!=null)fail('Informe o líquido recebido somente ao confirmar o depósito.');
  }else if(row.approvedOn!=null||row.dueOn!==null||receivedOn||row.receivedNet!=null||row.advance===true)fail('Confirme a aprovação da cobrança antes de acompanhar o repasse.');
 }
}

export function recurringPaidProgress(data){
 if(!isRecurringReceipt(data)||!Array.isArray(data.receiptPlan.calendar)||!Number.isFinite(data.gross))return {gross:0,count:0};
 const {calendar}=data.receiptPlan,total=cents(data.gross);
 return calendar.reduce((progress,row,index)=>{
  if(row.chargeStatus==='approved'){
   progress.count++;
   progress.gross+=split(total,calendar.length,index);
  }
  return progress;
 },{gross:0,count:0});
}

export function updateRecurringCharge(data,body,today){
 const plan=structuredClone(data.receiptPlan),row=plan.calendar[body.number-1];
 if(!row)fail('Cobrança não encontrada.');
 const key=String(body.number),confirmed=Boolean(plan.confirmations?.[key]);
 if(body.operation==='charge'){
  if(confirmed&&(body.chargeStatus!=='approved'||body.approvedOn!==row.approvedOn))fail('Desmarque o depósito antes de corrigir a aprovação da cobrança.');
  const firstApproval=row.chargeStatus!=='approved'&&body.chargeStatus==='approved';
  row.chargeOn=body.chargeOn;
  row.chargeStatus=body.chargeStatus;
  row.approvedOn=body.chargeStatus==='approved'?body.approvedOn:null;
  if(row.chargeStatus!=='approved'){row.dueOn=null;delete row.advance;}
  else if(firstApproval){
   if(!isoDay(row.approvedOn))fail('Informe a data real da aprovação da cobrança.');
   row.dueOn=firstRecurringSettlement(data,row.approvedOn);
  }
 }else{
  if(row.chargeStatus!=='approved')fail('Confirme a aprovação da cobrança antes de atualizar o repasse.');
  if(body.operation==='forecast'){
   row.advance=Boolean(body.advance);
   row.dueOn=body.dueOn??(row.advance?nextBusinessDay(row.approvedOn):null);
   row.expectedNet=body.expectedNet;
  }else if(body.operation==='deposit'){
   plan.confirmations={...plan.confirmations,[key]:body.receivedOn};
   row.receivedNet=body.receivedNet;
  }else fail('Escolha uma alteração de cobrança ou repasse.');
 }
 const changed={...data,receiptPlan:plan,status:Object.keys(plan.confirmations||{}).length===plan.installments?'Recebido':'A receber'};
 validateRecurringCalendar(changed,today);
 return changed;
}
