import {addFinanceDays,addFinanceMonths,validFinanceDay} from './finance-engine.js';

const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const amount=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const day=value=>validFinanceDay(value)?value:null;
const field=(row,key)=>row.computed?.[key]??row[key]??row.data?.[key];
const fee=(gross,net)=>gross!==null&&net!==null?Math.round((gross-net)*100)/100:null;

// I4: "Pix parcelado" depende do modo/número de parcelas do plano, não da
// mera existência de um parcelamento vinculado. Um Pix único ligado a um
// parcelamento de 1 parcela (ou sem plano) é "Pix à vista".
function pixInstallmentLabel(data,ledger){
 if(ledger?.data?.collectionPlan?.mode==='open'||data.collectionPlan?.mode==='open')return 'Pix em valor livre';
 const installments=data.receiptPlan?.installments??ledger?.data?.installments??data.installments??null;
 const entries=ledger?.data?.collectionPlan?.entries?.length??data.collectionPlan?.entries?.length??null;
 if(installments>1||entries>1)return 'Pix parcelado';
 if(installments===1||entries===1)return 'Pix à vista';
 return fold(data.paymentMethod).includes('parcelado')?'Pix parcelado':'Pix à vista';
}

function modality(data,mode,advance,ledger){
 if(mode==='recurring')return 'Cartão recorrente';
 if(advance||mode==='advance')return 'Cartão parcelado com antecipação';
 if(mode==='monthly')return 'Cartão parcelado sem antecipação';
 const label=fold(data.paymentMethod);
 if(data.paymentSnapshot?.type==='debit'||label.includes('debito'))return 'Cartão de débito';
 if(data.paymentSnapshot?.type==='pix'||label.includes('pix'))return pixInstallmentLabel(data,ledger);
 if(label.includes('dinheiro'))return 'Dinheiro';
 return typeof data.paymentMethod==='string'&&data.paymentMethod.trim()||'Modalidade a conferir';
}

function installmentRows(row){
 const data=row.data||{},balance=amount(field(row,'balance'));
 if(balance===null||balance<=0)return [];
 const schedule=field(row,'remainingSchedule');
 const isOpen=field(row,'openBalance')||data.collectionPlan?.mode==='open';
 if(isOpen||Array.isArray(schedule)&&schedule.length){
  const entries=Array.isArray(schedule)&&schedule.length?schedule:[{remaining:balance,dueOn:field(row,'nextDueOn')}];
  const offset=Number.isInteger(data.installmentNumberOffset)?data.installmentNumberOffset:0;
  return entries.filter(entry=>entry.remaining>0).map(entry=>({number:isOpen||!Number.isInteger(entry.number)?null:entry.number+offset,dueOn:day(entry.dueOn),gross:amount(entry.remaining),openBalance:Boolean(isOpen)}));
 }
 const count=data.installments,paid=data.paidCount,firstDueOn=day(data.firstDueOn);
 if(!Number.isInteger(count)||count<1||count>1200||!Number.isInteger(paid)||paid<0||paid>=count||!firstDueOn){
  return [{number:null,dueOn:null,gross:balance}];
 }
 const monthly=data.schedule==='monthly'&&Array.isArray(data.installmentAmounts)&&data.installmentAmounts.length===count;
 const anchor=day(data.scheduleAnchorOn)||firstDueOn,offset=monthly&&Number.isInteger(data.installmentNumberOffset)?data.installmentNumberOffset:0;
 const regular=amount(field(row,'installmentValue'));
 if(!monthly&&regular===null)return [{number:null,dueOn:null,gross:balance}];
 return Array.from({length:count-paid},(_,index)=>{
  const position=paid+index;
  return {number:position+1+offset,dueOn:monthly?addFinanceMonths(anchor,position+(data.scheduleAnchorOn?offset:0)):addFinanceDays(firstDueOn,position*30),gross:monthly?amount(data.installmentAmounts[position]):regular};
 });
}

function contractIdentity(root,ledger){
 const data=root.data||{},terms=ledger?.data||{},context=terms.context||data.context;
 const contract=data.chartContractId||terms.chartContractId||root.integration?.chartContractId;
 const procedure=data.crmProcedureId||data.chartProcedureId||terms.chartProcedureId||root.integration?.chartProcedureId;
 // An ID from a catalogue is a model. A ledger using it is an individual agreement.
 const key=contract?`contract:${contract}`:context&&context.type!=='catalog'?`${context.type}:${context.id}`:procedure?`procedure:${procedure}`:ledger?`ledger:${ledger.id}`:`record:${root.id}`;
 return {contractKey:key,contract:ledger?.contextDisplay?.label||terms.contextLabel||terms.description||data.procedure||'Sem contratação vinculada'};
}

function installmentPaymentLabel(root,ledger){
 if(!ledger||root.data.cardSettlementLedgerId)return null;
 const data=root.data,terms=ledger.data||{},legacy=typeof data.installmentReceipt==='string'?data.installmentReceipt:'';
 const number=/^installment:(\d+)$/.exec(legacy)?.[1];
 if(number)return `Parcela ${number}`;
 if(legacy.startsWith('down-payment:'))return 'Entrada';
 const plan=terms.collectionPlan,index=plan?.payments?.findIndex(payment=>payment.receiptId===root.id||data.installmentPaymentId&&payment.id===data.installmentPaymentId)??-1;
 if(index<0)return 'Pagamento do parcelamento';
 const payment=plan.payments[index],closed=(plan.closedSchedules||[]).find(schedule=>index>=schedule.allocationStart&&index<schedule.allocationEnd);
 if(plan.mode==='open'&&!closed)return 'Saldo livre';
 const entries=closed?.entries||plan.entries||[],paidAtStart=closed?.entries?.[0]?.number?closed.entries[0].number-1:!closed?plan.paidCountAtPlanStart:null;
 const offset=Number.isInteger(terms.installmentNumberOffset)?terms.installmentNumberOffset:0;
 const numbers=[...new Set((payment.allocations||[]).flatMap(allocation=>{
  const position=entries.findIndex(entry=>entry.id===allocation.entryId),entry=entries[position];
  if(!entry)return [];
  if(Number.isInteger(entry.number))return [entry.number+offset];
  return Number.isInteger(paidAtStart)?[paidAtStart+position+1+offset]:[];
 }))];
 return numbers.length?`${numbers.length===1?'Parcela':'Parcelas'} ${numbers.join(', ')}`:'Pagamento do parcelamento';
}

/** Read-only worklist. Only actual receipts belong in the confirmed cash view. */
export function buildFinanceReceivables(state={}){
 const revenues=(state.revenue||[]).filter(row=>!row.archived&&!row.data?.duplicateOf&&!row.data?.paymentReversal&&fold(row.data?.paymentMethod)!=='permuta');
 const installments=(state.installments||[]).filter(row=>!row.archived);
 const ledgers=new Map(installments.map(row=>[row.id,row]));
 const rows=[];

 for(const root of revenues){
  const data=root.data||{},mode=data.receiptPlan?.mode;
  const ledger=ledgers.get(data.cardSettlementLedgerId||data.installmentId||data.chartContractInstallmentId||data.chartProtocolInstallmentId);
  const common={rootId:root.id,rootKind:'revenue',ledgerId:ledger?.id||null,patientId:data.personId||ledger?.data?.personId||null,patient:data.patient||ledger?.data?.patient||'Paciente a vincular',paymentLabel:installmentPaymentLabel(root,ledger),...contractIdentity(root,ledger)};
  if(data.receiptPlan){
   for(const receipt of field(root,'receipts')||[]){
    const recurring=mode==='recurring',chargeStatus=recurring?receipt.chargeStatus||'scheduled':null;
    const approved=!recurring||chargeStatus==='approved',receivedOn=approved?day(receipt.receivedOn):null;
    if((root.integration?.procedureCancelled||data.receiptForecastLedgerId)&&!receivedOn)continue;
    const gross=amount(receipt.gross);
    if(gross===0&&amount(receipt.net)===0)continue;
    const expectedNet=approved?amount(Object.hasOwn(receipt,'expectedNet')?receipt.expectedNet:receipt.net):null;
    const receivedNet=receivedOn?amount(Object.hasOwn(receipt,'receivedNet')?receipt.receivedNet:receipt.net):null;
    const channel=modality(data,mode,receipt.advance,ledger);
    const origin=approved&&(recurring||mode==='monthly'||mode==='advance'||channel==='Cartão de débito')?'acquirer':'patient';
    rows.push({...common,id:`${root.id}:receipt:${receipt.number}`,number:receipt.number??null,mode,chargeStatus,
     dueOn:approved?day(receipt.dueOn):day(receipt.chargeOn),receivedOn,gross,expectedNet,receivedNet,expectedFee:fee(gross,expectedNet),actualFee:fee(gross,receivedNet),origin,modality:channel,
     status:receivedOn?'received':chargeStatus==='declined'?'declined':'open',action:'receipts'});
   }
   continue;
  }
  if(root.integration?.procedureCancelled||data.receiptForecastLedgerId)continue;
  const status=fold(data.status),received=status==='recebido';
  if(!received&&!['a receber','agendado'].includes(status))continue;
  const gross=amount(field(root,'gross')),net=amount(field(root,'net'));
  if((gross??0)<=0&&(net??0)<=0)continue;
  const channel=modality(data,null,false,ledger),directMethod=fold(data.paymentMethod);
  const origin=channel==='Cartão de débito'||/cartao|credito/.test(directMethod)?'acquirer':'patient';
  rows.push({...common,id:`${root.id}:legacy`,number:null,origin,modality:channel,mode:null,chargeStatus:null,status:received?'received':'open',
   dueOn:received?null:day(field(root,'date')),receivedOn:received?day(field(root,'date')):null,gross,expectedNet:received?null:net,receivedNet:received?net:null,
   expectedFee:received?null:fee(gross,net),actualFee:received?fee(gross,net):null,action:'edit'});
 }

 for(const ledger of installments){
  const data=ledger.data||{};
  if(ledger.cardSettlement||data.cardSettlementRootId||ledger.integration?.procedureCancelled)continue;
  const common={rootId:ledger.id,rootKind:'installment',ledgerId:ledger.id,patientId:data.personId||ledger.integration?.personId||null,patient:data.patient||'Paciente a vincular',...contractIdentity(ledger,ledger)};
  const channel=modality(data,null,false,ledger);
  installmentRows(ledger).forEach((entry,index)=>rows.push({...common,...entry,id:`${ledger.id}:due:${index+1}`,origin:'patient',modality:channel,mode:null,
   chargeStatus:null,status:'open',expectedNet:null,receivedNet:null,expectedFee:null,actualFee:null,receivedOn:null,action:index===0?'pay':'ledger'}));
 }
 return rows;
}
